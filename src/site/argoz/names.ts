// Qué es cada parámetro o clave según su nombre.
// Qué guarda el sitio en almacenamiento: SOLO nombres de claves y la forma del JSON (claves y tipos), nunca valores.
export const sensitiveName = /token|session|auth|pass|secret|jwt|card|cvv|email|phone|user|login|csrf|key$/i;
// Identificadores (GA4): un número largo es un id, no un teléfono, salvo que la página lo muestre como teléfono o venga escrito como tal
// (con +, espacios o paréntesis). Si lo leído lleva un dato personal, no hay id.
export const idKeys = /^(transaction_id|item_id|item_list_id|promotion_id|location_id)$/;
// Tipos y cordura por nombre de parámetro: los numéricos salen como número; un nombre sin letras ni dígitos ("$", "×") se descarta.
export const numericParams = /^(value|price|quantity|discount|tax|shipping|index|percent|depth|.*_(value|price|amount|count|qty|percent))$/,
  nameParams = /^(item_name|item_id|item_brand|item_category\d?|item_variant|.*_(name|title|id))$/;
// Obligatorios GA4 por evento de ecommerce (igual que src/catalog/standard.ts).
const SALE = ['currency', 'value', 'items'];
export const requiredParams: Record<string, string[] | undefined> = {
  purchase: ['transaction_id', ...SALE],
  refund: ['transaction_id', ...SALE],
  add_to_cart: SALE,
  remove_from_cart: SALE,
  add_to_wishlist: SALE,
  remove_from_wishlist: SALE,
  view_item: SALE,
  view_cart: SALE,
  begin_checkout: SALE,
  add_shipping_info: SALE,
  add_payment_info: SALE,
  view_item_list: ['items'],
  select_item: ['items']
};
export const laterSteps = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/,
  trackingKeys = /^(argoz_|utm_|gclid|fbclid|gbraid|wbraid|msclkid|_gl)/;
