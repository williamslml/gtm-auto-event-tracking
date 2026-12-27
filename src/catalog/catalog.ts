// Catálogo efectivo de un sitio: el estándar (src/catalog/standard.ts) más lo propio, cómo se le cuenta a la IA y cómo se hace cumplir.
import { isObj, isText, obj, texts, type Json } from '../shared/guards.ts';
import { isSource, rowOf, itemsOf, type Params } from '../shared/params.ts';
import { ITEM_FIELDS, STD_EVENTS, STD_PARAMS, type EventDef, type Kind, type ParamDef } from './standard.ts';

export interface CatalogEvent extends EventDef {
  kind: Kind;
  note?: string;
  std?: boolean;
  custom?: boolean;
}
export interface Catalog {
  events: Record<string, CatalogEvent>;
  params: Record<string, ParamDef>;
}

const kindOf = (group: string): Kind => (group === 'ecommerce' ? 'ecommerce' : group === 'ga4' ? 'standard' : 'custom');
const NAME = /^[a-z][a-z0-9_]{0,39}$/;
// Sin prototipo: "constructor" no es un evento.
const bare = <T>(): Record<string, T> => {
  const o: Record<string, T> = {};
  Object.setPrototypeOf(o, null);
  return o;
};
const fields = (x: unknown): [string, unknown][] => Object.entries(x || {});

// Lo propio puede añadir eventos/parámetros o sumar parámetros a un evento base (el ecommerce no admite parámetros fuera de GA4).
// "disabled" desactiva eventos base que no sean de ecommerce.
export function catalogFor(cfg: { catalog?: Json }): Catalog {
  const own = cfg.catalog || {},
    events = bare<CatalogEvent>(),
    params = bare<ParamDef>();
  for (const [k, p] of Object.entries(STD_PARAMS)) if (p.scope !== 'user') params[k] = p;
  for (const [k, x] of fields(own.params)) {
    const p = obj(x);
    if (NAME.test(k) && !STD_PARAMS[k])
      params[k] = {
        type: p.type === 'number' ? 'number' : 'text',
        desc: isText(p.desc) ? p.desc : '',
        values: Array.isArray(p.values) ? p.values.map(String) : undefined,
        custom: true
      };
  }
  const disabled = new Set(texts(own.disabled));
  for (const [k, e] of Object.entries(STD_EVENTS))
    if (!disabled.has(k) || e.group === 'ecommerce') events[k] = { ...e, kind: kindOf(e.group), params: [...e.params], std: true };
  for (const [k, x] of fields(own.events)) {
    if (!NAME.test(k)) continue;
    const e = obj(x),
      desc = isText(e.desc) ? e.desc : '',
      extra = texts(e.params).filter(p => params[p] && p !== 'items'),
      base = events[k];
    if (base) {
      if (base.group !== 'ecommerce') base.params = [...new Set([...base.params, ...extra])];
      if (desc) base.note = desc;
    } else events[k] = { group: 'site', kind: 'custom', params: extra, desc, conversion: e.conversion === true, custom: true };
  }
  return { events, params };
}

// Versión compacta para el prompt.
export function catalogPrompt(cat: Catalog): string {
  const ev = Object.entries(cat.events)
    .map(
      ([k, e]) =>
        `${k}${e.conversion ? ' [conversion]' : ''}: ${e.desc}${e.note ? ' — ' + e.note : ''} | params: ${e.params.join(', ') || '(none)'}${e.req?.length ? ' | required: ' + e.req.join(', ') : ''}`
    )
    .join('\n');
  const own = Object.entries(cat.params)
    .filter(([, p]) => p.custom || p.values)
    .map(([k, p]) => `${k} (${p.type}): ${p.desc}${p.values ? ' | allowed values: ' + p.values.join(', ') : ''}`)
    .join('\n');
  return `EVENT CATALOG (the ONLY allowed event names):\n${ev}\n${own ? 'PARAMS WITH RULES:\n' + own + '\n' : ''}items[] fields (GA4; each item needs item_id or item_name): ${ITEM_FIELDS.join(', ')}
HOUSE CONVENTION: section = page type, ALWAYS {"source":"section"} (Argoz fills it per page); sub_section = zone of the click, ALWAYS {"source":"zone"}; option = text/name of the clicked element, usually {"source":"element"}.`;
}

// Hace cumplir el catálogo: quita parámetros no permitidos para el evento, campos de items no GA4 y valores no permitidos.
// section y sub_section siempre se leen con sus fuentes fijas.
export function enforce(event: string, params: Json, cat: Catalog): Params | null {
  const e = cat.events[event];
  if (!e) return null;
  const out: Params = {},
    keep = (o: Params): Params => Object.fromEntries(Object.entries(o).filter(([f]) => ITEM_FIELDS.includes(f)));
  for (const [k, v] of Object.entries(params)) {
    if (!e.params.includes(k) || !isSource(v)) continue;
    const values = cat.params[k]?.values;
    if (values && k !== 'section' && v.source === 'const' && !values.includes(String(v.value))) continue;
    if (k === 'items' && v.source === 'rows') out[k] = { ...v, of: keep(rowOf(v)) };
    else if (k === 'items' && v.source === 'array')
      out[k] = {
        ...v,
        of: itemsOf(v)
          .map(keep)
          .filter(o => Object.keys(o).length)
      };
    else out[k] = v;
  }
  if (e.params.includes('section')) out.section = { source: 'section' };
  if (e.params.includes('sub_section')) out.sub_section = { source: 'zone' };
  return out;
}

// Validación del catálogo propio que guarda una persona. Devuelve los errores, en palabras suyas.
export function validateCustom(c: unknown): string[] {
  if (!c || typeof c !== 'object') return ['el catálogo debe ser un objeto'];
  const { events: ownEvents, params: ownParams, disabled }: Json = { ...c },
    events = fields(ownEvents),
    params = fields(ownParams),
    errs: string[] = [];
  for (const [k] of events) if (!NAME.test(k)) errs.push(`nombre de evento inválido: ${k} (snake_case, hasta 40)`);
  for (const [k] of params) if (!NAME.test(k)) errs.push(`nombre de parámetro inválido: ${k}`);
  for (const [k, x] of [...events, ...params])
    if (!Array.isArray(x) && (!isObj(x) || (x.params && !Array.isArray(x.params)))) return [...errs, `definición inválida: ${k}`];
  const known = new Set([...Object.keys(STD_PARAMS).filter(k => STD_PARAMS[k]?.scope !== 'user'), ...params.map(([k]) => k)]),
    uses = (x: unknown): unknown[] => (isObj(x) && Array.isArray(x.params) ? x.params : []);
  for (const [k, x] of events)
    for (const used of uses(x)) {
      const p = String(used);
      if (STD_PARAMS[p]?.scope === 'user') errs.push(`${p} describe al usuario: no puede ir en el evento ${k}`);
      else if (!known.has(p)) errs.push(`el evento ${k} usa el parámetro ${p}, que no está en el catálogo`);
    }
  for (const [k, x] of events)
    if (STD_EVENTS[k]?.group === 'ecommerce' && uses(x).length) errs.push(`${k} es de ecommerce GA4: su estructura no se cambia`);
  for (const [, x] of fields(disabled)) {
    const k = String(x);
    if (STD_EVENTS[k]?.group === 'ecommerce') errs.push(`${k} es de ecommerce GA4: no se puede desactivar`);
  }
  return errs;
}
