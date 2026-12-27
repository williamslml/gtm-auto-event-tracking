// Reproduce lo que haría argoz.js con lo que Argoz vio en el sitio (textos de la página, bloque del clic, filas, URL). Los valores son
// de ejemplo: en el sitio real se leen en el momento del evento. Lo que aquí no se puede estimar, como lo guardado en el navegador,
// queda como UNKNOWN y se muestra «se lee al disparar».
import { itemTexts, rowTexts, viewTexts, type Context, type Styled } from '../../../../shared/context.ts';
import { arr, isNumber, isObj, isText, obj, optNumber, optText, type Json } from '../../../../shared/guards.ts';
import { isSource, itemsOf, rowOf, type Params, type Source } from '../../../../shared/params.ts';
import type { Item, SiteData } from '../../api/site.ts';

export const UNKNOWN = Symbol('se lee al disparar');
export const known = (x: unknown): boolean => x != null && x !== UNKNOWN;

function numberIn(text: string): number | null {
  let x = text.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(x)) return null;
  const comma = x.lastIndexOf(','),
    dot = x.lastIndexOf('.');
  if (comma > -1 && dot > -1) x = comma > dot ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
  else if (dot > -1 && /\.\d{3}(?!\d)/.test(x) && !/\.\d{1,2}$/.test(x)) x = x.replace(/\./g, '');
  else if (comma > -1) x = /,\d{3}(?!\d)/.test(x) && !/,\d{1,2}$/.test(x) ? x.replace(/,/g, '') : x.replace(',', '.');
  const n = parseFloat(x);
  return isNaN(n) ? null : n;
}
// Un patrón que no es válido no se usa: lo propone la IA.
function regex(pattern: unknown, flags?: string): RegExp | null {
  try {
    return isText(pattern) ? new RegExp(pattern, flags) : null;
  } catch {
    return null;
  }
}
const captured = (m: RegExpExecArray | null | undefined): string | undefined => m?.[1] ?? m?.[0];
const wantsNumber = (s: Source): boolean => s.extract === 'number' || s.type === 'number';

// Incluye el texto del propio elemento clicado, como argoz.js.
function pickFrom(all: Styled[], s: Source): unknown {
  const list = all.filter(x => x.t),
    n = optNumber(s.n) || 0,
    choose = (): string | undefined => {
      switch (s.pick) {
        case 'match': {
          const re = regex(s.pattern, 'i'),
            texts = list.map(x => x.t);
          return re ? [...texts, texts.join(' ')].map(t => captured(re.exec(t))).find(t => t !== undefined) : undefined;
        }
        case 'number':
          return list.filter(x => numberIn(x.t) !== null)[n]?.t;
        case 'index':
          return list[n]?.t;
        default:
          return list.toSorted((a, b) => (b.fs || 0) - (a.fs || 0) || (b.fw || 0) - (a.fw || 0))[n]?.t;
      }
    },
    text = list.length ? choose() : undefined;
  if (text === undefined) return UNKNOWN;
  return wantsNumber(s) ? (numberIn(text) ?? UNKNOWN) : text.trim();
}
// Un ejemplo con la forma vista en la URL: «10 dígitos», «11 alfanuméricos».
function exampleOf(shape: unknown): unknown {
  const m = /(\d+)\s*(d[ií]gitos|alfanum)/i.exec(optText(shape) || '');
  return m ? (/^d/i.test(m[2] || '') ? '4821937605' : 'C6X75IYA9K2').repeat(3).slice(0, Number(m[1])) : UNKNOWN;
}

// Dónde ocurre: el elemento, y los demás del sitio para lo que dejó un paso anterior.
interface Scene {
  ctx: Context;
  texts: Styled[];
  section: string;
  self: Item | null;
}
const sceneOf = (i: Item): Scene => ({ ctx: i.ctx, texts: itemTexts(i.ctx), section: i.section, self: i });
const rowScene = (texts: Styled[]): Scene => ({ ctx: { tag: '', path: '' }, texts, section: '', self: null });

