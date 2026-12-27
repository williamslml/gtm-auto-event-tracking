// Recetas en la base: cambios que comparten la clasificación, la reparación y las decisiones de una persona.

// Receta propia para un elemento que la comparte con otros: así cambiarla solo le afecta a él.
export async function ownRecipe(db: D1Database, site: string, fp: string, id: number): Promise<number> {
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
