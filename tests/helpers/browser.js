// Un sitio de prueba en un navegador real: sirve páginas pequeñas y public/argoz.js desde otro origen, como en producción.
import * as playwright from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { h36 } from './worker.js';

const file = f => readFile(new URL('../../public/' + f, import.meta.url), 'utf8');
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
export const CONFIG = {
  template: {
    standard: { event: 'atm_event', event_name: '{{event}}', event_data: '{{params}}' },
    custom: { event: 'atm_event', event_name: '{{event}}', event_data: '{{params}}' },
    ecommerce: { event: 'atm_ecommerce', event_name: '{{event}}', ecommerce: '{{ecommerce}}' }
  },
  clear_after: ['event_data', 'ecommerce'],
  source: 'argoz',
  templates: [],
  ignore: [],
  sections: {}
};
export const CLEAR = { event_data: null, ecommerce: null };
export const ecom = (event_name, ecommerce) => [{ event: 'atm_ecommerce', event_name, ecommerce }, CLEAR];
export const evt = (event_name, event_data = {}) => [
  { event: 'atm_event', event_name, event_data: { ...event_data, source: 'argoz' } },
  CLEAR
];
export const page = (body, head = '') =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Tienda</title>${head}</head><body>${body}</body></html>`;
export const routeFp = path => h36('route|' + path);
export const C = value => ({ source: 'const', value });

// Un solo navegador por archivo: se guarda la promesa para que las pruebas simultáneas no abran varios.
let launching;
export const launch = () => (launching ||= playwright[process.env.BROWSER || 'chromium'].launch()); // BROWSER: chromium, firefox o webkit
export const close = async () => {
  if (launching) await (await launching).close();
};
const listen = h =>
  new Promise(r => {
    const s = createServer(h).listen(0, '127.0.0.1', () => r(s));
  });
const url = s => 'http://127.0.0.1:' + s.address().port;
const read = req =>
  new Promise(r => {
    let b = '';
    req.on('data', d => (b += d)).on('end', () => r(b));
  });

// pages: { '/ruta': html }. api: { 'POST /ruta': (req, res, body) => … }. attrs: atributos del <script>. backend: sustituye al simulado.
export async function site({
  pages = {},
  api = {},
  recipes = {},
  config = {},
  attrs = '',
  context = {},
  init,
  headers = {},
  scripts = 1,
  backend = {},
  saturated = []
} = {}) {
  const browser = await launch(),
    s = {
      sent: [],
      reports: [],
      errors: [],
      recipes: { ...recipes },
      config: { ...CONFIG, ...config },
      hits: { recipes: 0, collect: 0 },
      backend
    };
  const back = await listen(async (req, res) => {
    const p = req.url.split('?')[0];
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', '*');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (p === '/argoz.js' || p === '/argoz-debug.js') return res.setHeader('content-type', 'text/javascript').end(await file(p.slice(1)));
    if (p === '/recipes') {
      s.hits.recipes++;
      if (s.backend.recipes) return s.backend.recipes(req, res);
      return res.setHeader('content-type', 'application/json').end(JSON.stringify({ recipes: s.recipes, saturated, config: s.config }));
    }
    if (p === '/report') {
      const b = await read(req);
      if (s.backend.report && s.backend.report(req, res, b)) return;
      s.reports.push(JSON.parse(b));
      return res.writeHead(204).end();
    }
    if (p === '/collect') {
      const b = await read(req);
      s.hits.collect++;
      if (s.backend.collect && s.backend.collect(req, res, b)) return;
      s.sent.push(JSON.parse(b));
      return res.writeHead(204).end();
    }
    res.writeHead(404).end();
  });
  s.back = url(back);
  const tag = `<script src="${s.back}/argoz.js" data-site="demo" ${attrs}></script>`.repeat(scripts);
  const front = await listen(async (req, res) => {
    const p = req.url.split('?')[0],
      h = api[req.method + ' ' + p];
    for (const k in headers) res.setHeader(k, headers[k].replaceAll('BACK', s.back));
    if (h) return h(req, res, await read(req));
    const html = pages[p];
    if (html === undefined) return res.writeHead(404).end();
    res.setHeader('content-type', 'text/html').end(html.replace('</head>', tag + '</head>'));
  });
  s.url = url(front);
  s.context = await browser.newContext({ userAgent: UA, ...context });
  if (init) await s.context.addInitScript(init);
  s.watch = pg => {
    pg.on('pageerror', e => s.errors.push('error: ' + e.message));
    pg.on('console', m => m.type() === 'error' && s.errors.push(m.text()));
    return pg;
  };
  s.page = s.watch(await s.context.newPage());
  // Espera a que las recetas lleguen y se procese la página (300 ms de margen del script + carga).
  s.go = async (path = '/', { wait = 600, page: pg = s.page, ...o } = {}) => {
    const before = s.hits.recipes;
    await pg.goto(s.url + path, o);
    for (let i = 0; i < 100 && s.hits.recipes === before; i++) await pg.waitForTimeout(20);
    await pg.waitForTimeout(wait);
    return s;
  };
  s.dl = (pg = s.page) => pg.evaluate(() => JSON.parse(JSON.stringify(window.dataLayer)));
  s.events = async pg => (await s.dl(pg)).filter(x => x.event).map(x => x.event_name || x.event);
  s.flush = async (pg = s.page) => {
    await pg.evaluate(() => window.argozFlush());
    await pg.waitForTimeout(150);
    return s.sent;
  };
  // Asigna una receta a un elemento usando la huella que calcula el propio script (modo de depuración, en un contexto aparte).
  s.learn = async (path, sel, recipe) => {
    const c = await browser.newContext({ userAgent: UA }),
      pg = await c.newPage();
    await pg.goto(s.url + path + (path.includes('?') ? '&' : '?') + 'argoz_debug=1');
    const fp = await pg
      .locator(sel)
      .first()
      .evaluate(el => window.argozFp(el).fp);
    await c.close();
    s.sent.length = 0;
    s.recipes[fp] = { out: recipe.event, kind: 'custom', params: {}, act: 1, ...recipe };
    return fp;
  };
  s.route = (path, recipe) => {
    s.recipes[routeFp(path)] = { out: recipe.event, kind: 'custom', params: {}, ...recipe };
    return routeFp(path);
  };
  s.resolve = (spec, sel) => s.page.evaluate(([sp, q]) => window.argozResolve(sp, q && document.querySelector(q)), [spec, sel]);
  s.stop = async () => {
    await s.context.close();
    for (const x of [front, back]) {
      x.closeAllConnections();
      x.close();
    }
  };
  return s;
}
