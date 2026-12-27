// De dónde lee cada parámetro una receta.
import { type Json, arr, isNumber, isObj, isText, readJson } from '../../shared/guards.ts';
import { type El, anyCase, fieldLabel, get, jsonLd, metaContent, queryOne, selectedText, visibleText } from './dom.ts';
import { recentMessages } from './frames.ts';
import { hash } from './hash.ts';
import { latestParam, loadMemory } from './memory.ts';
import { sensitiveName } from './names.ts';
import { parseNumber, tidy } from './numbers.ts';
import { cleanDeep, cleanValue } from './privacy.ts';
import { isAllowedOrigin, recipeSet } from './recipes.ts';
import { routeOf } from './routes.ts';
import { type VisibleText, findRows, headingOf, itemOf, visibleTexts } from './structure.ts';

interface Reading {
  el: El | null; // el elemento clicado durante el disparo
  row: El | null; // la fila en curso (rows)
  text: string | null; // valor de una señal sin elemento (p. ej. "75%" de un scroll)
  from: number; // en scroll infinito, primera fila de la tanda nueva
}
export const reading: Reading = { el: null, row: null, text: null, from: 0 };
function walkPath(obj: unknown, path: string): unknown {
  for (const key of path.split('.')) {
    if (obj == null) {
      break;
    }
    if (Array.isArray(obj) && (obj = obj[0]) == null) {
      throw new Error(); // una lista vacía: vale la fuente de respaldo
    }
    obj = get(obj, key);
  }
  return obj;
}
// near: true busca el selector subiendo desde reading.el (su tarjeta, fila o bloque) en vez de en toda la página, así cada botón de una
// lista lee sus propios datos.
function queryNear(selector: string): El | null {
  if (!reading.el) {
    return queryOne(selector);
  }
  for (let node: El | null = reading.el; node; node = node.parentElement) {
    try {
      const found = node.matches(selector) ? node : node.querySelector(selector);
      if (found) {
        return found;
      }
    } catch (e) {
      return null;
    }
  }
  return null;
}
// Atributo de un elemento. En campos, "value" es el valor ACTUAL (lo que eligió el visitante: cantidad, talla, opción),
// no el inicial del HTML; y solo de campos sin texto libre (nunca un correo o un nombre escrito).
function attrOf(node: El, attr: string): unknown {
  if (attr === 'value' && /^(INPUT|SELECT|TEXTAREA)$/.test(node.tagName)) {
    if (node.tagName === 'SELECT' || /^(number|range|hidden|radio|checkbox)$/.test(node.type || '')) {
      return node.value;
    }
    return null;
  }
  return node.getAttribute(attr) || get(node, attr);
}
// sub_section: zona del clic por estructura (agnóstico): landmarks y roles, o pistas en id/clases (nav, menu, header, footer…);
// si no hay ninguna, el título del bloque. Valores fijos para que no haya variaciones.
const pageZones: [zone: string, selector: string, hints: RegExp | null][] = [
  ['modal', 'dialog,[role=dialog],[aria-modal=true]', /(modal|dialog|popup|drawer|lightbox|notification)/],
  ['menu', 'nav,[role=navigation],[role=menu],[role=menubar]', /(^|[-_ ])(nav|navbar|menu)([-_ ]|$)/],
  ['cabecera', 'header,[role=banner]', /(^|[-_ ])(header|topbar|masthead)([-_ ]|$)/],
  ['pie', 'footer,[role=contentinfo]', /(^|[-_ ])(footer|site-footer)([-_ ]|$)/],
  ['lateral', 'aside,[role=complementary]', /(^|[-_ ])(sidebar|aside)([-_ ]|$)/],
  ['formulario', 'form', null]
];
function zoneOf(el: El | null): string {
  if (!el) {
    return 'contenido';
  }
  try {
    for (const [zone, selector] of pageZones) {
      if (el.closest(selector)) {
        return zone;
      }
    }
    for (let node: El | null = el, j = 0; node && node !== document.body && j < 10; node = node.parentElement, j++) {
      const hints = ((node.id || '') + ' ' + (isText(node.className) ? node.className : '')).toLowerCase();
      for (const [zone, , pattern] of pageZones) {
        if (pattern && pattern.test(hints)) {
          return zone;
        }
      }
    }
    const title = headingOf(el);
    return title ? title.toLowerCase().slice(0, 40) : 'contenido';
  } catch (err) {
    return 'contenido';
  }
}
function pickText(spec: Json, box?: El): string | undefined {
  if (!box) {
    if (reading.row) {
      box = reading.row;
    } else {
      const item = reading.el && itemOf(reading.el);
      if (!item) {
        return;
      }
      box = item.el;
    }
  }
  const candidates = visibleTexts(box, reading.el, box === document.body ? 200 : 30).filter(
      text => (spec.self || !text.self) && !(text.del && (spec.pick === 'number' || spec.pick === 'match'))
    ), // precio tachado (anterior) no cuenta
    nth = Number(spec.n) || 0;
  let chosen: VisibleText | undefined;
  if (spec.pick === 'prominent') {
    chosen = candidates.slice().sort((a, b) => b.fs - a.fs || b.fw - a.fw)[nth];
  } // n=1: el segundo más destacado
  else if (spec.pick === 'number') {
    chosen = candidates.filter(text => /\d/.test(text.t))[nth];
  } else if (spec.pick === 'match') {
    let regex: RegExp;
    try {
      regex = anyCase(spec.pattern);
    } catch (err) {
      return;
    }
    for (const { t } of candidates) {
      const match = t.match(regex);
      if (match) {
        return match[1] != null ? match[1] : t;
      }
    }
    // Etiqueta y valor suelen ir en nodos distintos ("Total: " + "$87.960", "$" + "24.990"): se prueba también sobre el texto seguido.
    const joined = candidates
      .map(text => text.t)
      .join(' ')
      .match(regex);
    return joined ? (joined[1] != null ? joined[1] : joined[0]) : undefined;
  } else if (spec.pick === 'index') {
    chosen = candidates[nth];
  }
  return chosen && chosen.t;
}
// Los parámetros de una fila o de un elemento escrito a mano.
function readItem(params: unknown): Json {
  const item: Json = {};
  if (isObj(params)) {
    for (const param in params) {
      const value = tidy(param, resolve(params[param], param));
      if (value != null) {
        item[param] = value;
      }
    }
  }
  return item;
}
const firstGroup = (match: RegExpMatchArray | null): string | undefined => (match ? (match[1] != null ? match[1] : match[0]) : undefined);
function readSource(src: Json): unknown {
  const { el } = reading,
    path = String(src.path || ''),
    name = String(src.name);
  try {
    switch (src.source) {
      case 'item':
        return pickText(src);
      case 'section': {
        const route = routeOf(location.pathname),
          sections = isObj(recipeSet.config.sections) ? recipeSet.config.sections : {};
        return sections[hash('route|' + route)] || (route === '/' ? 'home' : 'otra'); // tipo de página (catálogo)
      }
      case 'zone':
        return zoneOf(el);
      case 'page':
        return pickText(src, document.body);
      case 'memory': {
        const MEM = loadMemory();
        if (src.param === 'cart_items') {
          return MEM.cart.length ? MEM.cart : undefined;
        }
        return latestParam(MEM, String(src.param), event => !src.event || event === src.event); // valor más reciente de un paso anterior (cualquier evento)
      }
      case 'rows':
        reading.el = null; // en un listado, reading.el es el contenedor: sus filas no son "el elemento clicado"
        try {
          return findRows(src.match ? String(src.match) : '')
            .slice(reading.from)
            .map(row => {
              reading.row = row;
              try {
                return readItem(src.of);
              } finally {
                reading.row = null;
              }
            })
            .filter(item => Object.keys(item).length);
        } finally {
          reading.el = el;
        }
      case 'element':
        if (!el) {
          return reading.text || undefined;
        }
        if (src.attr) {
          return attrOf(el, String(src.attr));
        }
        if (el.tagName === 'SELECT') {
          return selectedText(el);
        }
        if (el.tagName === 'INPUT' && /^(radio|checkbox)$/.test(el.type || '')) {
          return fieldLabel(el);
        }
        if (el.tagName === 'INPUT' && el.type === 'range') {
          return el.value;
        }
        return visibleText(el); // en filtros: la opción elegida, nunca texto escrito
      case 'const':
        return src.value;
      case 'dom': {
        const query = src.near ? queryNear : queryOne;
        let node = query(String(src.selector));
        for (const fallback of arr(src.fallbacks)) {
          node = node || query(String(fallback));
        }
        return node && (src.attr ? attrOf(node, String(src.attr)) : node.textContent.trim());
      }
      case 'meta':
        return metaContent('meta[property="' + name + '"],meta[name="' + name + '"]');
      case 'global':
        return walkPath(window, path);
      case 'url_param': {
        const urlParam = new URLSearchParams(location.search).get(name);
        return urlParam == null && location.hash.indexOf('=') > 0
          ? new URLSearchParams(location.hash.slice(1)).get(name.replace(/^#/, ''))
          : urlParam;
      }
      case 'path': {
        if (src.pattern) {
          return firstGroup(location.pathname.match(anyCase(src.pattern)));
        }
        const segments = location.pathname.split('/').filter(Boolean),
          index = Number(src.index) || 0;
        return segments[index < 0 ? segments.length + index : index]; // segmento de la ruta: /checkout/order-received/5025/
      }
      case 'url':
        return firstGroup((location.pathname + location.search + location.hash).match(anyCase(src.pattern)));
      case 'storage': {
        const stored = (src.store === 'session' ? sessionStorage : localStorage).getItem(String(src.key));
        return path ? walkPath(readJson(stored), path) : stored;
      }
      case 'cookie': {
        const cookie = document.cookie.split('; ').filter(pair => pair.indexOf(name + '=') === 0)[0];
        return cookie && decodeURIComponent(cookie.slice(name.length + 1));
      }
      case 'message':
        if (!path || sensitiveName.test(path)) {
          return;
        }
        for (const message of recentMessages.slice().reverse()) {
          if (isAllowedOrigin(message.o) && (!src.origin || src.origin === message.o)) {
            const messageValue = walkPath(message.d, path);
            if (messageValue != null) {
              return messageValue;
            }
          }
        }
        return;
      case 'jsonld':
        for (const block of jsonLd()) {
          if (block === null) {
            return; // un bloque dañado: vale la fuente de respaldo
          }
          const found = walkPath(block, path);
          if (found != null) {
            return found;
          }
        }
        return;
      case 'array':
        return Array.isArray(src.of) ? src.of.map(readItem) : undefined;
    }
  } catch (e) {}
}
// Cadena de respaldos: si la fuente principal no da valor, se prueban las de "or" en orden (página → URL → ruta → almacenamiento…).
export function resolve(source: unknown, param: string): unknown {
  if (!isObj(source)) {
    return null;
  }
  let value = resolveOne(source, param);
  for (const other of arr(source.or)) {
    if (value == null) {
      value = resolve(other, param);
    }
  }
  return value;
}
function resolveOne(source: Json, name: string): unknown {
  const value = readSource(source);
  if (value == null || value === '') {
    return null;
  }
  if (source.source === 'array' || source.source === 'rows' || (source.source === 'memory' && isNumber(value))) {
    return value;
  }
  if (typeof value === 'object') {
    return cleanDeep(value, name, 0);
  }
  if (source.extract === 'number' || source.type === 'number') {
    const number = parseNumber(value);
    return isFinite(number) ? number : null;
  }
  return cleanValue(name, value);
}
