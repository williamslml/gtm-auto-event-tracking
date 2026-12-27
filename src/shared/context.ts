// Contexto de un elemento, tal como lo describe argoz.js: qué es, dónde está y qué tiene alrededor. Lo que llega con otro tipo se quita.
import { arr, isNumber, isObj, isText, optNumber, optText, texts, type Json } from './guards.ts';

// Un texto con su aspecto: tamaño (fs) y grosor (fw) de letra. self: es el del propio elemento.
export interface Styled {
  t: string;
  fs?: number;
  fw?: number;
  self?: boolean;
}
export interface Neighbor {
  text: string;
  sel: string;
}
export interface Context extends Json {
  tag: string;
  path: string;
  role?: string;
  type?: string;
  text?: string;
  title?: string;
  heading?: string;
  href?: string;
  fields?: string;
  formId?: string;
  og?: string;
  from?: string;
  step?: string;
  currency?: string;
  choice?: string;
  media?: string;
  host?: string;
  zone?: string;
  example?: string;
  types?: string[];
}
const TEXTS = [
  'role',
  'type',
  'text',
  'title',
  'heading',
  'href',
  'fields',
  'formId',
  'og',
  'from',
  'step',
  'currency',
  'choice',
  'media',
  'host',
  'zone',
  'example'
] as const;

// Listas de textos con su aspecto ({ t, fs, fw… }): solo valores simples. Un objeto con su propio toString rompería a quien lo lea.
const simple = (o: Json): Json =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)));
const entries = (list: unknown): Json[] =>
  arr(list)
    .filter(isObj)
    .map(simple)
    .filter(o => Object.values(o).some(isText));

export function readContext(c: unknown): Context | null {
  if (!isObj(c) || !isText(c.tag) || !/^[\w-]{1,40}$/.test(c.tag) || !isText(c.path)) return null;
  const o: Json = { ...c };
  for (const k of TEXTS) if (o[k] != null && !isText(o[k])) delete o[k];
  for (const k of ['types', 'data']) if (o[k] != null) o[k] = texts(o[k]);
  for (const k of ['view', 'neighbors', 'query']) if (o[k] != null) o[k] = entries(o[k]);
  // Cuántos elementos iguales hay (botones gemelos o tarjetas de un listado) y qué opciones muestran.
  for (const k of ['group', 'cmp']) {
    const g = o[k];
    if (g == null) continue;
    if (!isObj(g) || !Number.isFinite(g.count)) delete o[k];
    else o[k] = { count: g.count, ...(Array.isArray(g.options) ? { options: texts(g.options) } : {}) };
  }
  if (o.item != null) {
    if (isObj(o.item) && Array.isArray(o.item.texts)) o.item = { ...o.item, texts: entries(o.item.texts) };
    else delete o.item;
  }
  if (o.rows != null) {
    if (isObj(o.rows) && Array.isArray(o.rows.sample)) o.rows = { ...o.rows, sample: o.rows.sample.filter(Array.isArray).map(entries) };
    else delete o.rows;
  }
  const text = Object.fromEntries(TEXTS.flatMap(k => (isText(o[k]) ? [[k, o[k]]] : [])));
  return { ...o, ...text, tag: c.tag, path: c.path, ...(o.types == null ? {} : { types: texts(o.types) }) };
}
// Lo guardado en la base; si no se entiende, un contexto vacío.
export const storedContext = (x: unknown): Context => readContext(x) || { tag: '', path: '' };

const styled = (list: unknown): Styled[] =>
  arr(list).flatMap(x =>
    isObj(x) && isText(x.t) ? [{ t: x.t, fs: optNumber(x.fs), fw: optNumber(x.fw), ...(x.self ? { self: true } : {}) }] : []
  );
export const itemTexts = (c: Context): Styled[] => (isObj(c.item) ? styled(c.item.texts) : []);
export const viewTexts = (c: Context): Styled[] => styled(c.view);
export const rowTexts = (c: Context): Styled[][] => (isObj(c.rows) ? arr(c.rows.sample).map(styled) : []);
export const neighbors = (c: Context): Neighbor[] =>
  arr(c.neighbors).flatMap(n => (isObj(n) ? [{ text: optText(n.text) || '', sel: optText(n.sel) || '' }] : []));

// Qué pasó después de una acción: peticiones (net), textos nuevos (added), dirección que quedó (url) o página a la que llevó (landed).
export interface NetCall extends Json {
  m: string;
  p: string;
}
export interface Outcome extends Json {
  url?: string;
  added?: Json[];
  net?: NetCall[];
  landed?: Json & { path: string };
}
const isCall = (n: unknown): n is NetCall => isObj(n) && isText(n.m) && isText(n.p);
const isLanded = (x: unknown): x is Json & { path: string } => isObj(x) && isText(x.path);
// La petición salió bien (2xx).
export const succeeded = (n: NetCall): boolean => isNumber(n.s) && n.s >= 200 && n.s < 300;

// Lo que se guarda. El orden de las claves se conserva: dos resultados iguales se reconocen por su texto.
export function cleanOutcome(x: unknown): Json | null {
  if (!isObj(x)) return null;
  const o: Json = { ...x };
  if (o.url != null && !isText(o.url)) delete o.url;
  if (o.added != null) o.added = arr(o.added).filter(isObj);
  if (o.net != null) o.net = arr(o.net).filter(isCall);
  if (o.landed != null && !isLanded(o.landed)) delete o.landed;
  return Object.keys(o).length ? o : null;
}
// Lo mismo, para usarlo.
export function readOutcome(x: unknown): Outcome | null {
  const o = cleanOutcome(x);
  return (
    o && {
      ...o,
      url: optText(o.url),
      added: o.added == null ? undefined : arr(o.added).filter(isObj),
      net: o.net == null ? undefined : arr(o.net).filter(isCall),
      landed: isLanded(o.landed) ? o.landed : undefined
    }
  );
}
