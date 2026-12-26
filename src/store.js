// Escrituras en la base que comparten la clasificación, las plantillas de página y la reparación de recetas.

// Guarda solo las claves indicadas sobre la configuración actual: lo que alguien cambie mientras tanto en el dashboard no se pisa.
export const saveKeys = (db, id, patch) => {
  const e = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (!e.length) return null;
  const sets = e.map(([k]) => `'$.${k}',json(?)`).join(',');
  return db
    .prepare(`update sites set config=json_set(config,${sets}) where id=?`)
    .bind(...e.map(([, v]) => JSON.stringify(v)), id)
    .run();
};

// La moneda se fija una sola vez: si ya hay una guardada, manda esa.
export const saveCurrency = (db, id, cur) =>
  db
    .prepare("update sites set config=json_set(config,'$.currency',?) where id=? and json_extract(config,'$.currency') is null")
    .bind(cur, id)
    .run();

// Historial del plan de medición (Catálogo).
export const logc = (db, site, fp, event, action, detail) =>
  db
    .prepare('insert into changes(site,t,fp,event,action,detail) values(?,?,?,?,?,?)')
    .bind(site, Date.now(), fp, event || null, action, detail || null)
    .run()
    .catch(() => {});

// Receta propia para un elemento que la comparte con otros: así cambiarla solo le afecta a él.
export async function ownRecipe(db, site, fp, id) {
  const shared = await db.prepare('select 1 from elements where recipe_id=? and not (site=? and fp=?) limit 1').bind(id, site, fp).first();
  if (!shared) return id;
  const copy = await db
    .prepare(
      `
    insert into recipes(site,event,kind,params,confidence,reason,sensitive,created_by,updated_at,confirm,approved_how)
    select site,event,kind,params,confidence,reason,sensitive,created_by,?,confirm,approved_how from recipes where id=?`
    )
    .bind(Date.now(), id)
    .run();
  const rid = copy.meta.last_row_id;
  await db.prepare('update elements set recipe_id=? where site=? and fp=? and recipe_id=?').bind(rid, site, fp, id).run();
  return rid;
}
