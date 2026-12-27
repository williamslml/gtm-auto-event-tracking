// El dashboard real (los archivos de public/) en un navegador real: contra el Worker o en modo demo.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { launch } from './browser.js';

const TYPES = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json',
  webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml',
  png: 'image/png'
};

// Reenvía una petición al Worker de la prueba y devuelve su respuesta.
export async function pass(w, req, res, body) {
  const headers = { 'content-type': req.headers['content-type'] || 'text/plain' };
  for (const h of ['cookie', 'origin', 'sec-fetch-site', 'user-agent']) if (req.headers[h]) headers[h] = req.headers[h];
  try {
    const r = await w.mf.dispatchFetch(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' ? undefined : body
    });
    const set = r.headers.get('set-cookie');
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'text/plain', ...(set ? { 'set-cookie': set } : {}) });
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    // La página envía su último paquete al cerrarse, cuando el Worker de la prueba ya se detuvo: se responde sin él.
    // Un fallo a mitad de prueba no pasa inadvertido: faltaría el dato que la prueba comprueba después.
    if (!res.headersSent) res.writeHead(502);
    res.end();
  }
}

// Las cabeceras de public/_headers para el dashboard: las pruebas lo abren con la misma política de seguridad que en Cloudflare.
const HEADERS = Object.fromEntries(
  (await readFile(new URL('../../public/_headers', import.meta.url), 'utf8'))
    .split(/\r?\n/)
    .filter(line => /^ {2}\S/.test(line))
    .map(line => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()])
);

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
    if (!/^(app\/)?[\w-]+\.(html|css|js|json|webmanifest|svg|png)$/.test(name)) return res.writeHead(404).end();
    try {
      const content = await readFile(new URL('../../public/' + name, import.meta.url));
      if (path.startsWith('/dashboard')) for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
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
// `host`: las llaves de acceso piden un nombre, no una IP. `ready` es lo que se espera al abrir; `allow`, los errores de consola previstos.
export async function open(w, path, f, { init, fixedTime, viewport, ready = '#nav button', allow, host = '127.0.0.1' } = {}) {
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
    if (m.type() === 'error' && !(allow && allow.test(m.text()))) errors.push('consola: ' + m.text());
  });
  if (init) await init(ctx, pg);
  if (fixedTime) await pg.clock.setFixedTime(fixedTime);
  try {
    await pg.goto(`http://${host}:${server.address().port}${path}`);
    await pg.waitForSelector(ready, { state: 'attached' });
    await f(pg, { requests });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
    server.closeAllConnections();
    server.close();
  }
}

// El dashboard cuando la API responde siempre `status` (0: no hay conexión). Devuelve lo que se ve y los avisos del navegador.
export async function refused(status) {
  const server = await serve(null);
  const ctx = await (await launch()).newContext();
  const pg = await ctx.newPage();
  const dialogs = [];
  const errors = [];
  pg.on('dialog', d => {
    dialogs.push(d.message());
    d.accept('equivocada');
  });
  pg.on('pageerror', e => errors.push(e.message));
  await ctx.route('**/api/**', route => (status ? route.fulfill({ status, json: { error: 'x' } }) : route.abort()));
  try {
    await pg.goto(`http://127.0.0.1:${server.address().port}/dashboard`);
    await pg.locator('#content [role=alert]').waitFor({ state: 'attached' });
    const text = await pg.innerText('#content');
    return { text, dialogs, errors };
  } finally {
    await ctx.close();
    server.closeAllConnections();
    server.close();
  }
}

// El dashboard contra el Worker real `w`, con la propietaria ya dentro y los primeros pasos terminados.
export async function dashboard(w, f, options = {}) {
  const now = Date.now(),
    token = 'sesion-de-prueba';
  await w.fetch('/api/auth/state'); // crea la base
  const h = createHash('sha256').update(token).digest('base64url');
  await w.db.batch([
    w.db.prepare("insert or ignore into users(id,name,role,created_at) values('ana','Ana','owner',?)").bind(now),
    w.db.prepare("insert or ignore into credentials(id,user_id,name,created_at,used_at) values('c1','ana','Windows',?,?)").bind(now, now),
    w.db.prepare("insert or replace into sessions values(?,'ana',?,?,?,?)").bind(h, now, now, now, now + 864e5)
  ]);
  w.session = 'argoz=' + token;
  const init = async ctx => {
    await ctx.addCookies([{ name: 'argoz', value: token, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Strict' }]);
    await ctx.addInitScript(() => localStorage.setItem('argoz_guide', 'done'));
  };
  return open(w, '/dashboard?site=demo', f, { init, ...options });
}

// El dashboard en modo demo (src/site/dashboard/api/demo.ts y public/demo-data.json): sin Worker, sin base y sin IA.
// La hora queda fija para que las fechas y los "hace 2 min" no cambien entre ejecuciones.
export const DEMO_TIME = new Date('2026-12-20T12:00:00Z');
// `rest` es lo que sigue en la dirección ('&site=tienda-test', '#settings'); `viewport`, el tamaño de la ventana.
export function demo(f, { rest = '', viewport, allow } = {}) {
  // Con los datos ya en pantalla: sin esperarlos, lo primero que mira la prueba puede no estar todavía.
  return open(null, '/dashboard?demo=1' + rest, f, { fixedTime: DEMO_TIME, viewport, allow, ready: '#content[aria-busy=false]' });
}

// Pulsa una vista del menú lateral y espera a que quede marcada y con los datos del sitio ya puestos.
export async function go(pg, view) {
  await pg.click(`#nav button[data-view=${view}]`);
  await pg.waitForSelector(`#nav button.on[data-view=${view}]`);
  await pg.waitForSelector('#content[aria-busy=false]');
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
