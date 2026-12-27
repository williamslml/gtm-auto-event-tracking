// Seguimiento y envío por lotes (un paquete por sesión).
import { type Json, arr, isText, messageOf, readJson, texts } from '../../shared/guards.ts';
import { type Batch, type Report, batch, emptyBatch, resetBatch, seenKeys } from './batch.ts';
import { active } from './consent.ts';
import { type Context, addPageDetails } from './context.ts';
import { hash } from './hash.ts';
import { apiOrigin, debugOn, log, siteId } from './install.ts';
import { nativeFetch } from './network.ts';
import { type Outcome } from './outcome.ts';
import { mask } from './privacy.ts';
import { SATURATED } from './recipes.ts';
import { postTo, session } from './session.ts';
import { giveUp } from './visit.ts';

interface Packet extends Json {
  items: Report[];
}
declare global {
  interface Window {
    argozFlush?: typeof flush;
  }
}
let pageInventory: Json | null = null; // qué etiquetas trae la página: va en el primer paquete
export const setInventory = (inventory: Json): void => {
  pageInventory = inventory;
};
// onlyResult: solo añade el resultado a una acción ya registrada (no cuenta un paso nuevo)
export function track(fp: string, ctx: Context | null, result: Outcome | null, onlyResult?: boolean): void {
  if (!onlyResult) {
    session.steps++;
    try {
      sessionStorage.setItem('az_n', String(session.steps));
    } catch (e) {}
    if (session.bridge) {
      postTo(window.parent, session.bridge, { t: 'n', n: session.steps });
    }
    session.kids.forEach(child => {
      postTo(child.w, child.o, { t: 'n', n: session.steps });
    });
    batch.steps.push({ fp, n: session.steps });
    if (batch.steps.length > 100) {
      batch.steps.shift();
    }
  }
  batch.changed = 1;
  if (SATURATED[fp]) {
    return;
  }
  const key = fp + (result ? hash(JSON.stringify(result)) : '');
  if (seenKeys[key]) {
    return;
  }
  seenKeys[key] = 1;
  const known: Report = batch.items[fp] || { fp };
  batch.items[fp] = { fp, ctx: ctx || known.ctx, outcome: result || known.outcome };
}
let internalVisit = false; // de quien gestiona el sitio: no cuenta
function readInternalVisit(): boolean {
  try {
    const match = location.search.match(/argoz_internal=(\d)/);
    if (match) {
      if (match[1] === '1') {
        localStorage.setItem('az_int', '1');
      } else {
        localStorage.removeItem('az_int');
      }
    }
    return localStorage.getItem('az_int') === '1';
  } catch (e) {
    return false;
  }
}
const isBot = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|prerender/i.test(navigator.userAgent || '');
// Paquetes por enviar. El navegador admite 64 KB en vuelo al salir de la página: se divide, y lo que no salió (sin cupo, sin red, error
// del servidor) espera en esta pestaña y se envía en el siguiente intento o en la página siguiente.
let sendQueue: string[] = [],
  inFlight: string | null = null,
  sentOnce = 0;
const queueKey = (): string => 'az_q_' + siteId,
  maxPacketBytes = 60000,
  RAW_KEYS = /^(site|sid|fp|sel|near|formId)$/; // identificadores y selectores, no se enmascaran
function loadQueue(): void {
  try {
    sendQueue = texts(readJson(sessionStorage.getItem(queueKey())));
  } catch (e) {}
}
// El paquete en vuelo (inFlight) también se guarda: si la página se cierra a medias se repite, que es mejor que perderlo.
function saveQueue(): void {
  sendQueue = sendQueue.slice(-10);
  try {
    const all = inFlight ? [inFlight].concat(sendQueue) : sendQueue;
    if (all.length) {
      sessionStorage.setItem(queueKey(), JSON.stringify(all));
    } else {
      sessionStorage.removeItem(queueKey());
    }
  } catch (e) {}
}
function pack(packet: Json | Report): string {
  return JSON.stringify(packet, (key, value: unknown) => (RAW_KEYS.test(key) || !isText(value) ? value : mask(value)));
}
// El navegador lo envía aunque se cierre la página; false si no lo admite o no le cabe.
function beacon(path: string, body = ''): boolean {
  try {
    return !!navigator.sendBeacon && navigator.sendBeacon(apiOrigin + path, new Blob([body], { type: 'text/plain' }));
  } catch (e) {
    return false;
  }
}
export const post = (path: string, body: string, keepalive: boolean): Promise<Response> =>
  nativeFetch.call(window, apiOrigin + path, { method: 'POST', keepalive, headers: { 'content-type': 'text/plain' }, body });
