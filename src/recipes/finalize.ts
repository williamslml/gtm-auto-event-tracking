// De la respuesta de la IA a lo que se guarda: normaliza, ordena los items, corrige lecturas, limpia y deja solo lo que permite el catálogo.
import { enforce, type Catalog } from '../catalog/catalog.ts';
import { ITEM_FIELDS, STD_EVENTS, type EventDef } from '../catalog/standard.ts';
import { itemTexts, rowTexts, viewTexts, type Context, type Outcome, type Styled } from '../shared/context.ts';
import { isText } from '../shared/guards.ts';
import { itemsOf, rowOf, type Params, type Source } from '../shared/params.ts';
import { normParams } from './params.ts';
import { itemObjs } from './problems.ts';
import { fragile, fromMemory, hardcoded, nameLike, nameOK, seenTexts } from './read-signs.ts';

// Eventos con items[] (esquema GA4): si la IA deja campos de item sueltos o parte un item en varios, se reordena.
const hasItems = (event: string): boolean => Object.hasOwn(STD_EVENTS, event) && !!STD_EVENTS[event]?.params.includes('items');
const onlyItemFields = (o: Params): boolean => Object.keys(o).every(k => ITEM_FIELDS.includes(k));
function shapeItems(event: string, p: Params): Params {
  if (!hasItems(event)) return p;
  const out: Params = { ...p },
    parts = out.items?.source === 'array' ? itemsOf(out.items) : [];
  if (out.items && parts.length > 1 && parts.every(onlyItemFields))
    out.items = { ...out.items, of: [Object.fromEntries(parts.flatMap(Object.entries<Source>))] }; // [{item_name},{price}] → [{item_name, price}]
  const loose = Object.keys(out).filter(k => ITEM_FIELDS.includes(k) && k !== 'coupon');
  if (!out.items && loose.length) {
    out.items = { source: 'array', of: [Object.fromEntries(loose.map(k => [k, out[k]]))] };
    loose.forEach(k => delete out[k]);
  }
  return out;
}

// Corrección determinista con los textos capturados: si un nombre leería un texto sin letras ("$") o un precio uno sin números,
// se apunta al texto más destacado que sí cumple. Las cantidades y los ids no se corrigen, solo se señalan a la IA: el texto más
// destacado con números suele ser el precio, y el que tiene letras, el nombre. Dentro de filas (rows) se usa una fila de muestra.
const prom = (a: Styled, b: Styled): number => (b.fs || 0) - (a.fs || 0) || (b.fw || 400) - (a.fw || 400);
const hasDigit = (t: string): boolean => /\d/.test(t);
function fixPick(k: string, v: Source, pool: Styled[]): Source {
  if (!isText(v.pick) || !['prominent', 'index', 'number'].includes(v.pick) || !pool.length) return v;
  const list = pool.filter(x => v.self || !x.self);
  const ordered = v.pick === 'prominent' ? list.slice().sort(prom) : v.pick === 'number' ? list.filter(x => hasDigit(x.t)) : list;
  const cur = ordered[Number(v.n || 0)]?.t;
  const best = (test: (t: string) => boolean): Source => {
    const i = list
      .slice()
      .sort(prom)
      .findIndex(x => test(x.t));
    return i < 0 ? v : { ...v, pick: 'prominent', n: i };
  };
  if (nameLike(k) && (cur == null || !nameOK(cur))) return best(nameOK);
  if (/(^|_)(value|price|amount)$/.test(k) && (cur == null || !hasDigit(cur))) return { ...best(hasDigit), extract: 'number' };
  return v;
}
function fixParams(p: Params, ctx: Context): Params {
  const itemPool = itemTexts(ctx),
    pagePool = viewTexts(ctx),
    rowPool = rowTexts(ctx)[0] || [];
  const one = (k: string, v: Source, inRow: boolean): Source =>
    v.source === 'item' ? fixPick(k, v, inRow ? rowPool : itemPool) : v.source === 'page' ? fixPick(k, v, pagePool) : v;
  const each = (o: Params, inRow: boolean): Params => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, one(k, v, inRow)]));
  const out: Params = {};
  for (const [k, v] of Object.entries(p)) {
    if (v.source === 'array') out[k] = { ...v, of: itemsOf(v).map(o => each(o, false)) };
    else if (v.source === 'rows') out[k] = { ...v, of: each(rowOf(v), true) };
    else out[k] = one(k, v, false);
  }
  return out;
}
// Quita lo inválido y fija la moneda del sitio.
function cleanParams(p: Params, currency: string | null | undefined, seen: string[]): Params {
  const out: Params = { ...p };
  for (const [k, v] of Object.entries(out)) {
    // Una lista entera no es un valor. Y si tras el reintento sigue fijando un valor dinámico, se quita: mejor sin el dato que con uno
    // falso para el resto de casos.
    if (fragile(v) || (v.source === 'rows' && k !== 'items') || (k !== 'currency' && hardcoded(v, seen))) delete out[k];
  }
  if (out.items) {
    const fix = (o: Params): Params =>
      Object.fromEntries(Object.entries(o).filter(([k, v]) => ITEM_FIELDS.includes(k) && !fragile(v) && !hardcoded(v, seen)));
    if (out.items.source === 'rows') out.items = { ...out.items, of: fix(rowOf(out.items)) };
    if (out.items.source === 'array')
      out.items = {
        ...out.items,
        of: itemsOf(out.items)
          .map(fix)
          .filter(o => Object.keys(o).length)
      };
    if (!itemObjs(out.items).some(o => Object.keys(o).length)) delete out.items;
  }
  // La moneda del sitio manda siempre (venga como venga la propuesta de la IA).
  if (currency && (out.currency || 'value' in out || 'items' in out || 'price' in out)) out.currency = { source: 'const', value: currency };
  return out;
}

export function finalParams(
  event: string,
  params: unknown,
  ctx: Context,
  out: Outcome[],
  currency: string | null | undefined,
  cat: Catalog
): Params | null {
  return enforce(event, cleanParams(fixParams(shapeItems(event, normParams(params)), ctx), currency, seenTexts(ctx, out)), cat);
}

// ¿Falta un obligatorio de GA4 que la memoria del embudo no puede completar?
export const incomplete = (event: string, def: EventDef, params: Params): boolean =>
  (def.req || []).some(f => !params[f] && !fromMemory(event, f));
