// Confirmación de conversiones.
import { type Json } from '../../shared/guards.ts';
import { anyCase, isEl, squash } from './dom.ts';
import { inPanel, log, notSent, panel } from './install.ts';
import { emit } from './push.ts';
import { type Confirmation } from './recipes.ts';
import { normalizePath } from './routes.ts';

// ---- confirmación de conversiones (cualquier stack) ----
// Una acción-conversión no se envía al hacer clic: espera a que la petición que la confirma responda 2xx. Si además hay texto de éxito
// (ok), exige que ese texto APAREZCA en pantalla después (muchos backends —WordPress, CF7, GraphQL— responden 200 aunque fallen).
interface Waiting {
  since: number;
  fp: string;
  obj: Json;
  ev: string;
  data: Json;
  re: () => Json; // lo que se envía al confirmar, con lo que aún faltaba por leer
  c: Confirmation;
  t: number;
  base: number;
}
let WAITING: Waiting[] = [];
export const waitFor = (waiting: Waiting): void => {
  WAITING.push(waiting);
};
export function countMatches(pattern: string): number {
  try {
    return (document.body.innerText.match(new RegExp(pattern, 'gi')) || []).length;
  } catch (e) {
    return 0;
  }
}
// Textos que aparecen o cambian mientras hay conversiones esperando: confirma aunque el aviso nuevo reemplace a uno igual.
let freshTexts: { t: string; at: number }[] = [],
  TEXT_WAITERS = 0;
// El texto de éxito se compara también sin puntuación ("Gracias, revisa…" = "gracias revisa…").
function stripPunctuation(text: string): string {
  return squash(String(text).replace(/[^\w\sÀ-ÿ]/g, ' '));
}
function freshTextMatches(pattern: string, since: number): boolean {
  try {
    const regex = anyCase(pattern);
    return freshTexts.some(fresh => fresh.at >= since && (regex.test(fresh.t) || regex.test(stripPunctuation(fresh.t))));
  } catch (e) {
    return false;
  }
}
const send = ({ fp, re, ev, data, since }: Waiting): void => emit({ fp, obj: re(), ev, data, since });
// Una respuesta confirma una acción por receta. Si hay varias esperas iguales (doble clic, reenvío impaciente) y salió bien, cuenta una;
// en el carrito cada clic suma, así que las demás esperan su propia respuesta. Si falla, solo se descarta la más antigua.
export function confirmWaiting(method: string, path: string, status: number): void {
  const now = Date.now(),
    used: Record<string, number> = {},
    confirmed: Waiting[] = [],
    succeeded = status >= 200 && status < 300;
  WAITING = WAITING.filter(waiting => {
    if (now - waiting.t > 20000) {
      log('no emitido: sin respuesta', waiting.obj);
      return false;
    }
    if (normalizePath(waiting.c.p || '') !== path || (method !== '?' && waiting.c.m && waiting.c.m !== method)) {
      return true;
    }
    if (used[waiting.fp]) {
      return !succeeded || /^(add_to|remove_from)_cart$/.test(waiting.ev);
    }
    used[waiting.fp] = 1;
    confirmed.push(waiting);
    return false;
  });
  confirmed.forEach(waiting => {
    if (!succeeded) {
      log('no emitido: la petición falló', status);
      panel('push', { no_emitido: waiting.obj.event_name || waiting.obj.event, estado: status }, 1, 'la petición falló');
      return;
    }
    const { ok } = waiting.c;
    if (!ok) {
      return send(waiting);
    }
    TEXT_WAITERS++;
    let tries = 0;
    const timer = setInterval(() => {
      const confirmed = freshTextMatches(ok, waiting.t) || countMatches(ok) > waiting.base;
      if (!confirmed && ++tries <= 25) {
        return;
      }
      clearInterval(timer);
      TEXT_WAITERS--;
      if (confirmed) {
        return send(waiting);
      }
      log('no emitido: respuesta 2xx pero sin mensaje de éxito');
      notSent(waiting.obj, 'sin mensaje de éxito', 'sin confirmación visible');
    }, 150);
  });
}
export function installConfirm(): void {
  try {
    new MutationObserver(mutations => {
      if (!WAITING.length && !TEXT_WAITERS) {
        return;
      }
      const now = Date.now();
      mutations.forEach(mutation => {
        const node: Node | null = mutation.type === 'characterData' ? mutation.target.parentElement : mutation.target;
        if (isEl(node) && !inPanel(node)) {
          const text = (node.innerText || '').slice(0, 300);
          if (text) {
            freshTexts.push({ t: text, at: now });
          }
        }
      });
      if (freshTexts.length > 80) {
        freshTexts = freshTexts.slice(-80);
      }
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden']
    });
  } catch (e) {}
}
