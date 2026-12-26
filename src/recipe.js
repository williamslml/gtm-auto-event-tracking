// Recetas que propone la IA: se normalizan, se validan (los problemas vuelven a la IA) y se limpian antes de guardarse.
import { enforce, STD_EVENTS, ITEM_FIELDS } from './catalog.js';

// Fuentes que exigen aprobación manual (leen almacenamiento, cookies o mensajes de otros orígenes).
export const SENS = /"source":"(storage|cookie|message)"/;

// ---- Normalización ----
// Normaliza recetas al formato que lee argoz.js ({source:'dom',selector:...}). Algunos modelos escriben {dom:{selector:...}}.
const SOURCES = [
  'const',
  'section',
  'zone',
  'item',
  'page',
  'rows',
  'memory',
  'path',
  'url',
  'element',
  'dom',
  'meta',
  'jsonld',
  'global',
  'url_param',
  'storage',
  'cookie',
  'message',
  'array',
  'selected'
];
// {dom:{selector}} o {const:'x'} → {source:'dom',selector} o {source:'const',value:'x'}. Sin fuente conocida, null.
function withSource(r) {
  if (r.source) return r;
  const s = Object.keys(r).find(x => SOURCES.includes(x));
  return s ? { source: s, ...(typeof r[s] === 'object' ? r[s] : { value: r[s] }) } : null;
}
// Alternativas ("or"): se normalizan igual; si no queda ninguna válida, se quita la clave.
function withAlternatives(r) {
  const alt = Object.values(normParams(Object.fromEntries((Array.isArray(r.or) ? r.or : [r.or]).map((x, i) => [i, x]))));
  if (alt.length) return { ...r, or: alt };
  const { or, ...rest } = r;
  return rest;
}
export function normParams(params) {
  const out = {};
  for (const [k, v] of Object.entries(params && typeof params === 'object' ? params : {})) {
    if (!v || typeof v !== 'object') continue;
    let r = withSource(v);
    if (!r || !SOURCES.includes(r.source)) continue;
    if (r.source === 'array') r = { ...r, of: (Array.isArray(r.of) ? r.of : [r.of]).filter(Boolean).map(normParams) };
    if (r.source === 'rows') r = { ...r, of: normParams(Array.isArray(r.of) ? Object.assign({}, ...r.of) : r.of) }; // una receta por fila
    if (r.or) r = withAlternatives(r);
    out[k] = r;
  }
  return out;
}

// Eventos con items[] (esquema GA4): si la IA deja campos de item sueltos o parte un item en varios, se reordena.
const ITEM_EVENTS = Object.entries(STD_EVENTS)
  .filter(([, e]) => e.params.includes('items'))
  .map(([k]) => k);
const onlyItemFields = o => Object.keys(o).every(k => ITEM_FIELDS.includes(k));
function shapeItems(event, p) {
  if (!ITEM_EVENTS.includes(event)) return p;
  const out = { ...p };
  if (out.items && out.items.source === 'array' && out.items.of.length > 1 && out.items.of.every(onlyItemFields))
    out.items = { ...out.items, of: [Object.assign({}, ...out.items.of)] }; // [{item_name},{price}] → [{item_name, price}]
  const loose = Object.keys(out).filter(k => ITEM_FIELDS.includes(k) && k !== 'coupon');
  if (!out.items && loose.length) {
    out.items = { source: 'array', of: [Object.fromEntries(loose.map(k => [k, out[k]]))] };
    loose.forEach(k => delete out[k]);
  }
  return out;
}

// ---- Validación de recetas ----
const REQ = Object.fromEntries(
  Object.entries(STD_EVENTS)
    .filter(([, e]) => e.req?.length)
    .map(([k, e]) => [k, e.req])
); // obligatorios GA4
// Rutas posicionales largas o clases con hash.
const BADSEL = /nth-(of-type|child)|(\s*>\s*\S+){3,}|__[a-z0-9]{4,}\b|\bcss-[a-z0-9]+|\bsc-[a-z]/i;
const fragile = v => v?.source === 'dom' && BADSEL.test(v.selector || '');
// Pasos posteriores del embudo: la memoria completa value/items/currency (nunca transaction_id).
const LATER = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/;
const fromMemory = (event, field) => LATER.test(event) && field !== 'transaction_id';

