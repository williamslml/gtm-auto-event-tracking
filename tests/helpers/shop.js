// Piezas de tienda que repiten varias pruebas.
export const product = `<h1>Mat Pro</h1><p id="price">$24.990</p><input id="qty" type="number" value="1"><button id="add">Agregar al carrito</button>`;
const C = value => ({ source: 'const', value });
export const num = selector => ({ source: 'dom', selector, extract: 'number' });
export const item = {
  item_name: { source: 'dom', selector: 'h1' },
  price: num('#price'),
  quantity: { source: 'dom', selector: '#qty', attr: 'value', type: 'number' }
};
export const ecommerce = (event, params = {}) => ({
  event,
  kind: 'ecommerce',
  params: { currency: C('CLP'), value: num('#price'), items: { source: 'array', of: [item] }, ...params }
});
export const total = {
  currency: C('CLP'),
  value: num('#total'),
  items: { source: 'array', of: [{ item_name: { source: 'dom', selector: '.line' }, price: num('#total') }] }
};
export const purchase = {
  event: 'purchase',
  kind: 'ecommerce',
  confirm: { from: true },
  params: { transaction_id: { source: 'dom', selector: '#order' }, ...total }
};
export const thanks = (id, t = '$24.990') =>
  `<h1>Gracias por tu compra</h1><p>Pedido <b id="order">${id}</b></p><p class="line">Mat Pro</p><p id="total">${t}</p>`;
