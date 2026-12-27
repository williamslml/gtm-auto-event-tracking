// Envío al dataLayer.
import { type Json, isObj, isText, texts } from '../../shared/guards.ts';
import { batch, count } from './batch.ts';
import { active, hasConsent } from './consent.ts';
import {
  OWN_SET,
  isAdoptPolicy,
  isObject,
  ownEventLast,
  ownParamNames,
  scanDataLayer,
  siteAlreadySent,
  takeAdoptQueue
} from './datalayer.ts';
import { log, notSent, panel } from './install.ts';
import { isDuplicateTransaction, itemsOf, remember } from './memory.ts';
import { sensitiveName } from './names.ts';
import { tidy } from './numbers.ts';
import { cleanDeep, scrub } from './privacy.ts';
import { ready, recipeSet } from './recipes.ts';
import { postTo, session } from './session.ts';

interface Push {
  fp: string;
  obj: Json;
  ev: string;
  data: Json;
  since: number;
}
let heldPushes: Push[] | null = null; // eventos que esperan a conectar con la página que nos contiene
export const deferredPushes: (() => void)[] = [];
export const holdPushes = (): void => {
  heldPushes = [];
};
function sampleValues(fp: string, data: Json): void {
  if (!hasConsent()) {
    return;
  }
  try {
    const samples = batch.vals[fp] || (batch.vals[fp] = {}),
      add = (param: string, raw: unknown): void => {
        if (raw == null || typeof raw === 'object') {
          return;
        }
        const value = scrub(String(raw)).slice(0, 60);
        if (!value) {
          return;
        }
        const list = samples[param] || (samples[param] = []);
        if (list.indexOf(value) < 0 && list.length < 20) {
          list.push(value);
        }
      };
    Object.keys(data).forEach(name => {
      if (name === 'transaction_id' || name === 'coupon') {
        return;
      }
      const value = data[name];
      if (name === 'items' && Array.isArray(value)) {
        itemsOf(value)
          .slice(0, 10)
          .forEach(item => {
            ['item_name', 'item_category', 'item_brand', 'item_variant'].forEach(field => {
              if (item[field] != null) {
                add('items.' + field, item[field]);
              }
            });
          });
      } else {
        add(name, value);
      }
    });
  } catch (e) {}
}
// Un evento va al dataLayer de esta página o, en un iframe propio conectado, al de la página que lo contiene. Se cuenta donde se envía.
export function emit(push: Push): void {
  if (heldPushes) {
    heldPushes.push(push);
    return;
  }
  if (!isAdoptPolicy()) {
    return pushEvent(push);
  }
  const deferred = (): void => {
    const index = deferredPushes.indexOf(deferred);
    if (index < 0) {
      return;
    }
    deferredPushes.splice(index, 1);
    pushEvent(push);
  };
  deferredPushes.push(deferred);
  setTimeout(deferred, 1500);
}
export function pushEvent(push: Push): void {
  const { fp, obj, ev, data } = push;
  if (siteAlreadySent([ev, obj.event_name].filter(isText), data, push.since)) {
    count('covered', fp);
    notSent({ event: ev }, 'el sitio ya lo envió');
    return log('el sitio ya lo envió, no se duplica', ev);
  }
  if (session.bridge) {
    postTo(window.parent, session.bridge, { t: 'push', fp, obj, ev, data, since: push.since });
    return remember(ev, data);
  }
  if (isDuplicateTransaction(ev, data)) {
    notSent({ event: ev }, 'ya se había enviado');
    return log('duplicada, no se envía', ev);
  }
  if (OWN_SET) {
    OWN_SET.add(obj);
  }
  remember(ev, data);
  sampleValues(fp, data);
  count('fires', fp);
  log('push', obj);
  panel('push', obj);
  window.dataLayer.push(obj);
  ownEventLast[ev] = { t: Date.now(), k: ownParamNames(data) };
  if (isText(obj.event_name)) {
    ownEventLast[obj.event_name] = ownEventLast[ev];
  }
  const clearAfter = texts(recipeSet.config.clear_after);
  if (clearAfter.length) {
    const clearing: Json = {};
    clearAfter.forEach(key => {
      clearing[key] = null;
    });
    if (OWN_SET) {
      OWN_SET.add(clearing);
    }
    window.dataLayer.push(clearing);
  }
}
export function releaseHeld(): void {
  const held = heldPushes || [];
  heldPushes = null;
  held.forEach(emit);
}
export function adoptSiteEvents(): void {
  scanDataLayer();
  if (!active || !ready) {
    return;
  }
  const queued = takeAdoptQueue();
  if (isAdoptPolicy()) {
    queued.forEach(siteEvent => {
      try {
        const ownLast = ownEventLast[siteEvent.n];
        if (ownLast && Date.now() - ownLast.t < 5000) {
          return;
        }
        const body = siteEvent.x[0] === 'event' ? (isObject(siteEvent.x[2]) ? siteEvent.x[2] : {}) : siteEvent.x,
          source = isObj(body.ecommerce) ? body.ecommerce : isObj(body.event_data) ? body.event_data : body,
          data: Json = {};
        for (const key in source) {
          if (key === 'event' || sensitiveName.test(key) || key.indexOf('gtm.') === 0) {
            continue;
          }
          let value = tidy(key, cleanDeep(source[key], key, 0));
          if (key === 'items' && Array.isArray(value)) {
            value = value.filter(isObj).map(item => {
              for (const field in item) {
                item[field] = tidy(field, item[field]);
              }
              return item;
            });
          }
          if (value != null) {
            data[key] = value;
          }
        }
        if (data.transaction_id != null && hasConsent()) {
          isDuplicateTransaction(siteEvent.n, data);
        }
        remember(siteEvent.n, data);
      } catch (e) {}
    });
  }
}
export function installPush(): void {
  // su compra queda anotada: Argoz no la repite
  setInterval(adoptSiteEvents, 2000);
  window.addEventListener('pagehide', () => {
    if (heldPushes) {
      releaseHeld();
    }
    deferredPushes.slice().forEach(deferred => {
      deferred();
    });
    adoptSiteEvents();
  });
}
