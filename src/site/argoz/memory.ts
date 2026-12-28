// Memoria del embudo: solo en el navegador del visitante (localStorage); nunca se envía a Argoz.
import { type Json, arr, isNumber, isObj, isText, readJson } from '../../shared/guards.ts';
import { hasConsent } from './consent.ts';
import { hash } from './hash.ts';
import { log, siteId } from './install.ts';
import { LATER_STEPS } from '../../shared/params.ts';
import { requiredParams } from './names.ts';

// Guarda los últimos valores de cada parámetro de ecommerce y el carrito acumulado con los add_to_cart.
// Si a un paso posterior (begin_checkout, view_cart, purchase…) le falta un dato obligatorio en su página, se completa desde aquí.
// El embudo real no es lineal (comprar directo, volver atrás, quitar productos, otra pestaña): nada depende del orden.
// Se guarda lo último de cada evento con su hora y el carrito; al completar se usa lo MÁS RECIENTE y lo de la página siempre manda.
// Común a las pestañas del sitio, caduca a las 24 h y se vacía al comprar.
interface Memory {
  t: number;
  cart: Json[];
  ev: Record<string, { d: Json; t: number }>;
  cur: unknown;
}
const isMemory = (x: unknown): x is Memory => isObj(x) && isNumber(x.t) && Array.isArray(x.cart) && isObj(x.ev);
const memoryKey = (): string => 'az_mem_' + siteId;
export function loadMemory(): Memory {
  try {
    const funnelMemory = readJson(localStorage.getItem(memoryKey()));
    if (isMemory(funnelMemory) && Date.now() - funnelMemory.t < 864e5) {
      return funnelMemory;
    }
  } catch (e) {}
  return { t: Date.now(), cart: [], ev: {}, cur: null };
}
function memorySave(memory: Memory): void {
  try {
    memory.t = Date.now();
    localStorage.setItem(memoryKey(), JSON.stringify(memory));
  } catch (e) {}
}
export const isEmpty = (value: unknown): boolean => value == null || (Array.isArray(value) && !value.length);
// Los productos de un evento o de un almacén; lo que no sea un producto no cuenta.
export const itemsOf = (list: unknown): Json[] => arr(list).filter(isObj);
const copyOf = (list: unknown): Json[] => itemsOf(JSON.parse(JSON.stringify(list)));
const quantityOf = (item: Json): number => Number(item.quantity) || 1;
export function sumItems(items: Json[]): number | null {
  let total = 0;
  for (const item of items) {
    if (!isNumber(item.price)) {
      return null;
    }
    total += item.price * quantityOf(item);
  }
  return total;
}
export function remember(event: string, data: Json): void {
  if (!event || !hasConsent()) {
    return;
  }
  try {
    const funnelMemory = loadMemory(),
      copy: Json = {};
    for (const param in data) {
      if (param !== 'source' && param !== 'transaction_id') {
        copy[param] = data[param];
      }
    }
    funnelMemory.ev[event] = { d: copy, t: Date.now() };
    if (isText(data.currency)) {
      funnelMemory.cur = data.currency;
    }
    const itemKey = (item: Json): unknown => item.item_id || item.item_name;
    if (event === 'add_to_cart') {
      itemsOf(data.items).forEach(item => {
        const found = funnelMemory.cart.filter(cartItem => itemKey(cartItem) === itemKey(item))[0];
        if (found) {
          found.quantity = quantityOf(found) + quantityOf(item);
        } else {
          funnelMemory.cart.push(...copyOf([item]));
        }
      });
    }
    if (event === 'remove_from_cart') {
      itemsOf(data.items).forEach(item => {
        funnelMemory.cart = funnelMemory.cart.filter(line => {
          if (itemKey(line) !== itemKey(item)) {
            return true;
          }
          const left = item.quantity ? quantityOf(line) - quantityOf(item) : 0;
          line.quantity = left;
          return left > 0;
        });
      });
    } // sin cantidad: se quitó la línea entera
    if (/^(view_cart|begin_checkout|add_shipping_info|add_payment_info)$/.test(event) && itemsOf(data.items).length) {
      funnelMemory.cart = copyOf(data.items);
    } // la lista que muestra la página manda
    if (event === 'purchase') {
      funnelMemory.cart = [];
      funnelMemory.ev = {};
    }
    memorySave(funnelMemory);
  } catch (e) {}
}
// Valor más reciente de un parámetro en CUALQUIER evento anterior (p. ej. la fecha de select_date para la reserva); accepts elige de qué eventos.
export function latestParam(funnelMemory: Memory, param: string, accepts: (event: string) => boolean): unknown {
  let best: Memory['ev'][string] | null = null;
  for (const event in funnelMemory.ev) {
    const step = funnelMemory.ev[event];
    if (step && accepts(event) && step.d[param] != null && (!best || step.t > best.t)) {
      best = step;
    }
  }
  return best ? best.d[param] : undefined;
}
export function fillFromMemory(event: string, data: Json): string[] {
  const required = requiredParams[event];
  if (!LATER_STEPS.test(event) || !required) {
    return [];
  }
  const memory = loadMemory(),
    used: string[] = [],
    // Lo más reciente de otro paso posterior (carrito/checkout) que tenga ese dato. Nunca un view_item/add_to_cart (son de un solo producto).
    fromLaterStep = (param: string): unknown => latestParam(memory, param, other => other !== event && LATER_STEPS.test(other));
  required.forEach(key => {
    const current = data[key];
    if (!isEmpty(current)) {
      return;
    }
    if (key === 'transaction_id') {
      return;
    } // un id de pedido nunca se reutiliza
    if (key === 'items') {
      const items = memory.cart.length ? memory.cart : itemsOf(fromLaterStep('items'));
      if (items.length) {
        data.items = items;
        used.push(key);
      }
    } else if (key === 'value') {
      const own = itemsOf(data.items);
      let raw: unknown = own.length ? sumItems(own) : null;
      if (raw == null) {
        raw = memory.cart.length ? sumItems(memory.cart) : null;
      }
      if (raw == null) {
        raw = fromLaterStep('value');
      }
      if (raw != null) {
        data.value = raw;
        used.push(key);
      }
    } else if (key === 'currency') {
      if (memory.cur) {
        data.currency = memory.cur;
        used.push(key);
      }
    } else {
      const latest = fromLaterStep(key);
      if (latest != null) {
        data[key] = latest;
        used.push(key);
      }
    }
  });
  if (used.length) {
    log('completado con pasos anteriores:', used);
  }
  return used;
}
// Compras duplicadas: cada transaction_id (o, si no hay, total + productos + día) se envía una sola vez en este navegador.
export function isDuplicateTransaction(eventName: string, data: Json): boolean {
  if (!/^(purchase|refund)$/.test(eventName)) {
    return false;
  }
  try {
    const key =
        eventName +
        '|' +
        (data.transaction_id != null
          ? 't:' + String(data.transaction_id)
          : 'h:' +
            hash(
              JSON.stringify([
                data.value,
                itemsOf(data.items).map(item => item.item_name || item.item_id),
                new Date().toISOString().slice(0, 10)
              ])
            )),
      keys = arr(readJson(localStorage.getItem('az_tx_' + siteId)));
    if (keys.indexOf(key) >= 0) {
      return true;
    }
    keys.push(key);
    localStorage.setItem('az_tx_' + siteId, JSON.stringify(keys.slice(-50)));
  } catch (e) {}
  return false;
}
