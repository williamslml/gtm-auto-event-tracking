// Receta: de dónde se lee cada parámetro de un evento. La forma es común al servidor, al dashboard y al script.
import { isObj, isText, obj, type Json } from './guards.ts';

// Una fuente ({ source: 'dom', selector: … }). Sus demás campos los escribe la IA: son unknown hasta que se usan.
export interface Source extends Json {
  source: string;
}
export type Params = Record<string, Source>;
export const isSource = (x: unknown): x is Source => isObj(x) && isText(x.source);
export function toParams(x: unknown): Params {
  const from = obj(x),
    params: Params = {};
  for (const [name, source] of Object.entries(from)) if (isSource(source) && name !== '__proto__') params[name] = source;
  return params;
}

// Pasos posteriores del embudo: la memoria completa value/items/currency (nunca transaction_id).
export const LATER_STEPS = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/;
export const fromMemory = (event: string, field: string): boolean => LATER_STEPS.test(event) && field !== 'transaction_id';

// Lo que hay dentro de una lista: una receta por fila (rows) o una por elemento escrito (array).
export const rowOf = (v: Source): Params => toParams(v.of);
export const itemsOf = (v: Source): Params[] => (Array.isArray(v.of) ? v.of.map(toParams) : []);
