// Lo que sale del sitio, byte a byte: el contenido y el orden del dataLayer y de los paquetes a /collect en una visita completa.
// Se compara con tests/fixtures/packets.json. Si cambia a propósito: PACKETS_WRITE=1 node --test tests/script-packets.test.js
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { C, close, page, site } from './helpers/browser.js';
import { ecommerce, purchase, thanks } from './helpers/shop.js';

after(close);
const FILE = new URL('./fixtures/packets.json', import.meta.url);
const card = (name, price) =>
  `<article class="card"><h3>${name}</h3><p class="p">${price}</p><a href="/producto/${name.toLowerCase()}">Ver</a><button class="buy">Agregar</button></article>`;
const HOME = page(
  `<header><nav><a id="cat" href="#catalogo">Catálogo</a><a id="wa" href="https://wa.me/51999888777">WhatsApp</a></nav></header>
  <main><h1>Mat Pro</h1><p id="price">$24.990</p><input id="qty" type="number" value="1">
  <div class="tallas"><button data-size="s">S</button><button data-size="m">M</button><button data-size="l">L</button></div>
  <button id="add">Agregar al carrito</button>
  <section class="lista"><h2>También te puede gustar</h2>${card('Bloque', '$9.990')}${card('Cinta', '$4.990')}${card('Bolso', '$14.990')}</section>
  <form id="news" onsubmit="event.preventDefault();document.getElementById('ok').textContent='Gracias, te escribiremos pronto'"><input name="correo" type="email"><button>Suscribirme</button></form><p id="ok"></p>
  <button id="spa" onclick="history.pushState({},'','/gracias?order=1234');document.querySelector('main').innerHTML=window.THANKS">Pagar</button></main>`,
  `<style>body{font:16px/20px monospace;margin:0}button,input{font:14px monospace;background:#eee}</style><script type="application/ld+json">{"@type":"Product","name":"Mat Pro","offers":{"priceCurrency":"CLP"}}</script><script>window.THANKS=${JSON.stringify(thanks('A-100'))}</script>`
);
// Lo que depende del equipo o del azar: la sesión, el puerto y las medidas en pantalla (cada sistema tiene sus letras).
const steady = (key, value) =>
  key === 'sid'
    ? '(sesión)'
    : key === 'vis' && value
      ? { ...value, w: 0, h: 0, y: 0 }
      : typeof value === 'string'
        ? value.replace(/127\.0\.0\.1:\d+/g, '(sitio)')
        : value;

// El script envía cada pocos segundos: cuántos paquetes salen depende de lo rápido que vaya el equipo. Se unen en el orden de llegada;
// las claves de cada paquete y de cada elemento conservan su orden.
function joined(packets) {
  const all = {};
  for (const p of packets)
    for (const [k, v] of Object.entries(p)) {
      if (k === 'items')
        for (const { fp, ctx, outcome } of v) {
          const o = ((all.items ||= {})[fp] ||= {});
          if (ctx) o.ctx = ctx;
          if (outcome) o.outcome = outcome;
        }
      else if (Array.isArray(v)) (all[k] ||= []).push(...v);
      else if (['fires', 'unresolved', 'covered'].includes(k)) for (const fp in v) (all[k] ||= {})[fp] = (all[k][fp] || 0) + v[fp];
      else all[k] = v && typeof v === 'object' ? { ...all[k], ...v } : v;
    }
  return all;
}

test('una visita completa deja el mismo dataLayer y los mismos paquetes', { timeout: 60_000 }, async () => {
  const s = await site({ pages: { '/': HOME, '/gracias': HOME } });
  try {
    await s.learn('/', '#add', ecommerce('add_to_cart'));
    await s.learn('/', '.tallas button', { event: 'select_size', params: { size: { source: 'element' }, zone: C('ficha') } });
    s.route('/gracias', purchase);
    await s.go('/');
    const click = async sel => {
      await s.page.locator(sel).first().click();
      await s.page.waitForTimeout(1200); // el script mira qué pasó tras cada acción antes de darla por vista
    };
    for (const sel of ['.tallas button', '#add', '.card .buy', '#cat']) await click(sel);
    await s.page.fill('[name=correo]', 'ana@correo.test');
    await click('#news button');
    await click('#spa');
    await s.flush();
    const got = JSON.stringify({ dataLayer: await s.dl(), sent: joined(s.sent), reports: s.reports, errors: s.errors }, steady, 1) + '\n';
    if (process.env.PACKETS_WRITE) await writeFile(FILE, got);
    if (process.env.PACKETS_OUT) await writeFile(process.env.PACKETS_OUT, got);
    assert.equal(got, (await readFile(FILE, 'utf8')).replace(/\r\n/g, '\n'));
    assert.ok(!got.includes('ana@correo.test'));
  } finally {
    await s.stop();
  }
});
