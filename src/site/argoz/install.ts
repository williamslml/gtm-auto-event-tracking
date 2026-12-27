// Dónde está instalado el script y el modo depuración. Todo queda sin valor hasta install(), que main.ts llama antes que a nada.
import { type Json, messageOf } from '../../shared/guards.ts';
import { type El } from './dom.ts';

type PanelEntry = [label: string, obj: unknown, bad?: number, note?: string];
interface Panel {
  add: (...entry: PanelEntry) => void;
}
declare global {
  interface Window {
    __argoz?: Record<string, number>;
    __argozDebug?: (setNode: (node: HTMLElement) => void) => Panel;
    dataLayer: unknown[];
  }
}
export let apiOrigin = '',
  siteId = '',
  consentMode: string | null = null, // data-consent: "wait" o "strict"
  debugOn = false;
export const log = (...args: unknown[]): void => {
  if (debugOn) {
    console.log('[argoz]', ...args);
  }
};
// Panel de depuración: vive en argoz-debug.js y solo se carga con ?argoz_debug=1 (no pesa para los visitantes).
// Mientras carga, los eventos esperan en cola. panelNode = el panel (sus clics y textos no cuentan como del sitio).
export let panelNode: HTMLElement | null = null;
let PANEL_API: Panel | null = null,
  panelQueue: PanelEntry[] = [];
export const inPanel = (node: Node): boolean => !!panelNode && panelNode.contains(node);
export function panel(...entry: PanelEntry): void {
  if (!debugOn) {
    return;
  }
  if (PANEL_API) {
    PANEL_API.add(...entry);
  } else if (panelQueue.length < 50) {
    panelQueue.push(entry);
  }
}
// false: no hay nada que instalar, o ya lo está (GTM y HTML a la vez): solo trabaja el primero.
export function install(): boolean {
  const scriptTag: El | null = document.currentScript || document.querySelector('script[src*="argoz.js"]');
  if (!scriptTag || !scriptTag.src) {
    return false;
  }
  apiOrigin = new URL(scriptTag.src).origin;
  siteId = scriptTag.getAttribute('data-site') || 'demo';
  consentMode = scriptTag.getAttribute('data-consent');
  debugOn = wantsDebug();
  const INSTALLED = (window.__argoz = window.__argoz || {});
  if (INSTALLED[siteId]) {
    return false;
  }
  INSTALLED[siteId] = 1;
  if (debugOn) {
    loadPanel();
  }
  window.dataLayer = window.dataLayer || [];
  return true;
}
// El debug se mantiene en la sesión; ?argoz_debug=0 lo apaga.
function wantsDebug(): boolean {
  try {
    const match = location.search.match(/argoz_debug(=(\w*))?/);
    if (match) {
      if (match[2] === '0') {
        sessionStorage.removeItem('az_dbg');
      } else {
        sessionStorage.setItem('az_dbg', '1');
      }
    }
    return sessionStorage.getItem('az_dbg') === '1';
  } catch (e) {
    return /argoz_debug/.test(location.search);
  }
}
function loadPanel(): void {
  try {
    const debugScript = document.createElement('script');
    debugScript.src = apiOrigin + '/argoz-debug.js';
    debugScript.async = true;
    debugScript.onload = () => {
      if (!window.__argozDebug) {
        return;
      }
      const api = (PANEL_API = window.__argozDebug(node => {
        panelNode = node;
      }));
      panelQueue.forEach(queued => api.add(...queued));
      panelQueue = [];
    };
    (document.head || document.documentElement).appendChild(debugScript);
  } catch (e) {}
}
// Un evento que no sale, con su motivo, en el panel.
export const notSent = (obj: Json, motivo: string, note?: string): void =>
  panel('push', { no_emitido: obj.event_name || obj.event, motivo }, 1, note);
// Un fallo de Argoz nunca llega a la consola ni a la página.
export function safe<E extends Event>(handler: (event: E) => void): (event: E) => void {
  return function (event) {
    try {
      handler(event);
    } catch (x) {
      log('error', messageOf(x));
    }
  };
}
