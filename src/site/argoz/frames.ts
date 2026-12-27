// Mensajes entre ventanas y puente con los iframes propios.
import { type Json, isObj, isText, texts } from '../../shared/guards.ts';
import { active } from './consent.ts';
import { isObject } from './datalayer.ts';
import { get } from './dom.ts';
import { siteId } from './install.ts';
import { sensitiveName } from './names.ts';
import { externalSignals } from './outcome.ts';
import { mask } from './privacy.ts';
import { holdPushes, pushEvent, releaseHeld } from './push.ts';
import { isAllowedOrigin, ready, recipeSet } from './recipes.ts';
import { IN_FRAME, catchUp, postTo, removeKid, session } from './session.ts';

// Se lee parent en vez de mirar el tipo: es lo único que se puede de una ventana de otro dominio.
const isWindow = (source: unknown): source is Window => !!source && !!get(source, 'parent');
export let recentMessages: { o: string; d: unknown }[] = [];
let helloSent = 0;
// solo la forma de los mensajes (claves y tipos) y el nombre del evento, nunca los demás valores
function isEventWord(value: unknown): value is string {
  return isText(value) && value.length < 40 && /^[A-Za-z_:.-]+$/.test(value);
}
// nombres de evento sí; tokens, ids y textos no
const eventNameKeys = /^(type|event|event_?name|action|method|status)$/i;
function messageShape(msg: unknown, depth: number, key?: string): unknown {
  if (msg == null) {
    return 'null';
  }
  if (Array.isArray(msg)) {
    return depth > 2 ? 'lista' : [messageShape(msg[0], depth + 1)];
  }
  if (!isObj(msg)) {
    return eventNameKeys.test(key || '') && isEventWord(msg) ? msg : typeof msg;
  }
  const out: Json = {};
  let count = 0;
  for (const field in msg) {
    if (count++ > 12) {
      break;
    }
    out[mask(field)] = sensitiveName.test(field)
      ? '(sensible)'
      : depth > 2
        ? typeof msg[field]
        : messageShape(msg[field], depth + 1, field);
  }
  return out;
}
// Iframe propio con este mismo script: comparte la sesión de la página que lo contiene y le entrega sus eventos. Los dos lados comprueban
// el origen del otro, así que ambos deben estar en la lista. Si nadie contesta en 10 s (o el iframe se
// cierra antes), los eventos se quedan en el iframe; sigue llamando por si la página acepta el consentimiento más tarde.
export function hello(): void {
  if (helloSent || !IN_FRAME || !texts(recipeSet.config.allowed_frame_origins).length) {
    return;
  }
  helloSent = 1;
  holdPushes();
  let attempts = 0;
  (function go() {
    if (session.bridge) {
      return;
    }
    if (++attempts === 20) {
      releaseHeld();
    }
    postTo(window.parent, '*', { t: 'hi' });
    setTimeout(go, attempts < 20 ? 500 : 5000);
  })();
}
function handleBridge(event: MessageEvent<unknown>): boolean {
  const msg = event.data;
  if (!isObj(msg) || !isText(msg.__argoz)) {
    return false;
  }
  if (msg.__argoz !== siteId || !isAllowedOrigin(event.origin)) {
    return true;
  }
  if (IN_FRAME && event.source === window.parent) {
    if (msg.t === 'sid' && !session.bridge && helloSent && isText(msg.sid)) {
      session.bridge = event.origin;
      session.id = msg.sid.slice(0, 40);
      catchUp(msg.n);
      releaseHeld();
    } else if (session.bridge && msg.t === 'who') {
      postTo(window.parent, session.bridge, { t: 'hi' });
    } else if (session.bridge && (msg.t === 'n' || msg.t === 'sid')) {
      catchUp(msg.n);
    }
    return true;
  }
  const source = isWindow(event.source) ? event.source : null;
  // Si el iframe ya se cerró al llegar su mensaje, source viene vacío: vale solo para eventos de un iframe que estaba conectado.
  if (
    !active ||
    (event.source ? !source || source.parent !== window : msg.t !== 'push' || !session.kids.some(child => child.o === event.origin))
  ) {
    return true;
  }
  if (msg.t === 'hi' && source) {
    removeKid(source);
    session.kids.push({ w: source, o: event.origin });
    postTo(source, event.origin, { t: 'sid', sid: session.id, n: session.steps });
  } else if (msg.t === 'n') {
    catchUp(msg.n);
  } else if (
    msg.t === 'push' &&
    isObj(msg.obj) &&
    isText(msg.obj.event) &&
    isText(msg.ev) &&
    isText(msg.fp) &&
    /^[a-z0-9]{1,16}$/.test(msg.fp)
  ) {
    pushEvent({
      fp: msg.fp,
      obj: msg.obj,
      ev: msg.ev,
      data: isObj(msg.data) ? msg.data : {},
      since: msg.since !== null && isFinite(Number(msg.since)) ? Number(msg.since) : Date.now() - 3000
    });
  } // el iframe ya esperó
  return true;
}
// Mensajes recientes, en memoria. Hasta conocer los orígenes permitidos se guardan todos, con un máximo por origen para que uno no borre a otro.
function keepMessage(origin: string, data: unknown): void {
  if (ready) {
    if (!isAllowedOrigin(origin)) {
      return;
    }
    recentMessages = recentMessages.filter(entry => isAllowedOrigin(entry.o));
  }
  const same = recentMessages.filter(entry => entry.o === origin);
  if (same[0] && same.length >= 20) {
    recentMessages.splice(recentMessages.indexOf(same[0]), 1);
  }
  recentMessages.push({ o: origin, d: data });
  if (recentMessages.length > 200) {
    recentMessages.shift();
  }
}
export function installFrames(): void {
  // Un iframe conectado que carga otra página puede haber cambiado de dominio: se olvida y, si sigue siendo Argoz, contesta y vuelve a conectar.
  document.addEventListener(
    'load',
    event => {
      try {
        const frame = get(event.target, 'contentWindow');
        if (isWindow(frame) && removeKid(frame)) {
          postTo(frame, '*', { t: 'who' });
        }
      } catch (x) {}
    },
    true
  );
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    try {
      if (event.source === window || handleBridge(event)) {
        return;
      }
      let host = '';
      try {
        host = new URL(event.origin).host;
      } catch (x) {}
      let data = event.data,
        textShape: string | null = null;
      if (isText(event.data)) {
        try {
          data = JSON.parse(event.data);
        } catch (x) {
          textShape = isEventWord(event.data) && /[a-z][A-Z]|[_:.-]/.test(event.data) ? event.data : 'texto';
        }
      }
      if (isObject(data)) {
        keepMessage(event.origin, data);
      }
      externalSignals.push({ k: 'mensaje', h: host, s: textShape || messageShape(data, 0), t: Date.now() });
      if (externalSignals.length > 30) {
        externalSignals.shift();
      }
    } catch (x) {}
  });
}
