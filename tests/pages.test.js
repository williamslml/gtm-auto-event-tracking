// Comodines de las reglas por página y de los dominios de prueba.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { match } from '../src/shared/page-rules.ts';

test('el comodín vale por cualquier texto, también vacío, y el resto es literal', () => {
  for (const [pattern, path, ok] of [
    ['/checkout', '/checkout', true],
    ['/checkout', '/checkout/pago', false],
    ['/checkout*', '/checkout', true],
    ['*/pago', '/checkout/pago', true],
    ['/a*b*c', '/a1b2c', true],
    ['/a*b*c', '/a1c2b', false],
    ['/ab*ba', '/aba', false],
    ['*', '', true],
    ['**', '/x', true],
    ['/a.b', '/axb', false],
    ['/p(1)+*', '/p(1)+2', true],
    ['', '/x', false]
  ])
    assert.equal(match(pattern, path), ok, `${pattern} ~ ${path}`);
});
test('da lo mismo que la expresión regular equivalente en combinaciones al azar', () => {
  const pick = (abc, n) =>
    Array.from({ length: Math.floor(Math.random() * n) }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
  for (let i = 0; i < 20000; i++) {
    const p = pick('ab*', 7),
      s = pick('ab', 9);
    assert.equal(match(p, s), new RegExp('^' + p.replace(/\*/g, '.*') + '$').test(s), `${p} ~ ${s}`);
  }
});
test('muchos comodines sobre una ruta larga responden al momento', () => {
  const t = performance.now();
  assert.equal(match('/' + '*a'.repeat(60) + '*b', '/' + 'a'.repeat(5000)), false);
  assert.ok(performance.now() - t < 200);
});
