// Qué se cuenta de un elemento y de su página: la descripción que recibe la IA.
import { type Json, isText, readJson } from '../../shared/guards.ts';
import { isObject } from './datalayer.ts';
import { type El, dataNames, jsonLd, metaContent, queryAll, visibleText } from './dom.ts';
import { sensitiveName, trackingKeys } from './names.ts';
import { mask, scrub } from './privacy.ts';
import { routeOf } from './routes.ts';
import { headingOf, itemContext, neighbors, pageView, rowsContext, visualOf } from './structure.ts';

export interface Context extends Json {
  tag: string;
  role: string;
  type: string;
  text: string;
  path: string;
  title: string;
  heading: string;
  href?: string;
  formId?: string;
  fields?: string;
}
// Parámetros de la URL (query y #hash): nombre + FORMA del valor ("4 dígitos", "12 alfanum."), nunca el valor.
// Así la IA sabe que ?order=… o #pedido-… traen un id y puede leerlo en el momento del evento.
function valueShape(value: string): string {
  if (!value) {
    return 'vacío';
  }
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value)) {
    return 'uuid';
  }
  if (/^\d+$/.test(value)) {
    return value.length + ' dígitos';
  }
  if (/^[\w-]+$/.test(value)) {
    return value.length + ' alfanum.';
  }
  return 'texto';
}
export function queryNames(): { name: string; shape: string }[] {
  try {
    const out: { name: string; shape: string }[] = [],
      known: Record<string, number> = {};
    function add(name: string, value: string): void {
      if (trackingKeys.test(name) || known[name]) {
        return;
      }
      known[name] = 1;
      out.push({ name, shape: sensitiveName.test(name) ? '(sensible)' : valueShape(value) });
    }
    new URLSearchParams(location.search).forEach((value, name) => {
      add(name, value);
    });
    const fragment = location.hash.replace(/^#/, '');
    if (fragment) {
      if (fragment.indexOf('=') > 0) {
        new URLSearchParams(fragment).forEach((value, name) => {
          add('#' + name, value);
        });
      } else {
        add('#', fragment);
      }
    }
    return out.slice(0, 12);
  } catch (e) {
    return [];
  }
}
export function describe(target: El): Context {
  const tag = target.tagName.toLowerCase(),
    ctx: Context = {
      tag,
      role: target.getAttribute('role') || '',
      type: target.type || '',
      text: scrub(visibleText(target)),
      path: routeOf(location.pathname),
      title: pageTitle(),
      heading: headingOf(target),
      vis: visualOf(target),
      neighbors: neighbors(target),
      data: dataNames(target),
      item: itemContext(target)
    }; // también formularios: en muchas tiendas cada tarjeta tiene su propio formulario de "agregar"
  if (tag === 'a') {
    ctx.href = /^https?:$/.test(target.protocol || '')
      ? target.host === location.host
        ? routeOf(target.pathname || '')
        : target.host
      : target.protocol;
  }
  if (tag === 'form') {
    // atributos, no propiedades: en Shopify un <input name=id> "tapa" form.id
    ctx.formId = target.getAttribute('id') || target.getAttribute('name') || '';
    ctx.text = '';
    ctx.fields = Array.from(target.elements || [])
      .map((field: El) => (field.name && field.type !== 'hidden' ? field.name + ':' + (field.type || field.tagName.toLowerCase()) : ''))
      .filter(Boolean)
      .join(',');
  }
  return ctx;
}
export const pageTitle = (): string => scrub(document.title).slice(0, 60);
// Contexto caro: qué más se ve en la página. Se añade solo cuando hace falta.
export function addPageDetails(ctx: Context): void {
  ctx.rows = rowsContext();
  ctx.view = pageView();
  ctx.currency = declaredCurrency();
  ctx.stores = storageShape();
}
// Lo que se cuenta de una vista de página o de uno de sus pasos.
export function pageContext(heading: string, og: string, from: unknown, step?: string): Context {
  const ctx: Context = {
    tag: 'route',
    role: '',
    type: '',
    text: '',
    path: routeOf(location.pathname),
    step,
    title: pageTitle(),
    heading,
    types: jsonLdTypes(),
    og,
    from,
    query: queryNames(),
    view: null // aquí para conservar el orden
  };
  addPageDetails(ctx);
  return ctx;
}
// Moneda declarada por la página (JSON-LD priceCurrency o meta de producto). Es un código, no un dato personal.
export function declaredCurrency(): string | null {
  let currency: string | null = null;
  function search(node: unknown): void {
    if (currency || !isObject(node)) {
      return;
    }
    if (Array.isArray(node)) {
      return node.forEach(search);
    }
    if (isText(node.priceCurrency)) {
      currency = node.priceCurrency;
    }
    for (const key in node) {
      if (typeof node[key] === 'object') {
        search(node[key]);
      }
    }
  }
  jsonLd().forEach(search);
  if (!currency) {
    currency = metaContent('meta[property="product:price:currency"],meta[property="og:price:currency"]');
  }
  return currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : null;
}
function typeShape(value: unknown, depth: number): unknown {
  // solo tipos: ningún valor sale de aquí
  if (Array.isArray(value)) {
    return depth > 2 ? 'array' : [value.length ? typeShape(value[0], depth + 1) : 'empty'];
  }
  if (isObject(value)) {
    if (depth > 2) {
      return 'object';
    }
    const out: Json = {};
    let count = 0;
    for (const key in value) {
      if (count++ > 12) {
        break;
      }
      out[mask(key)] = sensitiveName.test(key) ? '(sensible)' : typeShape(value[key], depth + 1);
    }
    return out;
  }
  return typeof value;
}
function storageShape(): Json {
  const local: Json = {},
    session: Json = {},
    cookies: string[] = [];
  try {
    const read = (store: Storage, out: Json): void => {
      for (let i = 0; i < store.length && i < 30; i++) {
        const key = store.key(i);
        if (key === null || /^(az_|argoz)/.test(key) || sensitiveName.test(key) || mask(key) !== key) {
          continue;
        }
        const raw = store.getItem(key),
          json = readJson(raw);
        out[key] = isObject(json) ? typeShape(json, 0) : isNaN(Number(raw)) ? 'string' : 'number';
      }
    };
    read(localStorage, local);
    read(sessionStorage, session);
  } catch (e) {}
  try {
    document.cookie.split('; ').forEach(cookie => {
      const name = cookie.split('=')[0];
      if (name && !sensitiveName.test(name) && mask(name) === name && !/^(_ga|_gid|_fbp|_gcl|__cf|cf_)/.test(name) && cookies.length < 20) {
        cookies.push(name);
      }
    });
  } catch (e) {}
  return { local, session, cookies };
}
export function jsonLdTypes(): string[] {
  const types: string[] = [];
  function add(entry: unknown): void {
    if (!isObject(entry)) {
      return;
    }
    if (Array.isArray(entry)) {
      return entry.forEach(add);
    }
    if (entry['@graph']) {
      add(entry['@graph']);
    }
    const type = entry['@type'] || [];
    (Array.isArray(type) ? type : [type]).map(String).forEach(name => {
      if (types.indexOf(name) < 0) {
        types.push(name);
      }
    });
  }
  jsonLd().forEach(add);
  return types.slice(0, 10);
}
export function inventory(): Json {
  const metaNames: (string | null)[] = [];
  queryAll('meta[property],meta[name]').forEach(meta => {
    metaNames.push(meta.getAttribute('property') || meta.getAttribute('name'));
  });
  return { jsonld: jsonLdTypes(), meta: metaNames.slice(0, 30) };
}
