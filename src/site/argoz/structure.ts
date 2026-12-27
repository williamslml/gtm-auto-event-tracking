// Estructura y aspecto de la página: bloques que se repiten y textos que se ven.
import { type Json } from '../../shared/guards.ts';
import { type El, anyCase, isEl, isShadow, isTwin, parentOf, queryAll, selectorOf, shortSelector, squash } from './dom.ts';
import { inPanel, panelNode } from './install.ts';
import { scrub } from './privacy.ts';

export interface VisibleText {
  t: string;
  fs: number; // tamaño de letra
  fw: number; // grosor
  self: boolean; // dentro del elemento clicado
  del: boolean; // tachado
}
export function itemOf(el: El): { el: El; twins: number } | null {
  let node: El | null = el;
  for (let i = 0; node && node !== document.body && i < 12; node = parentOf(node), i++) {
    const parent = isShadow(node.parentNode) ? node.parentNode : parentOf(node);
    if (!parent) {
      break;
    }
    let twins = 0;
    for (const sibling of Array.from(parent.children)) {
      if (sibling !== node && isTwin(node, sibling)) {
        twins++;
      }
    }
    if (twins && visibleTexts(node, el).length >= 2) {
      return { el: node, twins };
    }
  }
  // Sin bloques gemelos (p. ej. la ficha de un producto): el contenedor más cercano con al menos 3 textos y alguno con números.
  node = el;
  for (let i = 0; node && node.parentElement && node !== document.body && i < 8; node = node.parentElement, i++) {
    const found = visibleTexts(node, el, 30);
    if (found.length >= 3 && found.some(text => /\d/.test(text.t) && !text.self)) {
      return { el: node, twins: 0 };
    }
  }
  return null;
}
// Textos visibles del bloque, en orden, con su aspecto. Solo el texto propio de cada nodo (granular: "$39.990" y "/ mes" por separado).
export function visibleTexts(box: Element, clicked?: Element | null, max = 20): VisibleText[] {
  const out: VisibleText[] = [];
  (function walk(node: Element): void {
    for (let child: Node | null = node.firstChild; child && out.length < max; child = child.nextSibling) {
      if (child.nodeType === 3) {
        const text = squash(child.nodeValue);
        if (text && node.getClientRects().length) {
          const style = getComputedStyle(node);
          out.push({
            t: text.slice(0, 80),
            fs: Math.round(parseFloat(style.fontSize)),
            fw: parseInt(style.fontWeight) || 400,
            self: !!(clicked && clicked.contains(node)),
            del: !!node.closest('del,s,strike') || /line-through/.test(style.textDecorationLine || style.textDecoration || '')
          });
        }
      } else if (isEl(child) && child !== panelNode && !/^(SCRIPT|STYLE|SVG|NOSCRIPT|TEMPLATE)$/.test(child.tagName)) {
        walk(child);
      }
    }
  })(box);
  return out;
}
// "Ojos" de página: los textos más destacados que se ven (en orden de lectura) y los NOMBRES de los parámetros de la URL (nunca valores).
// Incluye los 8 textos más destacados y hasta 8 con números (totales, nº de pedido, fechas), en orden de lectura.
export function pageView(): { t: string; fs: number }[] {
  try {
    const all = visibleTexts(document.body, null, 200),
      top = all
        .slice()
        .sort((a, b) => b.fs - a.fs || b.fw - a.fw)
        .slice(0, 8),
      nums = all.filter(text => /\d/.test(text.t) && top.indexOf(text) < 0).slice(0, 8);
    return all.filter(text => top.indexOf(text) >= 0 || nums.indexOf(text) >= 0).map(text => ({ t: scrub(text.t), fs: text.fs }));
  } catch (e) {
    return [];
  }
}
// Filas repetidas de la página (líneas de carrito o de pedido) sin selectores: el grupo más grande de hermanos gemelos
// donde cada uno tiene al menos 2 textos y alguno con números.
// Todos los grupos candidatos: hermanos gemelos con ≥2 textos (alguno con números) y PARECIDOS entre sí
// (cantidad de textos similar): así un contenedor y la caja del total no pasan por "filas".
function rowGroups(): { rows: El[]; n: number }[] {
  const out: { rows: El[]; n: number }[] = [];
  queryAll('*', document.body).forEach(parent => {
    const children = Array.from(parent.children);
    if (children.length < 2 || children.length > 60 || inPanel(parent)) {
      return;
    }
    const used: number[] = [];
    // Con índice: Prototype.js cambia lo que devuelve entries().
    for (let i = 0; i < children.length; i++) {
      const first = children[i];
      if (!first || used[i]) {
        continue;
      }
      const rows = [first];
      for (let j = i + 1; j < children.length; j++) {
        const other = children[j];
        if (other && !used[j] && isTwin(first, other)) {
          rows.push(other);
          used[j] = 1;
        }
      }
      if (rows.length < 2) {
        continue;
      }
      const texts = rows.map(row => visibleTexts(row, null, 20));
      if (!texts.every(texts => texts.length >= 2 && texts.some(text => /\d/.test(text.t)))) {
        continue;
      }
      const lengths = texts.map(rowText => rowText.length);
      if (Math.min(...lengths) / Math.max(...lengths) < 0.6) {
        continue;
      }
      out.push({ rows, n: Math.max(...lengths) });
    }
  });
  return out.sort((a, b) => b.rows.length - a.rows.length || b.n - a.n);
}
// Con patrón (match): el grupo cuyas filas TODAS lo cumplen (la IA lo elige viendo los candidatos). Sin patrón: el más grande.
export function findRows(pattern?: string): El[] {
  const groups = rowGroups();
  let regex: RegExp | null = null;
  try {
    regex = pattern ? anyCase(pattern) : null;
  } catch (e) {}
  for (const group of groups) {
    if (
      !regex ||
      group.rows.every(
        row =>
          regex &&
          regex.test(
            visibleTexts(row, null, 20)
              .map(text => text.t)
              .join(' ')
          )
      )
    ) {
      return group.rows;
    }
  }
  return [];
}
export function rowsContext(): Json | null {
  try {
    const groups = rowGroups().slice(0, 3),
      [first] = groups;
    if (!first) {
      return null;
    }
    return {
      count: first.rows.length,
      sample: first.rows.slice(0, 2).map(row => visibleTexts(row, null, 12).map(text => ({ t: scrub(text.t), fs: text.fs, fw: text.fw }))),
      groups: groups.map(({ rows: [row], rows }) => ({
        count: rows.length,
        sample: row && visibleTexts(row, null, 10).map(text => scrub(text.t))
      }))
    };
  } catch (e) {
    return null;
  }
}
export function itemContext(el: El): Json | null {
  try {
    const item = itemOf(el);
    if (!item) {
      return null;
    }
    return {
      twins: item.twins,
      texts: visibleTexts(item.el, el).map(text => ({
        t: scrub(text.t),
        fs: text.fs,
        fw: text.fw,
        num: /\d/.test(text.t),
        self: text.self
      }))
    };
  } catch (err) {
    return null;
  }
}
export function neighbors(el: Element): Json[] {
  const out: Json[] = [];
  let container = el;
  for (let i = 0; i < 3 && container.parentElement; i++) {
    container = container.parentElement;
  }
  queryAll('*', container).forEach((node: El) => {
    if (out.length < 12 && node !== el && !node.children.length && node.offsetParent) {
      const text = node.textContent.trim();
      if (text && text.length < 40) {
        out.push({ sel: selectorOf(node), near: shortSelector(node), text: scrub(text) });
      }
    }
  });
  return out;
}
export const headingText = (el: Element | null): string => (el ? scrub(el.textContent.trim()).slice(0, 60) : '');
export function headingOf(el: Element): string {
  const block = el.closest('section,article,main,form,div'),
    title = block ? block.querySelector('h1,h2,h3') : null;
  return headingText(title);
}
export function visualOf(el: Element): Json {
  const rect = el.getBoundingClientRect(),
    style = getComputedStyle(el);
  return {
    w: Math.round(rect.width),
    h: Math.round(rect.height),
    y: Math.round(rect.top + scrollY),
    bg: style.backgroundColor,
    fs: style.fontSize
  };
}
