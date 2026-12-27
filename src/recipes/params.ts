// Normaliza la receta que propone la IA al formato que lee argoz.js.
import { isObj, obj, type Json } from '../shared/guards.ts';
import { isSource, type Params, type Source } from '../shared/params.ts';

// Fuentes que exigen aprobación manual (leen almacenamiento, cookies o mensajes de otros orígenes).
export const SENS = /"source":"(storage|cookie|message)"/;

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
function withSource(r: Json): Source | null {
  if (r.source) return isSource(r) ? r : null;
  const s = Object.keys(r).find(x => SOURCES.includes(x));
  if (!s) return null;
  const inner = r[s];
  // source, primero: la receta se compara por su texto con las que ya existen.
  const long = { source: s, ...(typeof inner === 'object' ? inner : { value: inner }) };
  return isSource(long) ? long : null;
}
// Alternativas ("or"): se normalizan igual; si no queda ninguna válida, se quita la clave.
function withAlternatives(r: Source): Source {
  const alt = Object.values(normParams(Object.fromEntries((Array.isArray(r.or) ? r.or : [r.or]).map((x: unknown, i) => [i, x]))));
  if (alt.length) return { ...r, or: alt };
  const { or: _, ...rest } = r;
  return { ...rest, source: r.source };
}
const listed = (x: unknown): unknown[] => (Array.isArray(x) ? x : [x]);
export function normParams(params: unknown): Params {
  const out: Params = {};
  for (const [k, v] of params && typeof params === 'object' ? Object.entries<unknown>({ ...params }) : []) {
    if (!isObj(v)) continue;
    let r = withSource(v);
    if (!r || !SOURCES.includes(r.source)) continue;
    if (r.source === 'array') r = { ...r, of: listed(r.of).filter(Boolean).map(normParams) };
    if (r.source === 'rows') r = { ...r, of: normParams(Object.assign({}, ...listed(r.of).map(obj))) }; // una receta por fila
    if (r.or) r = withAlternatives(r);
    out[k] = r;
  }
  return out;
}
