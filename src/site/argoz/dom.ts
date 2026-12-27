// La página: buscar elementos y leer su texto.
import { readJson } from '../../shared/guards.ts';
import { isObject } from './datalayer.ts';

// Un campo de lo que sea: también de textos y funciones.
export const get = (obj: unknown, key: string): unknown => Reflect.get(new Object(obj), key);
export const squash = (text: unknown): string => String(text).replace(/\s+/g, ' ').trim();
export const anyCase = (pattern: unknown): RegExp => new RegExp(pattern === undefined ? '' : String(pattern), 'i');
// Sin nombrar ShadowRoot: hay navegadores que no lo tienen.
export const isShadow = (node: Node | null | false): node is ShadowRoot => !!node && node.nodeType === 11 && 'host' in node;

// Un elemento de cualquier sitio: HTML, SVG o a medida. Lo que solo tienen algunos es opcional y se comprueba al usarlo.
export interface El extends Element {
  innerText?: string;
  value?: string;
  alt?: string;
  type?: string;
  name?: string;
  src?: string;
  title?: string;
  tabIndex?: number;
  form?: Element | null;
  options?: HTMLOptionsCollection;
  selectedIndex?: number;
  elements?: HTMLFormControlsCollection;
  offsetParent?: Element | null;
  host?: string;
  protocol?: string;
  pathname?: string;
  contentWindow?: Window | null;
}
// Texto visible; si es un icono (menos de 3 letras) vale más su aria-label/title, y en imágenes su alt.
export function visibleText(el: El): string {
  let text = squash(el.innerText || el.value || '');
  const label = el.getAttribute('aria-label') || el.getAttribute('title');
  if ((!text || text.replace(/[^\wÀ-ÿ]/g, '').length < 3) && label) {
    text = label;
  }
  if (!text && el.tagName === 'IMG') {
    text = el.alt || '';
  }
  const img: El | null = text ? null : el.querySelector('img[alt]');
  if (img) {
    text = img.alt || '';
  }
  return squash(text).slice(0, 60);
}
export const isEl = (x: unknown): x is El => isObject(x) && x.nodeType === 1;
export function queryOne(selector: string): El | null {
  try {
    return document.querySelector(selector);
  } catch (e) {
    return null;
  }
}
// Padre, cruzando Shadow DOM.
export function parentOf(target: El): El | null {
  const root = !target.parentElement && target.getRootNode && target.getRootNode();
  return target.parentElement || (isShadow(root) ? root.host : null);
}
// ---- bloque repetido (agnóstico al stack: no usa clases, atributos ni etiquetas semánticas) ----
// Sube desde el elemento hasta el contenedor que tiene "gemelos" (hermanos con la misma etiqueta y forma parecida)
// y al menos 2 textos: la tarjeta de un plan, un producto, una fila... sea Elementor, React o HTML a mano.
function childTags(el: Element): string[] {
  return Array.from(el.children).map(child => child.tagName);
}
export function isTwin(a: Element, b: Element): boolean {
  if (a.tagName !== b.tagName) {
    return false;
  }
  const tagsA = childTags(a),
    tagsB = childTags(b);
  if (!tagsA.length && !tagsB.length) {
    return true;
  }
  const unmatched = tagsB.slice();
  let matches = 0;
  tagsA.forEach(tag => {
    const index = unmatched.indexOf(tag);
    if (index >= 0) {
      matches++;
      unmatched.splice(index, 1);
    }
  });
  return matches / Math.max(tagsA.length, tagsB.length, 1) >= 0.5;
}
// Posición entre los hermanos con la misma etiqueta.
export function nthOf(el: Element): number {
  let nth = 1;
  for (let other = el.previousElementSibling; other; other = other.previousElementSibling) {
    if (other.tagName === el.tagName) {
      nth++;
    }
  }
  return nth;
}
// Nombres de los atributos data-*, nunca valores.
export const dataNames = (el: Element): string[] =>
  Array.from(el.attributes)
    .map(attr => attr.name)
    .filter(name => /^data-/.test(name))
    .slice(0, 8);
// ---- ojos: estructura y aspecto ----
export function selectorOf(el: Element | null): string {
  const parts: string[] = [];
  for (let i = 0; el && i < 4 && el !== document.body; i++, el = el.parentElement) {
    const id = el.getAttribute('id');
    if (id) {
      parts.unshift('#' + CSS.escape(id));
      break;
    }
    parts.unshift(el.tagName.toLowerCase() + ':nth-of-type(' + nthOf(el) + ')');
  }
  return parts.join('>');
}
export const metaContent = (selector: string): string | null => {
  const meta = queryOne(selector);
  return meta && meta.getAttribute('content');
};
export const metaType = (): string => metaContent('meta[property="og:type"]') || '';
// Los bloques JSON-LD de la página; uno dañado se salta.
export const jsonLd = (): unknown[] => queryAll('script[type="application/ld+json"]').map(script => readJson(script.textContent));
// Se escucha antes que el sitio y sin poder frenar nada.
export const CAPTURE = { capture: true, passive: true };
export const queryAll = (selector: string, from: ParentNode = document): El[] => Array.from(from.querySelectorAll(selector));
// Selector corto y estable (etiqueta + id o hasta 2 clases sin pinta de hash) para buscar cerca del elemento clicado.
export function shortSelector(node: Element): string {
  const tag = node.tagName.toLowerCase(),
    id = node.getAttribute('id');
  if (id) {
    return tag + '#' + CSS.escape(id);
  }
  const classes = Array.from(node.classList)
    .filter(className => !/\d{3}|^css-|^sc-|^jsx-|__[a-z0-9]{4,}$/i.test(className))
    .slice(0, 2);
  return tag + (classes.length ? '.' + classes.map(className => CSS.escape(className)).join('.') : '');
}
// Clics: controles conocidos y, si no hay ninguno, cualquier cosa que se comporte como clicable (cursor de mano, onclick,
// tabindex): imágenes de galería, tarjetas, pestañas hechas con div… Funciona con cualquier stack.
const clickTargets =
  'a,button,summary,[role=button],[role=tab],[role=link],[role=menuitem],[role=option],[role=switch],input[type=submit],input[type=button]';
export function clickable(target: El): El | null {
  const el = target.closest(clickTargets);
  if (el) {
    return el;
  }
  for (let ancestor: El | null = target, j = 0; ancestor && j < 8; ancestor = parentOf(ancestor), j++) {
    if (ancestor.matches(clickTargets)) {
      return ancestor;
    }
  }
  for (let cur: El | null = target, i = 0; cur && cur !== document.body && i < 4; cur = parentOf(cur), i++) {
    try {
      if (
        cur.hasAttribute('onclick') ||
        (Number(cur.tabIndex) >= 0 && cur.tagName !== 'INPUT') ||
        /^(pointer|zoom-in|zoom-out)$/.test(getComputedStyle(cur).cursor)
      ) {
        return cur;
      }
    } catch (e) {}
  }
  return null;
}
// El texto de la opción elegida en un desplegable.
export function selectedText(select: El): string | undefined {
  const option = select.options && select.options[Number(select.selectedIndex)];
  return option && option.text;
}
// Filtros y opciones: desplegables, casillas y opciones (nunca campos de texto). Solo la etiqueta del campo y la opción elegida.
export function fieldLabel(el: El): string {
  const label = (el.id && queryOne('label[for="' + CSS.escape(el.id) + '"]')) || el.closest('label');
  return visibleText(label || el.closest('fieldset') || el) || el.getAttribute('aria-label') || el.name || '';
}