// Recorre los parámetros, también los de dentro de filas (rows) y de items (array).
function walkParams(p, fn) {
  for (const [k, v] of Object.entries(p || {})) {
    fn(k, v);
    if (v?.source === 'rows') walkParams(v.of, fn);
    if (v?.source === 'array') (v.of || []).forEach(o => walkParams(o, fn));
  }
}
function itemObjs(items) {
  return !items ? [] : items.source === 'rows' ? [items.of || {}] : items.source === 'array' ? items.of || [] : [];
}

// Textos que vio la IA (bloque, filas, página, resultado): sirven para detectar valores "fijos" que en realidad son dinámicos.
const norm = s =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
function seenTexts(ctx, out) {
  const t = [ctx?.text, ctx?.heading, ctx?.title, ctx?.choice, ctx?.media];
  (ctx?.item?.texts || []).forEach(x => t.push(x.t));
  (ctx?.view || []).forEach(x => t.push(x.t));
  (ctx?.rows?.sample || []).flat().forEach(x => t.push(x.t));
  (ctx?.neighbors || []).forEach(x => t.push(x.text));
  (Array.isArray(out) ? out : [out]).forEach(o => (o?.added || []).forEach(x => t.push(x.text)));
  return t
    .filter(Boolean)
    .map(norm)
    .filter(x => x.length >= 2);
}
// ¿El parámetro fija un valor dinámico? (const que aparece en pantalla, o un patrón cuyo grupo capturado —o el patrón entero
// si no tiene grupo— es literalmente un texto visible: "(Mat Pro 6 mm)", "1203", "(Reformer|Mat|Privada)").
// Los textos FUERA del grupo ("Número del pedido:\s*(\d+)") son etiquetas, y esas sí están bien.
function hardcoded(v, seen) {
  const hit = n => n.length >= 2 && seen.some(s => s === n || (n.length >= 4 && s.includes(n)));
  if (v?.source === 'const') return hit(norm(v.value));
  if (v?.pattern && /^(page|item|path|url)$/.test(v.source)) {
    const g = String(v.pattern).match(/\((?!\?)([^()]*)\)/),
      target = g ? g[1] : String(v.pattern);
    const parts = target
      .replace(/\\[sdwbSDWB]|[\^$.*+?{}[\]]|\\./g, ' ')
      .split('|')
      .map(x => norm(x))
      .filter(x => x.length >= 3);
    return parts.some(hit);
  }
  return false;
}
const nameOK = t => {
  const l = (String(t).match(/[a-zà-ÿ]/gi) || []).length,
    d = (String(t).match(/[0-9]/g) || []).length;
  return l >= 3 && l > d;
};

// Problemas que se le devuelven a la IA para un segundo intento. Cada comprobación devuelve sus mensajes (en inglés: los lee la IA).