export function sectionOf(items: readonly Item[], path: string): string {
  return items.find(x => x.ctx.tag === 'route' && x.ctx.path === path && x.section)?.section || '';
}
function read(s: Source, scene: Scene, items: readonly Item[], depth: number): unknown {
  const { ctx } = scene,
    query = arr(ctx.query).filter(isObj),
    sampleAll = (params: Params, at: Scene): Json =>
      Object.fromEntries(Object.entries(params).map(([k, sub]) => [k, sample(sub, at, items, depth + 1)]));
  switch (s.source) {
    case 'const':
      return s.value;
    case 'item':
      return pickFrom(scene.texts, s);
    case 'page':
      return pickFrom(ctx.view ? viewTexts(ctx) : ctx.heading ? [{ t: ctx.heading, fs: 30 }] : [], s);
    case 'rows': {
      const re = s.match ? regex(s.match) : null;
      if (s.match && !re) return UNKNOWN;
      const rows = rowTexts(ctx).filter(r => !re || re.test(r.map(x => x.t).join(' ')));
      return rows.length ? rows.map(r => sampleAll(rowOf(s), rowScene(r))) : UNKNOWN;
    }
    case 'array':
      return itemsOf(s).map(params => sampleAll(params, scene));
    case 'path': {
      if (s.pattern) return captured(regex(s.pattern)?.exec(ctx.path)) ?? UNKNOWN;
      return (
        ctx.path
          .split('/')
          .filter(Boolean)
          .at(optNumber(s.index) || 0) ?? UNKNOWN
      );
    }
    case 'url_param':
      return exampleOf(query.find(q => q.name === s.name)?.shape);
    case 'url':
      return exampleOf(query[0]?.shape);
    case 'section':
      return sectionOf(items, ctx.path) || scene.section || (ctx.path === '/' ? 'home' : 'otra');
    case 'zone':
      return ctx.zone || 'contenido';
    case 'element':
      return s.attr ? (ctx[String(s.attr)] ?? UNKNOWN) : ctx.text || UNKNOWN;
    case 'dom':
      return s.attr === 'value' && wantsNumber(s) ? 1 : UNKNOWN;
    case 'memory': {
      // Lo que dejó un paso anterior del recorrido, por ejemplo add_to_cart.
      const key = s.param === 'cart_items' ? 'items' : String(s.param);
      for (const x of items) {
        const saved = x === scene.self ? undefined : x.params[key];
        if (saved && saved.source !== 'memory') return sample(saved, sceneOf(x), items, depth + 1);
      }
      return UNKNOWN;
    }
    default:
      return UNKNOWN;
  }
}
function sample(s: Source, scene: Scene, items: readonly Item[], depth = 0): unknown {
  if (depth > 4) return UNKNOWN;
  const value = read(s, scene, items, depth);
  if (known(value)) return value;
  for (const other of [s.or].flat().filter(isSource)) {
    const found = sample(other, scene, items, depth + 1);
    if (found !== UNKNOWN) return found;
  }
  return value;
}

function fill(template: unknown, values: Json): unknown {
  if (isText(template)) return template in values ? values[template] : template;
  return isObj(template) ? Object.fromEntries(Object.entries(template).map(([k, x]) => [k, fill(x, values)])) : template;
}
const TOTALS =
  /^(add_to_cart|remove_from_cart|view_item|add_to_wishlist|remove_from_wishlist|view_cart|begin_checkout|add_shipping_info|add_payment_info)$/;
const priceOf = (x: Json): number => (isNumber(x.price) ? x.price * (isNumber(x.quantity) ? x.quantity : 1) : 0);

export type SiteView = Pick<SiteData, 'items' | 'catalog' | 'config'>;
export const isEcommerce = (event: string, { catalog }: Pick<SiteData, 'catalog'>): boolean => !!catalog.events.get(event)?.req.length;
// El mensaje completo que recibiría el dataLayer.
export function simulate(i: Item, site: SiteView): Json {
  const ecommerce = isEcommerce(i.event, site),
    data: Json = Object.fromEntries(Object.entries(i.params).map(([k, s]) => [k, sample(s, sceneOf(i), site.items)]));
  if (Array.isArray(data.items)) {
    const items = data.items.filter(isObj).filter(x => known(x.item_id) || known(x.item_name)),
      total = items.reduce((sum, x) => sum + priceOf(x), 0);
    data.items = items;
    if (ecommerce && total && TOTALS.test(i.event)) data.value = total;
  }
  if (!ecommerce && site.config.source) data.source = site.config.source;
  const { template } = site.config;
  return obj(
    fill(template[ecommerce ? 'ecommerce' : i.kind] || template.custom || { 'event': '{{event}}', '{{params}}': '' }, {
      '{{event}}': i.out,
      '{{params}}': data,
      '{{ecommerce}}': data
    })
  );
}
// Solo los parámetros, estén donde estén en la plantilla.
export const paramsIn = (message: Json): Json => obj(message.ecommerce || message.event_data || message);
