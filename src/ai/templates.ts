// Plantillas de URL: páginas hermanas (/productos/a, /productos/b) del mismo tipo de página → /productos/:item.
import { many } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { storedContext, type Context } from '../shared/context.ts';
import { isNumber, isText, orNull, readJson, shape } from '../shared/guards.ts';
import { bust, logChange, saveKeys, type Site } from '../sites/data.ts';

// Huella igual a la del script (djb2 con xor), para calcular la huella de una página plantilla.
export const h36 = (s: string): string => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

const isRow = shape({
  fp: isText,
  ctx: orNull(isText),
  status: isText,
  recipe_id: orNull(isNumber),
  section: orNull(isText),
  alias_of: orNull(isText),
  count: orNull(isNumber)
});
type Row = typeof isRow extends (x: unknown) => x is infer T ? T : never;
type Page = Row & { c: Context };

// Páginas del sitio que aún no están fusionadas en una plantilla, con su contexto ya leído.
const routes = async (db: D1Database, siteId: string): Promise<Page[]> =>
  (
    await many(
      db
        .prepare(
          `
  select fp, ctx, status, recipe_id, section, alias_of, count from elements
  where site=? and kind='route' and status!=?`
        )
        .bind(siteId, 'merged'),
      isRow
    )
  ).map(r => ({ ...r, c: storedContext(readJson(r.ctx)) }));

// Agrupa las páginas por su carpeta (/productos/). No cuentan las plantillas, los pasos sin cambio de URL ni las rutas sin carpeta.
function byFolder(rows: Page[]): Map<string, Page[]> {
  const groups = new Map<string, Page[]>();
  for (const r of rows) {
    const p = r.c.path;
    if (p.endsWith(':item') || r.c.step) continue;
    const i = p.lastIndexOf('/');
    if (i <= 0 || i === p.length - 1) continue;
    const folder = p.slice(0, i + 1);
    groups.set(folder, [...(groups.get(folder) || []), r]);
  }
  return groups;
}

// ¿Son hermanas? Todas del mismo tipo de página (que no sea home ni otra), o alguna ya es alias de otra del grupo.
function siblings(list: Page[]): boolean {
  const secs = new Set(list.map(r => r.section)),
    sec = list[0]?.section;
  const aliased = list.some(r => r.alias_of && list.some(x => x.fp === r.alias_of));
  return aliased || (secs.size === 1 && !!sec && !['home', 'otra'].includes(sec));
}

// La página plantilla toma la receta del mejor representante; las sueltas quedan fusionadas en ella.
async function mergeInto(db: D1Database, siteId: string, tp: string, tfp: string, list: Page[]): Promise<void> {
  const best = list.find(r => ['approved', 'healed'].includes(r.status) && r.recipe_id) || list.find(r => r.recipe_id) || list[0];
  if (!best) return;
  const total = list.reduce((a, r) => a + (r.count || 1), 0);
  await db.batch([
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
        best.status,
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
export async function learnTemplates(env: Env, site: Site): Promise<void> {
  const db = env.DB,
    all = new Set(site.config.templates),
    before = all.size;
  for (const [folder, list] of byFolder(await routes(db, site.id))) {
    if (list.length < 2 || !siblings(list)) continue;
    const tp = folder + ':item',
      tfp = h36('route|' + tp);
    await mergeInto(db, site.id, tp, tfp, list);
    all.add(folder);
    await logChange(db, site.id, {
      fp: tfp,
      event: null,
      action: 'plantilla de página',
      detail: tp + ' agrupa ' + list.length + ' páginas'
    });
  }
  if (all.size === before) return;
  site.config.templates = [...all];
  await saveKeys(db, site.id, { templates: site.config.templates });
  await bust(env, site.id);
}
