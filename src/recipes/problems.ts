// Problemas de una receta que se le devuelven a la IA para un segundo intento. Cada comprobación devuelve sus mensajes (en inglés: los lee la IA).
import type { Catalog } from '../catalog/catalog.ts';
import { ITEM_FIELDS, STD_EVENTS } from '../catalog/standard.ts';
import { itemTexts, viewTexts, type Context, type Outcome } from '../shared/context.ts';
import { itemsOf, rowOf, type Params, type Source } from '../shared/params.ts';
import { normParams } from './params.ts';
import { fragile, fromMemory, hardcoded, nameLike, nameOK, seenTexts } from './read-signs.ts';

const required = (event: string): string[] => (Object.hasOwn(STD_EVENTS, event) && STD_EVENTS[event]?.req) || []; // obligatorios GA4

// Recorre los parámetros, también los de dentro de filas (rows) y de items (array).
function walkParams(p: Params, fn: (k: string, v: Source) => void): void {
  for (const [k, v] of Object.entries(p)) {
    fn(k, v);
    if (v.source === 'rows') walkParams(rowOf(v), fn);
    if (v.source === 'array') itemsOf(v).forEach(o => walkParams(o, fn));
  }
}
export const itemObjs = (items: Source | undefined): Params[] =>
  items?.source === 'rows' ? [rowOf(items)] : items?.source === 'array' ? itemsOf(items) : [];

