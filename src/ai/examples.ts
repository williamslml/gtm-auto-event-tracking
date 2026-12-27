// Aprender de lo aprobado: recetas que una persona aprobó a mano y que sirven de ejemplo para situaciones parecidas.
import { many } from '../platform/db.ts';
import { readOutcome, storedContext, succeeded, type Context, type Outcome } from '../shared/context.ts';
import { arr, isObj, isText, orNull, readJson, shape } from '../shared/guards.ts';
import { jaccard } from './similarity.ts';

// Palabras del texto, sin acentos ni números.
const words = (text: string | undefined): string[] =>
  (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\d+/g, ' ')
    .split(/[^a-z]+/)
    .filter(w => w.length >= 3);

// Firma de una situación (sin valores concretos): tipo de elemento, palabras del texto, tipos de página, campos,
// si hay filas/bloque, y qué pasó después (petición con 2xx, mensaje, navegación). Sirve para encontrar casos parecidos en otros sitios.
function signature(ctx: Context, out: Outcome[]): Set<string> {
  const t = new Set(['tag:' + ctx.tag]);
  words(ctx.text).forEach(w => t.add('w:' + w));
  (ctx.types || []).forEach(x => t.add('type:' + x));
  (ctx.fields || '').split(',').forEach(f => {
    const type = f.split(':')[1];
    if (type) t.add('field:' + type);
  });
  for (const k of ['group', 'item', 'rows', 'from']) if (ctx[k]) t.add(k);
  if (arr(ctx.query).length) t.add('query');
  for (const o of out) {
    if ((o.net || []).some(n => succeeded(n) && n.m !== 'GET')) t.add('write2xx');
    if ((o.added || []).length) t.add('msg');
    if (o.url || o.landed) t.add('nav');
  }
  return t;
}

const isRow = shape({
  site: isText,
  fp: isText,
  ctx: orNull(isText),
  outcome: orNull(isText),
  event: isText,
  kind: orNull(isText),
  params: orNull(isText),
  confirm: orNull(isText)
});
export interface Example {
  site: string;
  fp: string;
  ctx: Context;
  out: Outcome | null;
  recipe: { event: string; kind: string | null; params: unknown; confirm: unknown };
  signature: Set<string>;
}
// Solo recetas aprobadas a mano (curaduría humana). Las masivas o automáticas no enseñan, para no propagar errores.
// Y solo del mismo cliente: lo de uno nunca llega a la IA al clasificar lo de otro. Un sitio sin cliente aprende solo de sí mismo.
export async function loadExamples(db: D1Database, site: string, client: string | null): Promise<Example[]> {
  const rows = await many(
    db
      .prepare(
        `
    select e.site, e.fp, e.ctx, e.outcome, r.event, r.kind, r.params, r.confirm
    from elements e join recipes r on r.id=e.recipe_id join sites s on s.id=e.site
    where (e.site=? or s.client_id=?) and e.status in ('approved','healed') and r.approved_how='manual'
    order by r.updated_at desc limit 300`
      )
      .bind(site, client),
    isRow
  );
  return rows.map(x => {
    const ctx = storedContext(readJson(x.ctx)),
      out = readOutcome(readJson(x.outcome)),
      params = readJson(x.params);
    return {
      site: x.site,
      fp: x.fp,
      ctx,
      out,
      recipe: { event: x.event, kind: x.kind, params: isObj(params) ? params : {}, confirm: readJson(x.confirm) ?? undefined },
      signature: signature(ctx, out ? [out] : [])
    };
  });
}

// Lo que se le enseña a la IA de un ejemplo: la situación (sin valores de más) y la receta que se aprobó.
const shown = (e: Example, similarity: number, site: string): unknown => ({
  similarity: +similarity.toFixed(2),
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
  approved_recipe: e.recipe
});

// Los tres ejemplos más parecidos a este elemento (sin contarse a sí mismo).
export function similarExamples(all: Example[], ctx: Context, out: Outcome[], site: string, fp: string): unknown[] {
  const t = signature(ctx, out);
  return all
    .filter(e => !(e.site === site && e.fp === fp))
    .map(e => ({ e, s: jaccard(t, e.signature) }))
    .filter(x => x.s >= 0.3)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3)
    .map(({ e, s }) => shown(e, s, site));
}
