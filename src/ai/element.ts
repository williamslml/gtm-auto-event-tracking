// Elemento pendiente de clasificar, con su contexto ya leído, y los elementos ya decididos con los que se compara.
import { many } from '../platform/db.ts';
import { readContext, readOutcome, type Context, type Outcome } from '../shared/context.ts';
import { arr, isNumber, isText, orNull, readJson, shape, texts } from '../shared/guards.ts';
import { anyPath, flag, type PageRule } from '../shared/page-rules.ts';
import { tok } from './similarity.ts';

export interface Element {
  fp: string;
  ctx: Context;
  out: Outcome | null;
  outs: Outcome[]; // todos los resultados distintos que se vieron
  paths: string[];
  words: Set<string>;
  isRoute: boolean;
}
const isRow = shape({
  fp: isText,
  ctx: orNull(isText),
  outcome: orNull(isText),
  outcomes: orNull(isText),
  paths: orNull(isText)
});

// Elementos pendientes de la pasada: los más vistos, con las páginas prioritarias primero.
export async function pending(db: D1Database, siteId: string, rules: PageRule[], limit: number): Promise<Element[]> {
  const rows = await many(
    db
      .prepare("select fp,ctx,outcome,outcomes,paths from elements where site=? and status='pending' order by count desc limit 60")
      .bind(siteId),
    isRow
  );
  const first = (e: Element): number => Number(anyPath(rules, e.paths, 'priority'));
  return rows
    .flatMap((r): Element[] => {
      const ctx = readContext(readJson(r.ctx));
      if (!ctx) return []; // un contexto dañado no bloquea la cola
      const out = readOutcome(readJson(r.outcome)),
        seen = readJson(r.outcomes),
        outs = seen === null ? [out] : arr(seen).map(readOutcome);
      return [
        {
          fp: r.fp,
          ctx,
          out,
          outs: outs.filter(o => o !== null),
          paths: texts(readJson(r.paths)),
          words: tok(ctx),
          isRoute: ctx.tag === 'route'
        }
      ];
    })
    .filter(e => !e.paths.length || !e.paths.every(x => flag(rules, x, 'ignore'))) // páginas ignoradas no se clasifican
    .sort((a, b) => first(b) - first(a)) // páginas prioritarias primero
    .slice(0, limit);
}

export interface Decided {
  fp: string;
  status: string;
  kind: string | null;
  section: string | null;
  recipe: number | null;
  words: Set<string>;
  gone?: boolean; // estaba en la página y dejó de aparecer
}
const isDecidedRow = shape({
  fp: isText,
  ctx: orNull(isText),
  recipe_id: orNull(isNumber),
  status: isText,
  kind: orNull(isText),
  section: orNull(isText),
  misses: orNull(isNumber),
  present_ever: orNull(isNumber)
});
// Referencias para la similitud. Las páginas también se comparan con páginas propuestas o ignoradas de la misma plantilla,
// para no llamar a la IA una vez por cada producto o artículo.
export async function decided(db: D1Database, siteId: string): Promise<Decided[]> {
  const rows = await many(
    db
      .prepare(
        `
    select fp,ctx,recipe_id,status,kind,section,misses,present_ever from elements
    where site=? and ((status in ('approved','healed') and recipe_id is not null)
      or (kind='route' and (status='ignored' or (status='proposed' and recipe_id is not null))))`
      )
      .bind(siteId),
    isDecidedRow
  );
  return rows.flatMap(r => {
    const ctx = readContext(readJson(r.ctx));
    return ctx
      ? [
          {
            fp: r.fp,
            status: r.status,
            kind: r.kind,
            section: r.section,
            recipe: r.recipe_id,
            words: tok(ctx),
            gone: !!r.present_ever && (r.misses || 0) >= 3
          }
        ]
      : [];
  });
}
