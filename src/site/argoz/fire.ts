// Aplicar una receta: leer sus parámetros y enviar el evento.
import { type Json, isObj, isText } from '../../shared/guards.ts';
import { count } from './batch.ts';
import { countMatches, waitFor } from './confirm.ts';
import { active, hasConsent } from './consent.ts';
import { type Context } from './context.ts';
import { isObject } from './datalayer.ts';
import { type El } from './dom.ts';
import { log, notSent, panel } from './install.ts';
import { fillFromMemory, isEmpty, itemsOf, sumItems } from './memory.ts';
import { LATER_STEPS } from '../../shared/params.ts';
import { requiredParams } from './names.ts';
import { tidy } from './numbers.ts';
import { adoptSiteEvents, deferredPushes, emit } from './push.ts';
import { type Recipe, recipeSet } from './recipes.ts';
import { reportMissing } from './send.ts';
import { reading, resolve } from './sources.ts';
import { visit } from './visit.ts';

function fillTemplate(pattern: Json, values: Json): Json {
  const out: Json = {};
  for (const key in pattern) {
    const part = pattern[key];
    out[key] = isText(part) ? (part in values ? values[part] : part) : fillTemplate(isObject(part) ? part : {}, values);
  }
  return out;
}
// via: en páginas, si se llegó tras una acción (o desde otro sitio) y no por recarga/visita directa.
// later: en páginas, qué hacer si falta un obligatorio (el contenido puede pintarse después) en vez de darlo ya por no resuelto.
// ctx: contexto actual del elemento o la página, para el aviso de una receta que ya no lee un dato obligatorio.
export function fire(fp: string, r: Recipe, el: El | null, via: boolean, later: (() => void) | null, ctx?: Context): void {
  if (!active) {
    return;
  }
  adoptSiteEvents();
  let since = Date.now() - 3000;
  if (ctx && ctx.tag === 'route') {
    since = Math.min(since, visit.startedAt);
  } // evento de página: cuenta todo lo enviado desde que empezó
  reading.el = el || null;
  const data: Json = {},
    config = recipeSet.config,
    read = (name: string): unknown => tidy(name, resolve(r.params[name], name));
  let kept = 0;
  for (const name in r.params) {
    const value = read(name);
    if (isEmpty(value)) {
      continue;
    }
    if (name.length <= 40 && kept++ < 25) {
      data[name] = value;
    }
  }
  if (data.items && !Array.isArray(data.items)) {
    return log('no emitido: items no es una lista');
  }
  const required = requiredParams[r.event],
    kind = required ? 'ecommerce' : String(r.kind); // un evento del esquema de ecommerce siempre sale con el envoltorio de ecommerce
  // Eventos de producto (GA4): value = suma de precio × cantidad de los items. En carrito/checkout/compra manda el total de la página
  // (puede incluir envío, impuestos o descuentos), así que ahí no se toca.
  if (
    /^(add_to_cart|remove_from_cart|view_item|select_item|add_to_wishlist|remove_from_wishlist)$/.test(r.event) &&
    itemsOf(data.items).length
  ) {
    const itemsValue = sumItems(itemsOf(data.items));
    if (itemsValue != null) {
      data.value = itemsValue;
    }
  }
  if (Array.isArray(data.items) && data.items.length) {
    data.items = itemsOf(data.items).filter(item => item.item_id != null || item.item_name != null);
  } // GA4: cada item con item_id o item_name
  if (LATER_STEPS.test(r.event) && deferredPushes.length) {
    deferredPushes.slice().forEach(deferred => {
      deferred();
    });
  } // el paso anterior, aún en espera, completa este
  let filled: string[] = [];
  if (required) {
    filled = fillFromMemory(r.event, data);
    const missing = required.filter(param => data[param] == null);
    if (missing.length) {
      if (later) {
        return later();
      }
      if (!r.preview) {
        count('unresolved', fp);
        if (hasConsent() || !LATER_STEPS.test(r.event)) {
          reportMissing(fp, missing, ctx);
        }
      }
      panel(r.preview ? 'simulación' : 'push', { no_emitido: r.out || r.event, faltan: missing }, 1);
      return log('no emitido, faltan:', missing);
    }
  } else if (config.source) {
    data.source = config.source;
  }
  const eventName = r.out || r.event;
  if (eventName.length > 40) {
    if (!r.preview) {
      count('unresolved', fp);
    }
    notSent({ event: eventName }, 'nombre de más de 40 caracteres (límite de GA4)');
    return;
  }
  const truncate = (target: Json): void => {
    for (const x in target) {
      const long = target[x];
      if (isText(long) && long.length > 100) {
        target[x] = long.slice(0, 100);
        log('recortado a 100 caracteres (GA4):', x);
      }
    }
  };
  truncate(data);
  if (data.items) {
    const items = itemsOf(data.items).slice(0, 200);
    data.items = items;
    items.forEach(truncate);
  }
  const templates = isObj(config.template) ? config.template : {},
    template = [templates[kind], templates.custom].filter(isObj)[0] || { event: '{{event}}' },
    values = { '{{event}}': eventName, '{{params}}': data, '{{ecommerce}}': data },
    obj = fillTemplate(template, values);
  const confirmation = r.confirm;
  let note = confirmation ? (confirmation.from ? 'Solo cuenta tras una acción.' : 'Se enviará cuando el sitio confirme.') : '';
  if (filled.length) {
    note = (note ? note + ' · ' : '') + 'Completado con pasos anteriores: ' + filled.join(', ');
  }
  if (r.preview) {
    log('simulación (propuesto, sin enviar)', obj, note);
    return panel('simulación', obj, 0, note);
  } // solo debug: no toca el dataLayer
  if (confirmation && confirmation.from && !via) {
    log('no emitido: recarga o visita directa', obj);
    return notSent(obj, 'recarga o visita directa');
  }
  if (confirmation && confirmation.p) {
    waitFor({
      since,
      fp,
      obj,
      ev: r.event,
      data,
      re: () => {
        const savedEl = reading.el;
        let added = 0;
        reading.el = el || null;
        try {
          for (const name in r.params) {
            if (data[name] == null) {
              const fresh = read(name);
              if (!isEmpty(fresh)) {
                data[name] = fresh;
                added = 1;
              }
            }
          }
        } catch (e) {}
        reading.el = savedEl;
        if (added) {
          log('leídos al confirmar:', data);
        }
        return added ? fillTemplate(template, values) : obj;
      },
      c: confirmation,
      t: Date.now(),
      base: confirmation.ok ? countMatches(confirmation.ok) : 0
    });
    log('esperando confirmación', confirmation);
    return panel('espera', obj, 0, note);
  }
  emit({ fp, obj, ev: r.event, data, since });
}
