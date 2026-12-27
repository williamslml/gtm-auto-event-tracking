// Qué cambió tras una acción.
import { type Json } from '../../shared/guards.ts';
import { isEl, squash } from './dom.ts';
import { inPanel } from './install.ts';
import { scrub } from './privacy.ts';
import { routeOf } from './routes.ts';

interface Signal {
  k: string;
  h: string;
  s?: unknown;
  t: number;
  fp?: string | null;
  back?: number;
}
export interface Outcome extends Json {
  ext?: { k: string; h: string; s?: unknown }[];
}
export const recentRequests: { m: string; p: string; s: number; t: number }[] = [];
// ---- ojos: qué cambió tras la acción (diff crudo) ----
// Cualquier stack muestra mensajes distinto: nodos nuevos, texto cambiado en un nodo existente (CF7) o un nodo oculto que pasa a verse.
// Se recoge el texto visible de todos esos casos, sin duplicados. Ventana de 2,5 s para backends lentos.
// La ventana de una acción termina cuando empieza la siguiente: así un clic rápido no se queda con el resultado de otro.
export const actionTimes: number[] = [];
function nextActionAfter(since: number): number {
  for (const time of actionTimes) {
    if (time > since) {
      return time;
    }
  }
  return Infinity;
}
export const externalSignals: Signal[] = [];
export function watchOutcome(done: (result: Outcome) => void): void {
  const startPath = location.pathname,
    startedAt = Date.now(),
    added: { role: string; text: string }[] = [],
    seenTexts: Record<string, number> = {};
  function collect(x: Node | null): void {
    if (!isEl(x) || added.length >= 6 || inPanel(x) || Date.now() >= nextActionAfter(startedAt)) {
      return;
    }
    const text = scrub(squash(x.innerText || '')).slice(0, 80);
    if (text && !seenTexts[text]) {
      seenTexts[text] = 1;
      added.push({ role: x.getAttribute('role') || x.tagName.toLowerCase(), text });
    }
  }
  const observer = new MutationObserver(mutations => {
    mutations.forEach(mutation => {
      if (mutation.type === 'childList') {
        Array.from(mutation.addedNodes).forEach(node => {
          collect(node.nodeType === 3 ? mutation.target : node);
        });
      } else if (mutation.type === 'characterData') {
        collect(mutation.target.parentElement);
      } else if (isEl(mutation.target) && mutation.target.getClientRects().length && (mutation.target.innerText || '').length < 200) {
        collect(mutation.target);
      }
    });
  }); // solo nodos pequeños: un cambio de clase en <body> no es un mensaje
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'hidden', 'aria-hidden']
  });
  setTimeout(() => {
    observer.disconnect();
    const external = externalSignals
      .filter(ext => ext.t >= startedAt && ext.t < nextActionAfter(startedAt))
      .map(ext => ({ k: ext.k, h: ext.h, s: ext.s }));
    done({
      url: location.pathname !== startPath ? routeOf(location.pathname) : null,
      added,
      net: recentRequests
        .filter(request => request.t >= startedAt && request.t < nextActionAfter(startedAt))
        .map(request => ({ m: request.m, p: request.p, s: request.s })),
      ext: external.length ? external : undefined
    });
  }, 2500);
}
