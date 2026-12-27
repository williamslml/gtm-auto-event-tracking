// El dataLayer del sitio: qué envía ya por su cuenta y si Argoz lo repetiría.
import { type Json, isText } from '../../shared/guards.ts';
import { batch } from './batch.ts';
import { debugOn, panel } from './install.ts';
import { requiredParams } from './names.ts';
import { recipeSet } from './recipes.ts';

// Eventos que el sitio ya envía al dataLayer (GTM, plugins): solo el nombre, para avisar de duplicados en el dashboard.
interface Sent {
  t: number;
  k: string[]; // sus parámetros
}
const siteEventSeen: Record<string, number> = {},
  SITE_LAST: Record<string, Sent | undefined> = {};
export const ownEventLast: Record<string, Sent | undefined> = {},
  OWN_SET = typeof WeakSet !== 'undefined' ? new WeakSet<object>() : null;
let dlIndex = 0,
  dlLastItem: unknown = null; // último elemento revisado (GTM recorta el dataLayer y mueve los índices)
export let consentState: boolean | null = null, // último consentimiento visto
  regionalDefaults = 0; // solo hay valores por defecto con reglas por región, y no se sabe cuál es la del visitante
// Política "adopt": manda el evento del sitio, aunque lleve otros parámetros. Lo que publica espera aquí hasta que push.ts lo anota.
let adoptQueue: { n: string; x: Json }[] = [];
export function takeAdoptQueue(): { n: string; x: Json }[] {
  const queued = adoptQueue;
  adoptQueue = [];
  return queued;
}
export const isObject = (value: unknown): value is Json => !!value && typeof value === 'object';
function dlEventName(entry: unknown): string | null {
  try {
    if (!isObject(entry)) {
      return null;
    }
    if (entry[0] === 'event' && isText(entry[1])) {
      return entry[1];
    }
    const eventName = entry.event;
    return isText(eventName) && !/^gtm\./.test(eventName) ? eventName : null;
  } catch (e) {
    return null;
  }
}
// Estructura de un evento = nombres de sus parámetros (nunca valores), sin el envoltorio (ecommerce / event_data).
function dlParamNames(entry: Json): string[] {
  try {
    const payload = entry[0] === 'event' ? (isObject(entry[2]) ? entry[2] : {}) : entry,
      source = isObject(payload.ecommerce) ? payload.ecommerce : isObject(payload.event_data) ? payload.event_data : payload,
      names: string[] = [];
    for (const name in source) {
      if (name !== 'event' && name !== 'event_name' && name !== 'source' && name.indexOf('gtm.') !== 0) {
        names.push(name);
      }
    }
    return names.sort();
  } catch (e) {
    return [];
  }
}
export function ownParamNames(data: Json): string[] {
  return Object.keys(data)
    .filter(name => name !== 'source')
    .sort();
}
export function isAdoptPolicy(): boolean {
  return recipeSet.config.duplicate_policy === 'adopt' && !!OWN_SET;
}
export function scanDataLayer(): void {
  try {
    const layer = window.dataLayer;
    if (dlIndex && layer[dlIndex - 1] !== dlLastItem) {
      dlIndex = layer.lastIndexOf(dlLastItem) + 1;
    }
    while (dlIndex < layer.length) {
      const next = (dlLastItem = layer[dlIndex++]);
      if (isObject(next) && next[0] === 'consent' && isObject(next[2]) && next[2].analytics_storage) {
        consentState = next[2].analytics_storage === 'granted';
        if (next[1] === 'update') {
          regionalDefaults = 0;
        } else if (next[2].region) {
          regionalDefaults = 1;
        }
      }
      if (!isObject(next) || (OWN_SET && OWN_SET.has(next))) {
        continue;
      }
      const name = dlEventName(next);
      if (!name || name.length > 60) {
        continue;
      }
      const keys = dlParamNames(next),
        signature = name + '|' + keys.join(',');
      SITE_LAST[name] = { t: Date.now(), k: keys };
      if (!siteEventSeen[signature]) {
        siteEventSeen[signature] = 1;
        batch.dl.push({ n: name, k: keys });
        batch.changed = 1;
      }
      if (requiredParams.hasOwnProperty(name) && adoptQueue.length < 50) {
        adoptQueue.push({ n: name, x: next });
      }
      if (debugOn) {
        try {
          const copy: Json = {};
          if (next[0] === 'event') {
            copy.event = next[1];
            if (isObject(next[2])) {
              for (const key in next[2]) {
                copy[key] = next[2][key];
              }
            }
          } else {
            for (const key in next) {
              if (key.indexOf('gtm.') !== 0) {
                copy[key] = next[key];
              }
            }
          }
          const ownLast = ownEventLast[name],
            duplicated = ownLast && Date.now() - ownLast.t < 5000 && ownLast.k.join() === keys.join();
          panel(
            'sitio',
            JSON.parse(JSON.stringify(copy)),
            0,
            duplicated ? 'Argoz también lo envió hace un momento: llegó duplicado. Descártalo en el dashboard.' : ''
          );
        } catch (er) {}
      }
    }
  } catch (e) {}
}
// Protección: si el sitio acaba de enviar el mismo evento con la misma estructura, Argoz no envía el suyo (opción dedupe_site, activa por defecto).
// since (solo "adopt"): desde cuándo cuenta lo que envió el sitio.
export function siteAlreadySent(names: string[], data: Json, since: number): boolean {
  if (recipeSet.config.dedupe_site === false) {
    return false;
  }
  scanDataLayer();
  for (const name of names) {
    const siteLast = SITE_LAST[name];
    if (
      siteLast &&
      (isAdoptPolicy() ? siteLast.t >= since : Date.now() - siteLast.t < 3000 && siteLast.k.join() === ownParamNames(data).join())
    ) {
      return true;
    }
  }
  return false;
}
