// Aprender de lo aprobado: recetas que una persona aprobó a mano y que sirven de ejemplo para situaciones parecidas.
import { readJson } from './pages.js';
import { jaccard } from './similarity.js';

// Palabras del texto, sin acentos ni números.
const words = text =>
  String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\d+/g, ' ')
    .split(/[^a-z]+/)
    .filter(w => w.length >= 3);

// Firma de una situación (sin valores concretos): tipo de elemento, palabras del texto, tipos de página, campos,
// si hay filas/bloque, y qué pasó después (petición con 2xx, mensaje, navegación). Sirve para encontrar casos parecidos en otros sitios.
function exTok(ctx, out) {
  const t = new Set(['tag:' + (ctx?.tag || '')]);
  words(ctx?.text).forEach(w => t.add('w:' + w));
  (ctx?.types || []).forEach(x => t.add('type:' + x));
  String(ctx?.fields || '')
    .split(',')
    .map(f => f.split(':')[1])
    .filter(Boolean)
    .forEach(x => t.add('field:' + x));
  if (ctx?.group) t.add('group');
  if (ctx?.item) t.add('item');
  if (ctx?.rows) t.add('rows');
  if ((ctx?.query || []).length) t.add('query');
  if (ctx?.from) t.add('from');
  for (const o of [out].flat()) {
    if (!o) continue;
    if ((o.net || []).some(n => n.s >= 200 && n.s < 300 && n.m !== 'GET')) t.add('write2xx');
    if ((o.added || []).length) t.add('msg');
    if (o.url || o.landed) t.add('nav');
  }
  return t;
}

// Solo recetas aprobadas a mano (curaduría humana). Las masivas o automáticas no enseñan, para no propagar errores.
// Y solo del mismo cliente: lo de uno nunca llega a la IA al clasificar lo de otro. Un sitio sin cliente aprende solo de sí mismo.
export async function loadExamples(db, site) {
  const rows = (
    await db
      .prepare(
        `
    select e.site, e.fp, e.ctx, e.outcome, r.event, r.kind, r.params, r.confirm
    from elements e join recipes r on r.id=e.recipe_id join sites s on s.id=e.site
    where (e.site=? or s.client_id=?) and e.status in ('approved','healed') and r.approved_how='manual'
    order by r.updated_at desc limit 300`
      )
      .bind(site.id, site.client)
      .all()
  ).results;
  return rows.map(x => {
    const ctx = readJson(x.ctx, {}),
      out = readJson(x.outcome);
    return { ...x, ctx, out, t: exTok(ctx, out) };
  });
}

// Lo que se le enseña a la IA de un ejemplo: la situación (sin valores de más) y la receta que se aprobó.
const example = (e, s, site) => ({
  similarity: +s.toFixed(2),
  same_site: e.site === site,
  situation: {
    tag: e.ctx.tag,
    text: e.ctx.text,
    fields: e.ctx.fields,
    types: e.ctx.types,
    group: !!e.ctx.group,
    has_rows: !!e.ctx.rows,
    outcome: e.out ? { net: e.out.net, added: (e.out.added || []).slice(0, 2), navigated: !!(e.out.url || e.out.landed) } : null
  },
  approved_recipe: {
    event: e.event,
    kind: e.kind,
    params: JSON.parse(e.params || '{}'),
    confirm: e.confirm ? JSON.parse(e.confirm) : undefined
  }
});

// Los tres ejemplos más parecidos a este elemento (sin contarse a sí mismo).
export function similarExamples(all, ctx, out, site, fp) {
  const t = exTok(ctx, out);
  return all
    .filter(e => !(e.site === site && e.fp === fp))
    .map(e => ({ e, s: jaccard(t, e.t) }))
    .filter(x => x.s >= 0.3)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3)
    .map(({ e, s }) => example(e, s, site));
}
