// Plantillas de URL: páginas hermanas (/productos/a, /productos/b) del mismo tipo de página → /productos/:item.
import { readJson } from './pages.js';
import { saveKeys, logc } from './store.js';

// Huella igual a la del script (djb2 con xor), para calcular la huella de una página plantilla.
export const h36 = s => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

// Páginas del sitio que aún no están fusionadas en una plantilla, con su contexto ya leído.
const routes = async (db, siteId) =>
  (
    await db
      .prepare(
        `
  select fp, ctx, status, recipe_id, section, alias_of, count from elements
  where site=? and kind='route' and status!=?`
      )
      .bind(siteId, 'merged')
      .all()
  ).results.map(r => ({ ...r, c: readJson(r.ctx, {}) }));

// Agrupa las páginas por su carpeta (/productos/). No cuentan las plantillas, los pasos sin cambio de URL ni las rutas sin carpeta.
function byFolder(rows) {
  const groups = {};
  for (const r of rows) {
    const p = r.c.path || '';
    if (p.endsWith(':item') || r.c.step) continue;
    const i = p.lastIndexOf('/');
    if (i <= 0 || i === p.length - 1) continue;
    (groups[p.slice(0, i + 1)] = groups[p.slice(0, i + 1)] || []).push(r);
  }
  return groups;
}

// ¿Son hermanas? Todas del mismo tipo de página (que no sea home ni otra), o alguna ya es alias de otra del grupo.
function siblings(list) {
  const secs = new Set(list.map(r => r.section)),
    sec = [...secs][0];
  const aliased = list.some(r => r.alias_of && list.some(x => x.fp === r.alias_of));
  return aliased || (secs.size === 1 && sec && !['home', 'otra'].includes(sec));
}

// La página plantilla toma la receta del mejor representante; las sueltas quedan fusionadas en ella.
function mergeInto(db, siteId, tp, tfp, list) {
  const best = list.find(r => ['approved', 'healed'].includes(r.status) && r.recipe_id) || list.find(r => r.recipe_id) || list[0];
  const total = list.reduce((a, r) => a + (r.count || 1), 0);
  return db.batch([
    db
      .prepare(
        `
      insert into elements(site,fp,kind,ctx,count,paths,status,recipe_id,section,first_seen,last_seen)
      values(?,?,'route',?,?,?,?,?,?,?,?) on conflict(site,fp) do nothing`
      )
      .bind(
        siteId,
        tfp,
        JSON.stringify({ ...best.c, path: tp, example: best.c.path }),
        total,
        JSON.stringify([tp]),
        best.status === 'merged' ? 'pending' : best.status,
        best.recipe_id || null,
        best.section || null,
        Date.now(),
        Date.now()
      ),
    // Un solo parámetro con todas las huellas: D1 admite 100 por consulta.
    db
      .prepare("update elements set status='merged', alias_of=? where site=? and fp in (select value from json_each(?))")
      .bind(tfp, siteId, JSON.stringify(list.map(r => r.fp)))
  ]);
}

// Una sola página plantilla con la receta del mejor representante; las sueltas quedan fusionadas (no se muestran ni se clasifican).
export async function learnTemplates(env, site, cfg) {
  const db = env.DB,
    groups = byFolder(await routes(db, site.id)),
    tpls = new Set(cfg.templates || []);
  let added = 0;
  for (const [pre, list] of Object.entries(groups)) {
    if (list.length < 2 || !siblings(list)) continue;
    const tp = pre + ':item',
      tfp = h36('route|' + tp);
    await mergeInto(db, site.id, tp, tfp, list);
    if (!tpls.has(pre)) {
      tpls.add(pre);
      added++;
    }
    await logc(db, site.id, tfp, null, 'plantilla de página', tp + ' agrupa ' + list.length + ' páginas');
  }
  if (added) {
    cfg.templates = [...tpls];
    await saveKeys(db, site.id, { templates: cfg.templates });
    await env.CACHE.delete('r:' + site.id);
  }
}