function drain(leaving?: boolean): void {
  while (sendQueue.length) {
    if (!beacon('/collect', sendQueue[0])) {
      break;
    }
    sendQueue.shift();
  }
  const body = inFlight ? undefined : sendQueue.shift();
  if (body !== undefined) {
    inFlight = body;
    const putBack = (): void => {
      inFlight = null;
      sendQueue.unshift(body);
      saveQueue();
    };
    try {
      post('/collect', body, !!leaving || document.visibilityState === 'hidden').then(response => {
        if (response.status >= 500 || response.status === 429) {
          return putBack();
        }
        inFlight = null;
        saveQueue();
        if (sendQueue.length) {
          drain();
        }
      }, putBack);
    } catch (e) {
      putBack();
    }
  }
  saveQueue();
}
const packetOf = ({ fires, unresolved, steps }: Batch): Packet => ({ site: siteId, sid: session.id, items: [], fires, unresolved, steps });
function flush(leaving?: unknown): void {
  if (!active || (!batch.changed && !sendQueue.length)) {
    return;
  }
  if (internalVisit || isBot) {
    resetBatch();
    return;
  }
  if (batch.changed) {
    const items = Object.keys(batch.items).map(fp => batch.items[fp]);
    let packet = packetOf(batch);
    if (!sentOnce && pageInventory) {
      packet.inv = pageInventory;
    }
    if (Object.keys(batch.vals).length) {
      packet.vals = batch.vals;
    }
    if (batch.dl.length) {
      packet.dl = batch.dl;
    }
    if (batch.pres.length) {
      packet.pres = batch.pres;
    }
    if (Object.keys(batch.covered).length) {
      packet.covered = batch.covered;
    }
    let size = new Blob([pack(packet)]).size;
    items.forEach(item => {
      if (!item) {
        return;
      }
      const bytes = new Blob([pack(item)]).size + 1;
      if (packet.items.length && size + bytes > maxPacketBytes) {
        sendQueue.push(pack(packet));
        packet = packetOf(emptyBatch());
        size = 200;
      }
      packet.items.push(item);
      size += bytes;
    });
    sendQueue.push(pack(packet));
    resetBatch();
    sentOnce = 1;
    log('enviado', items.length, 'huellas');
  }
  drain(leaving === true);
}
const reported: Record<string, number> = {};
// Receta que ya no lee un dato obligatorio: se avisa una vez por sesión con el contexto actual, para que la IA proponga otra.
export function reportMissing(fp: string, missing: string[], ctx?: Context): void {
  try {
    if (internalVisit || isBot) {
      return;
    }
    let sentList: unknown[] = [];
    try {
      sentList = arr(readJson(sessionStorage.getItem('az_rep')));
    } catch (e) {}
    if (reported[fp] || sentList.indexOf(fp) >= 0) {
      return;
    }
    reported[fp] = 1;
    sentList.push(fp);
    try {
      sessionStorage.setItem('az_rep', JSON.stringify(sentList));
    } catch (e) {}
    const info: Json = { site: siteId, sid: session.id, fp, missing };
    if (ctx) {
      addPageDetails(ctx);
      info.ctx = ctx;
    }
    let text = pack(info);
    if (new Blob([text]).size > maxPacketBytes) {
      delete info.ctx;
      text = pack(info);
    }
    if (!beacon('/report', text)) {
      post('/report', text, true).catch(() => {});
    }
  } catch (e) {
    log('error al avisar', messageOf(e));
  }
}
export function installSend(): void {
  internalVisit = readInternalVisit();
  loadQueue();
  window.argozFlush = flush;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flush();
    }
  });
  window.addEventListener('pagehide', () => {
    giveUp();
    flush(true);
  });
  // Al volver atrás, lo que otra página ya envió no se repite.
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      inFlight = null;
      loadQueue();
    }
  });
  if (sendQueue.length) {
    setTimeout(flush, 0);
  }
  if (debugOn) {
    setInterval(flush, 4000);
  }
}
