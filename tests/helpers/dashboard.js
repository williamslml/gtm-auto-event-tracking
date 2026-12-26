// El dashboard real (los archivos de public/) en un navegador real: contra el Worker o en modo demo.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { launch } from './browser.js';
import { TOKEN } from './worker.js';

const TYPES = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json'
};

// Reenvía una petición al Worker de la prueba y devuelve su respuesta.
export async function pass(w, req, res, body) {
  const headers = {
    'content-type': req.headers['content-type'] || 'text/plain',
    'x-admin-token': req.headers['x-admin-token'] || ''
  };
  try {
    const r = await w.fetch(req.url, { method: req.method, headers, body: req.method === 'GET' ? undefined : body });
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'text/plain' });
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    // La página envía su último paquete al cerrarse, cuando el Worker de la prueba ya se detuvo: se responde sin él.
    // Un fallo a mitad de prueba no pasa inadvertido: faltaría el dato que la prueba comprueba después.
    if (!res.headersSent) res.writeHead(502);
    res.end();
  }
}

// Sirve public/ como los assets del Worker: /dashboard es dashboard.html y el resto, el archivo con ese nombre.
// Las llamadas a /api/ van al Worker `w`; sin Worker (modo demo) no hay API.
async function serve(w) {
  const handler = async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const path = req.url.split('?')[0];
    if (path.startsWith('/api/')) {
      if (w) return pass(w, req, res, body);
      return res.writeHead(404).end();
    }
    const name = path === '/dashboard' ? 'dashboard.html' : path.slice(1);
    if (!/^[\w-]+\.(html|css|js|json)$/.test(name)) return res.writeHead(404).end();
    try {
      const content = await readFile(new URL('../../public/' + name, import.meta.url));
      res.setHeader('content-type', TYPES[name.split('.').pop()]);
      res.end(content);
    } catch (e) {
      res.writeHead(404).end();
    }
  };
  return new Promise(ready => {
    const server = createServer(handler).listen(0, '127.0.0.1', () => ready(server));
  });
}

// Abre `path` en una página nueva, ejecuta `f(pg, { requests })` y comprueba que no hubo errores de script ni de consola.
// `requests` son las rutas que la página pidió, en orden.
async function open(w, path, f, { init, fixedTime, viewport } = {}) {
  const server = await serve(w);
  const browser = await launch();
  const ctx = await browser.newContext({ locale: 'es-ES', timezoneId: 'UTC', ...(viewport ? { viewport } : {}) });
  // Las tipografías se piden a otro dominio: en las pruebas se responden vacías, sin salir a la red.
  await ctx.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.fulfill({ contentType: 'text/css', body: '' }));
  const pg = await ctx.newPage();
  const errors = [];
  const requests = [];
  pg.on('request', r => requests.push(new URL(r.url()).pathname));
  pg.on('pageerror', e => errors.push('error: ' + e.message));
  pg.on('console', m => {
    if (m.type() === 'error') errors.push('consola: ' + m.text());
  });
  if (init) await init(ctx);
  if (fixedTime) await pg.clock.setFixedTime(fixedTime);
  try {
    await pg.goto(`http://127.0.0.1:${server.address().port}${path}`);
    await pg.waitForSelector('#nav button', { state: 'attached' });
    await f(pg, { requests });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
    server.closeAllConnections();
    server.close();
  }
}

// El dashboard contra el Worker real `w`, con la clave ya guardada.
export function dashboard(w, f) {
  const init = ctx => ctx.addInitScript(t => localStorage.setItem('argoz_tok', t), TOKEN);
  return open(w, '/dashboard?site=demo', f, { init });
}

// El dashboard en modo demo (public/dashboard-demo.js y public/demo-data.json): sin Worker, sin base y sin IA.
// La hora queda fija para que las fechas y los "hace 2 min" no cambien entre ejecuciones.
export const DEMO_TIME = new Date('2026-12-20T12:00:00Z');
// `rest` es lo que sigue en la dirección ('&site=tienda-test', '#settings'); `viewport`, el tamaño de la ventana.
export function demo(f, { rest = '', viewport } = {}) {
  return open(null, '/dashboard?demo=1' + rest, f, { fixedTime: DEMO_TIME, viewport });
}

// Pulsa una vista del menú lateral y espera a que quede marcada.
export async function go(pg, view) {
  await pg.click(`#nav button[onclick="go('${view}')"]`);
  await pg.waitForSelector(`#nav button.on[onclick="go('${view}')"]`);
}

// El texto que ve una persona en la página, igual en los tres navegadores: los nodos de texto visibles, en orden,
// sin las opciones de los desplegables (cada navegador las cuenta distinto) y sin el puerto del servidor de la prueba.
export async function visibleText(pg) {
  const parts = await pg.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const el = node.parentElement;
      const text = node.nodeValue.trim();
      if (!text) continue;
      if (el.closest('select, script, style')) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      out.push(text);
    }
    return out;
  });
  return parts
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/127\.0\.0\.1:\d+/g, '127.0.0.1');
}