// Un número o texto fijado que aparece en pantalla (precio, nombre, fecha, hora, id) cambia entre usuarios: debe leerse.
function hardcodedProblems(p: Params, seen: string[]): string[] {
  const out: string[] = [];
  walkParams(p, (k, v) => {
    if (k === 'currency' || !hardcoded(v, seen)) return;
    out.push(
      `param "${k}" hard-codes a value visible on the page (${JSON.stringify(v.value ?? v.pattern)}), which changes between ` +
        'products/clicks/orders; read it generically at event time (a pattern that captures ANY value, ' +
        'item/rows/element/url_param/path/memory) instead'
    );
  });
  return out;
}
// Prueba en seco: se aplica la receta a los textos capturados (bloque del clic / página) y se mira si el resultado tiene sentido.
function dryRunProblems(p: Params, ctx: Context): string[] {
  const out: string[] = [];
  walkParams(p, (k, v) => {
    if (v.source !== 'item' && v.source !== 'page') return;
    const texts = v.source === 'item' ? itemTexts(ctx).filter(x => v.self || !x.self) : viewTexts(ctx);
    const pool = texts.map(x => ({ t: x.t, fs: x.fs || 0, fw: x.fw || 400 })),
      n = Number(v.n || 0);
    if (!pool.length) return;
    let res: string | undefined;
    if (v.pick === 'prominent') res = pool.slice().sort((a, b) => b.fs - a.fs || b.fw - a.fw)[n]?.t;
    else if (v.pick === 'index') res = pool[n]?.t;
    else if (v.pick === 'number') res = pool.filter(x => /\d/.test(x.t))[n]?.t;
    else return; // los patrones se prueban en el navegador
    const idLike = /(^|_)id$/.test(k); // un id puede ser solo números
    const numLike = /(^|_)(value|price|quantity|amount|count|qty)$/.test(k);
    if (res == null) out.push(`param "${k}": ${v.pick}${n ? ' n=' + n : ''} finds nothing in the captured texts`);
    else if (nameLike(k) && !nameOK(res))
      out.push(
        `param "${k}" would read "${res}" (no letters) — pick the text that is actually the name (check fs/fw and order in the texts)`
      );
    else if (idLike && !/[a-z0-9]/i.test(res))
      out.push(`param "${k}" would read "${res}" (no letters or digits) — pick the text that is actually the id`);
    else if (numLike && !/\d/.test(res)) out.push(`param "${k}" would read "${res}" (no digits) — pick the text with the number`);
  });
  return out;
}
// Catálogo: parámetros permitidos para el evento y valores permitidos de los parámetros propios.
function catalogProblems(event: string, p: Params, cat: Catalog | undefined): string[] {
  const out: string[] = [],
    ce = cat?.events[event];
  if (!cat || !ce) return out;
  for (const [k, v] of Object.entries(p)) {
    if (!ce.params.includes(k))
      out.push(`param "${k}" is not in the catalog for ${event}; allowed params: ${ce.params.join(', ') || '(none)'}`);
    const vals = cat.params[k]?.values;
    if (vals && v.source === 'const' && !vals.includes(String(v.value))) out.push(`param "${k}" must be one of: ${vals.join(', ')}`);
  }
  return out;
}
export interface KnownEvent {
  event: string;
  params: string[];
}
// Almacenamiento/cookies: último recurso (exigen aprobación manual). Si el valor existe en memoria del embudo o en la página, se usa eso.
function storageProblems(p: Params, known: KnownEvent[]): string[] {
  const out: string[] = [],
    memParams = new Set(known.flatMap(k => k.params));
  walkParams(p, (k, v) => {
    if (v.source !== 'storage' && v.source !== 'cookie') return;
    const name = String(v.key || v.name || '');
    if (/\d{3,}/.test(name))
      out.push(`param "${k}" reads storage key "${name}", which contains an id of ONE visit; never hard-code ids in keys`);
    else if (memParams.has(k))
      out.push(
        `param "${k}" is already captured by an earlier event (input.site_events): read it with {"source":"memory","param":"${k}"} ` +
          'instead of storage (storage needs manual approval)'
      );
  });
  return out;
}
// Filas: una lista entera no es un valor, y si la página tiene filas los items se leen de ellas.
function rowsProblems(event: string, p: Params, ctx: Context): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(p)) {
    if (v.source === 'rows' && k !== 'items')
      out.push(
        `param "${k}" uses rows (a list of ALL rows) for a single value; read the chosen value instead (element, item, page, ` +
          'or memory of an earlier event such as select_* — see input.site_events)'
      );
  }
  if (ctx.rows && required(event).length && p.items?.source === 'array' && JSON.stringify(p.items).includes('"page"'))
    out.push(
      'the page has repeated rows (element.rows): build items with {"source":"rows","of":{...}} so every line is captured, not a fixed array'
    );
  return out;
}
function selectorProblems(p: Params): string[] {
  const out: string[] = [];
  walkParams(p, (k, v) => {
    if (fragile(v)) out.push(`param "${k}" uses a fragile selector "${String(v.selector)}"; use item/page/rows sources instead`);
  });
  return out;
}
const itemFieldProblems = (p: Params): string[] =>
  itemObjs(p.items)
    .flatMap(o => Object.keys(o))
    .filter(k => !ITEM_FIELDS.includes(k))
    .map(k => `items field "${k}" is not a GA4 item field (${ITEM_FIELDS.join(', ')})`);
// Obligatorios de GA4 que faltan (los que completa la memoria del embudo no cuentan).
const requiredProblems = (event: string, p: Params): string[] =>
  required(event)
    .filter(f => !(fromMemory(event, f) || f in p || (f === 'items' && ITEM_FIELDS.some(k => k in p))))
    .map(
      f =>
        `${event} requires "${f}" (GA4); read it from the page (item/page/rows), the URL or memory — if it truly cannot be read, answer "ignore"`
    );

// r: respuesta de la IA; ctx y out: lo que se le envió; known: eventos que el sitio ya tiene; cat: catálogo efectivo.
export function problems(
  r: { event: string; params: unknown },
  ctx: Context,
  out: Outcome[],
  { known = [], cat }: { known?: KnownEvent[]; cat?: Catalog } = {}
): string[] {
  const p = normParams(r.params);
  return [
    ...hardcodedProblems(p, seenTexts(ctx, out)),
    ...dryRunProblems(p, ctx),
    ...catalogProblems(r.event, p, cat),
    ...storageProblems(p, known),
    ...rowsProblems(r.event, p, ctx),
    ...selectorProblems(p),
    ...itemFieldProblems(p),
    ...requiredProblems(r.event, p)
  ];
}
