import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogFor, enforce, validateCustom } from '../src/catalog/catalog.ts';
import { STD_EVENTS } from '../src/catalog/standard.ts';
import { match, flag, anyPath } from '../src/shared/page-rules.ts';

test('el catálogo quita lo que no pertenece al evento y fija section y sub_section', () => {
  const cat = catalogFor({});
  assert.deepEqual(
    enforce('button_click', { option: { source: 'element' }, email: { source: 'dom' }, section: { source: 'const', value: 'x' } }, cat),
    { option: { source: 'element' }, section: { source: 'section' }, sub_section: { source: 'zone' } }
  );
  assert.deepEqual(
    enforce('view_item_list', { items: { source: 'rows', of: { item_name: { source: 'item' }, telefono: { source: 'item' } } } }, cat).items
      .of,
    { item_name: { source: 'item' } }
  );
});

test('un evento fuera del catálogo no existe, ni aunque se llame como una propiedad de Object', () => {
  const cat = catalogFor({});
  for (const e of ['inventado', 'constructor', 'toString', '__proto__']) assert.ok(!cat.events[e], e);
});

test('el catálogo propio suma eventos, respeta el ecommerce y desactiva solo lo permitido', () => {
  const cat = catalogFor({
    catalog: {
      events: { reserva: { params: ['plan'], conversion: true }, purchase: { params: ['plan'] } },
      params: { plan: { type: 'text', values: ['a', 'b'] } },
      disabled: ['scroll', 'purchase']
    }
  });
  assert.equal(cat.events.reserva.conversion, true);
  assert.ok(!cat.events.scroll);
  assert.deepEqual(cat.events.purchase.params, STD_EVENTS.purchase.params);
  assert.equal(enforce('reserva', { plan: { source: 'const', value: 'z' } }, cat).plan, undefined);
});

test('validateCustom rechaza nombres inválidos, datos del usuario y cambios al ecommerce', () => {
  assert.equal(validateCustom({ events: { 'Mi Evento': {} } }).length, 1);
  assert.equal(validateCustom({ events: { x: { params: ['user_id'] } } }).length, 1);
  assert.equal(validateCustom({ events: { purchase: { params: ['section'] } }, disabled: ['purchase'] }).length, 2);
  assert.deepEqual(validateCustom({ events: { x: { params: ['section'] } } }), []);
  assert.equal(validateCustom(null).length, 1);
});

test('las reglas por página aceptan comodines y no interpretan el resto como expresión regular', () => {
  assert.ok(match('/checkout*', '/checkout/pago'));
  assert.ok(!match('/checkout', '/checkout/pago'));
  assert.ok(!match('/a.b', '/axb'));
  assert.ok(flag([{ pattern: '/x*', ignore: true }], '/x/1', 'ignore'));
  assert.ok(!flag([{ pattern: '/x*', ignore: true }], '/x/1', 'watch'));
  assert.ok(anyPath([{ pattern: '/x*', watch: true }], ['/a', '/x'], 'watch'));
});