// Un número o texto fijado que aparece en pantalla (precio, nombre, fecha, hora, id) cambia entre usuarios: debe leerse.
function hardcodedProblems(p, seen) {
  const out = [];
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
function dryRunProblems(p, ctx) {
  const out = [];
  walkParams(p, (k, v) => {
    if (!v || !['item', 'page'].includes(v.source)) return;
    const texts = v.source === 'item' ? (ctx?.item?.texts || []).filter(x => v.self || !x.self) : ctx?.view || [];
    const pool = texts.map(x => ({ t: x.t, fs: x.fs || 0, fw: x.fw || 400 }));
    if (!pool.length) return;
    let res;
    if (v.pick === 'prominent') res = pool.slice().sort((a, b) => b.fs - a.fs || b.fw - a.fw)[v.n || 0]?.t;
    else if (v.pick === 'index') res = pool[v.n || 0]?.t;
    else if (v.pick === 'number') res = pool.filter(x => /\d/.test(x.t))[v.n || 0]?.t;
    else return; // los patrones se prueban en el navegador
    const nameLike = /(^|_)(name|title|brand|category|variant)$/.test(k);
    const idLike = /(^|_)id$/.test(k); // un id puede ser solo números
    const numLike = /(^|_)(value|price|quantity|amount|count|qty)$/.test(k);
    if (res == null) out.push(`param "${k}": ${v.pick}${v.n ? ' n=' + v.n : ''} finds nothing in the captured texts`);
    else if (nameLike && !nameOK(res))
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
function catalogProblems(event, p, cat) {
  const out = [],
    ce = cat?.events?.[event];
  if (!ce) return out;
  for (const [k, v] of Object.entries(p)) {
    if (!ce.params.includes(k))
      out.push(`param "${k}" is not in the catalog for ${event}; allowed params: ${ce.params.join(', ') || '(none)'}`);
    const vals = cat.params[k]?.values;
    if (vals && v?.source === 'const' && !vals.includes(String(v.value))) out.push(`param "${k}" must be one of: ${vals.join(', ')}`);
  }
  return out;
}
// Almacenamiento/cookies: último recurso (exigen aprobación manual). Si el valor existe en memoria del embudo o en la página, se usa eso.
function storageProblems(p, known) {
  const out = [],
    memParams = new Set((known || []).flatMap(k => k.params));
  walkParams(p, (k, v) => {
    if (!['storage', 'cookie'].includes(v?.source)) return;
    if (/\d{3,}/.test(v.key || v.name || ''))
      out.push(`param "${k}" reads storage key "${v.key || v.name}", which contains an id of ONE visit; never hard-code ids in keys`);
    else if (memParams.has(k))
      out.push(
        `param "${k}" is already captured by an earlier event (input.site_events): read it with {"source":"memory","param":"${k}"} ` +
          'instead of storage (storage needs manual approval)'
      );
  });
  return out;
}
// Filas: una lista entera no es un valor, y si la página tiene filas los items se leen de ellas.
function rowsProblems(event, p, ctx) {
  const out = [];
  for (const [k, v] of Object.entries(p)) {
    if (v?.source === 'rows' && k !== 'items')
      out.push(
        `param "${k}" uses rows (a list of ALL rows) for a single value; read the chosen value instead (element, item, page, ` +
          'or memory of an earlier event such as select_* — see input.site_events)'
      );
  }
  if (ctx?.rows && REQ[event] && p.items?.source === 'array' && JSON.stringify(p.items).includes('"page"'))
    out.push(
      'the page has repeated rows (element.rows): build items with {"source":"rows","of":{...}} so every line is captured, not a fixed array'
    );
  return out;
}
function selectorProblems(p) {
  const out = [];
  walkParams(p, (k, v) => {
    if (fragile(v)) out.push(`param "${k}" uses a fragile selector "${v.selector}"; use item/page/rows sources instead`);
  });
  return out;
}
function itemFieldProblems(p) {
  const out = [];
  for (const o of itemObjs(p.items)) {
    for (const k of Object.keys(o)) {
      if (!ITEM_FIELDS.includes(k)) out.push(`items field "${k}" is not a GA4 item field (${ITEM_FIELDS.join(', ')})`);
    }
  }
  return out;
}
// Obligatorios de GA4 que faltan (los que completa la memoria del embudo no cuentan).
function requiredProblems(event, p) {
  const out = [];
  for (const f of REQ[event] || []) {
    if (fromMemory(event, f) || f in p || (f === 'items' && ITEM_FIELDS.some(k => k in p))) continue;
    out.push(
      `${event} requires "${f}" (GA4); read it from the page (item/page/rows), the URL or memory — if it truly cannot be read, answer "ignore"`
    );
  }
  return out;
}
// r: respuesta de la IA; ctx y out0: lo que se le envió; known: eventos que el sitio ya tiene; cat: catálogo efectivo.
export function problems(r, ctx, out0, { known, cat } = {}) {
  const p = normParams(r.params),
    seen = seenTexts(ctx, out0);
  return [
    ...hardcodedProblems(p, seen),
    ...dryRunProblems(p, ctx),
    ...catalogProblems(r.event, p, cat),
    ...storageProblems(p, known),
    ...rowsProblems(r.event, p, ctx),
    ...selectorProblems(p),
    ...itemFieldProblems(p),
    ...requiredProblems(r.event, p)
  ];
}

// ---- Limpieza final (determinista) ----
// Corrección determinista con los textos capturados: si un nombre leería un texto sin letras ("$") o un precio uno sin números,
// se apunta al texto más destacado que sí cumple. Las cantidades y los ids no se corrigen, solo se señalan a la IA: el texto más
// destacado con números suele ser el precio, y el que tiene letras, el nombre. Dentro de filas (rows) se usa una fila de muestra.
const prom = (a, b) => (b.fs || 0) - (a.fs || 0) || (b.fw || 400) - (a.fw || 400);
function fixPick(k, v, pool) {
  if (!v || !['item', 'page'].includes(v.source) || !['prominent', 'index', 'number'].includes(v.pick) || !pool.length) return v;
  const list = pool.filter(x => v.self || !x.self);
  const ordered = v.pick === 'prominent' ? list.slice().sort(prom) : v.pick === 'number' ? list.filter(x => /\d/.test(x.t)) : list;
  const cur = ordered[v.n || 0]?.t;
  const nameLike = /(^|_)(name|title|brand|category|variant)$/.test(k),
    numLike = /(^|_)(value|price|amount)$/.test(k);
  const best = test => {
    const s = list.slice().sort(prom),
      i = s.findIndex(x => test(x.t));
    return i < 0 ? v : { ...v, pick: 'prominent', n: i };
  };
  if (nameLike && (cur == null || !nameOK(cur))) return best(nameOK);
  if (numLike && (cur == null || !/\d/.test(cur))) return { ...best(t => /\d/.test(t)), extract: 'number' };
  return v;
}
function fixParams(p, ctx) {
  const itemPool = ctx?.item?.texts || [],
    pagePool = ctx?.view || [],
    rowPool = (ctx?.rows?.sample || [])[0] || [];
  const one = (k, v, inRow) =>
    v?.source === 'item' ? fixPick(k, v, inRow ? rowPool : itemPool) : v?.source === 'page' ? fixPick(k, v, pagePool) : v;
  const each = (o, inRow) => Object.fromEntries(Object.entries(o).map(([a, b]) => [a, one(a, b, inRow)]));
  const out = {};
  for (const [k, v] of Object.entries(p || {})) {
    if (v?.source === 'array') out[k] = { ...v, of: (v.of || []).map(o => each(o, false)) };
    else if (v?.source === 'rows') out[k] = { ...v, of: each(v.of || {}, true) };
    else out[k] = one(k, v, false);
  }
  return out;
}
// Quita lo inválido y fija la moneda del sitio.
function cleanParams(p, currency, seen = []) {
  const out = { ...p };
  for (const [k, v] of Object.entries(out)) if (fragile(v)) delete out[k];
  for (const [k, v] of Object.entries(out)) if (v?.source === 'rows' && k !== 'items') delete out[k]; // una lista entera no es un valor
  // Si tras el reintento sigue fijando un valor dinámico, se quita: mejor sin el dato que con uno falso para el resto de casos.
  for (const [k, v] of Object.entries(out)) if (k !== 'currency' && hardcoded(v, seen)) delete out[k];
  if (out.items) {
    const fix = o =>
      Object.fromEntries(Object.entries(o).filter(([k, v]) => ITEM_FIELDS.includes(k) && !fragile(v) && !hardcoded(v, seen)));
    if (out.items.source === 'rows') out.items = { ...out.items, of: fix(out.items.of || {}) };
    if (out.items.source === 'array') out.items = { ...out.items, of: (out.items.of || []).map(fix).filter(o => Object.keys(o).length) };
    if (!itemObjs(out.items).some(o => Object.keys(o).length)) delete out.items;
  }
  // La moneda del sitio manda siempre (venga como venga la propuesta de la IA).
  if (currency && (out.currency || 'value' in out || 'items' in out || 'price' in out)) out.currency = { source: 'const', value: currency };
  return out;
}

// De la respuesta de la IA a lo que se guarda: normaliza, ordena los items, corrige lecturas, limpia y deja
// solo lo que el catálogo permite para ese evento (parámetros, valores, campos GA4 de items).
export function finalParams(event, params, ctx, out, currency, cat) {
  const cleaned = cleanParams(fixParams(shapeItems(event, normParams(params)), ctx), currency, seenTexts(ctx, out));
  return enforce(event, cleaned, cat);
}

// ¿Falta un obligatorio de GA4 que la memoria del embudo no puede completar?
export const incomplete = (event, def, params) => (def.req || []).some(f => !params[f] && !fromMemory(event, f));
