import { type Context, describe } from './context.ts';
import { type El, clickable, isTwin, nthOf, parentOf, queryAll, selectorOf, visibleText } from './dom.ts';
import { hash } from './hash.ts';
import { scrub } from './privacy.ts';
import { itemOf } from './structure.ts';

interface Group {
  key: string;
  count: number;
  options?: string[];
}
// Huella: los dígitos del texto no cuentan ("Carrito (2)" = "Carrito (3)", "Añadir – $24.990" = "Añadir – $19.990").
// Botones de valor repetidos sin enlace (días, horas, tallas, pestañas, compartir): todo el grupo es UNA huella y
// el botón concreto se lee con {source:'element'}. Los enlaces no se agrupan (su destino ya los distingue).
function twinGroup(el: El, ctx: Context): Group | null {
  try {
    if (ctx.href || ctx.tag === 'form' || !el.parentElement) {
      return null;
    }
    const parent = el.parentElement,
      siblings = Array.from(parent.children).filter(sibling => sibling !== el && isTwin(sibling, el));
    if (siblings.length < 2) {
      return null;
    }
    return {
      key: 'grp|' + ctx.tag + '|' + ctx.role + '|' + ctx.type + '|' + selectorOf(parent),
      count: siblings.length + 1,
      options: siblings.slice(0, 6).map(sibling => scrub(visibleText(sibling)))
    };
  } catch (e) {
    return null;
  }
}
// Huella de un clic. 1) botones gemelos en el mismo contenedor → una huella para el grupo; 2) elemento dentro de un bloque que se
// repite (tarjetas de un listado) → huella por estructura (posición dentro de la tarjeta + lista), sin texto ni enlace, para que
// todo el listado sea un solo evento; 3) si no, rasgos del elemento (texto con números normalizados, destino, campos).
function componentKey(el: El, ctx: Context): Group | null {
  if (ctx.tag === 'form') {
    return null;
  }
  const item = itemOf(el);
  if (!item || item.twins < 1 || !item.el.parentElement) {
    return null;
  }
  const path: string[] = [];
  for (let target: El | null = el, i = 0; target && target !== item.el && i < 8; target = parentOf(target), i++) {
    path.unshift(target.tagName.toLowerCase() + nthOf(target));
  }
  // (el bucle anterior) posición entre hermanos del mismo tipo: distingue el enlace del producto del botón de carrito
  return {
    key:
      'cmp|' + ctx.tag + '|' + (ctx.role || '') + '|' + (ctx.type || '') + '|' + path.join('>') + '|' + selectorOf(item.el.parentElement),
    count: item.twins + 1
  };
}
export function fingerprintFor(el: El, ctx: Context): { g: Group | null; cmp: Group | null; fp: string } {
  const grp = twinGroup(el, ctx),
    component = grp ? null : componentKey(el, ctx);
  return {
    g: grp,
    cmp: component,
    fp: grp
      ? hash(grp.key)
      : component
        ? hash(component.key)
        : hash([ctx.tag, ctx.role, ctx.type, (ctx.text || '').replace(/\d+/g, '#'), ctx.href, ctx.fields].join('|'))
  };
}
function fpOf(el: El): string {
  return fingerprintFor(el, describe(el)).fp;
}
// Los elementos clicables y los formularios de la página, con su huella.
export function eachFingerprint(limit: number, visitor: (fp: string, el: El) => void): void {
  const done: El[] = [],
    look = (el: El | null): void => {
      if (!el || done.indexOf(el) > -1) {
        return;
      }
      done.push(el);
      try {
        visitor(fpOf(el), el);
      } catch (e) {}
    };
  queryAll('body *')
    .slice(0, limit)
    .forEach(node => look(clickable(node)));
  Array.from(document.forms).forEach(look);
}
