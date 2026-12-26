// El recorrido completo con el código real: visitante → Worker → IA simulada → dashboard → dataLayer.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { launch, site, close, page, evt } from './helpers/browser.js';
import { worker, button, TOKEN } from './helpers/worker.js';

after(close);
const ms = (s, t) => s.page.waitForTimeout(t);
// Espera a que se cumpla una condición, sin plazo fijo: para lo que el dashboard guarda en el Worker.
const until = async (f, what, max = 5000) => { for (const end = Date.now() + max; Date.now() < end;) { if (await f()) return; await new Promise(r => setTimeout(r, 25)); } assert.fail('no ocurrió a tiempo: ' + what); };
const config = async w => (await w.api('config')).body;
const pass = async (w, req, res, body) => {
  const r = await w.fetch(req.url, { method: req.method, headers: { 'content-type': req.headers['content-type'] || 'text/plain', 'x-admin-token': req.headers['x-admin-token'] || '' }, body: req.method === 'GET' ? undefined : body });
  res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'text/plain' }).end(Buffer.from(await r.arrayBuffer()));
};

test('un clic nuevo se detecta, la IA lo propone, se aprueba y desde ahí llega al dataLayer', async () => {
  const w = await worker({ ai: i => i.element.tag === 'button' ? { event: 'button_click', confidence: 1, params: { option: { source: 'element' } } } : { event: 'ignore', confidence: 1, params: {} } });
  const s = await site({ pages: { '/': page('<button id="b">Ver planes</button>') }, backend: { recipes: (q, r) => { pass(w, q, r); }, collect: (q, r, b) => { pass(w, q, r, b); return true; } } });
  try {
    await s.go(); await s.page.click('#b'); assert.deepEqual(await s.dl(), []); await ms(s, 2700); await s.flush(); await ms(s, 300);
    await w.cron(); const e = await w.one("select * from elements where kind='button'"); assert.equal(e.status, 'proposed');
    await s.go(); await s.page.click('#b'); assert.deepEqual(await s.dl(), [], 'una propuesta no se envía');
    assert.equal((await w.api('status', { method: 'POST', body: { fp: e.fp, status: 'approved' } })).status, 200); assert.equal((await w.el(e.fp)).status, 'approved');
    await s.go(); await s.page.click('#b'); assert.deepEqual(await s.dl(), evt('button_click', { option: 'Ver planes', section: 'home', sub_section: 'contenido' })); await s.flush(); await ms(s, 300);
    assert.equal((await w.one('select sum(fires) n from stats where fp=?', e.fp)).n, 1); assert.deepEqual(s.errors, []);
  } finally { await s.stop(); await w.stop(); }
});

// El dashboard real contra el Worker real.
async function dashboard(w, f) {
  const srv = await new Promise(r => {
    const x = createServer(async (q, a) => {
      let b = ''; for await (const c of q) b += c;
      if (q.url.startsWith('/api/')) return pass(w, q, a, b);
      a.setHeader('content-type', 'text/html').end(await readFile(new URL('../public/dashboard.html', import.meta.url)));
    }).listen(0, '127.0.0.1', () => r(x));
  });
  const ctx = await (await launch()).newContext(), pg = await ctx.newPage(), errors = []; pg.on('pageerror', e => errors.push(e.message));
  await ctx.addInitScript(t => localStorage.setItem('argoz_tok', t), TOKEN);
  try { await pg.goto(`http://127.0.0.1:${srv.address().port}/dashboard?site=demo`); await pg.waitForSelector('#nav button', { state: 'attached' }); await f(pg); assert.deepEqual(errors, []); } finally { await ctx.close(); srv.closeAllConnections(); srv.close(); }
}
const open = async (pg, v) => { await pg.click(`#nav button[onclick="go('${v}')"]`); await pg.waitForTimeout(250); };

test('datos maliciosos en /collect se muestran como texto en el dashboard, nunca se ejecutan', async () => {
  const x = `"><img src=x onerror="window.xss=1"><script>window.xss=1</script>'-(window.xss=1)-'`;
  const w = await worker({ ai: () => ({ event: 'button_click', section: x, reason: x, confidence: 1, params: { option: { source: 'const', value: x } } }) });
  try {
    await w.collect({
      items: ['aa1', 'aa2'].map((fp, i) => ({ fp, ctx: button(x + i, { path: '/' + x, title: x, heading: x, view: [{ t: x, fs: 9 }], group: { count: 3, options: [x] } }), outcome: { url: x, added: [{ role: x, text: x }] } })),
      vals: { aa1: { option: [x] } }, dl: [{ n: x.slice(0, 50), k: [x] }], inv: { jsonld: [x], meta: [x] }, pres: [{ path: x, seen: ['aa1'], miss: ['aa2'] }]
    }, { origin: 'https://tienda.test' });
    await w.cron(); await w.collect({ items: [{ fp: 'aa3', ctx: button('otro ' + x) }] });
    await dashboard(w, async pg => {
      for (const v of ['events', 'docs', 'pages', 'catalog', 'settings']) {
        await open(pg, v);
        if (v === 'events') { const n = await pg.locator('.it').count(); assert.ok(n >= 2); for (let i = 0; i < n; i++) { await pg.locator('.it').nth(i).click(); await pg.waitForTimeout(80); } }
        if (v === 'pages') assert.ok((await pg.textContent('#content')).includes('onerror'), 'el dato llegó al dashboard');
        assert.equal(await pg.evaluate(() => window.xss), undefined, v); assert.equal(await pg.locator('img[src="x"]').count(), 0, v);
      }
    });
  } finally { await w.stop(); }
});

test('cambiar un ajuste en el dashboard no pisa lo que otra persona guardó mientras tanto', async () => {
  const w = await worker();
  try {
    await w.collect({ items: [{ fp: 'aa1', ctx: button('Hola') }] });
    await dashboard(w, async pg => {
      await open(pg, 'settings'); await w.api('config', { method: 'PUT', body: { prefix: 'otra_' } });
      for (const [id, key] of [['#cstrict', 'consent_strict'], ['#auto', 'auto_approve']]) {
        await pg.evaluate(q => document.querySelector(q).click(), id); await until(async () => (await config(w))[key] === true, key);
        const c = (await w.api('config')).body; assert.equal(c[key], true); assert.equal(c.prefix, 'otra_');
      }
    });
  } finally { await w.stop(); }
});

test('los ajustes de duplicados e iframes se guardan desde el dashboard; un dominio mal escrito no', async () => {
  const w = await worker();
  try {
    await w.collect({ items: [{ fp: 'aa1', ctx: button('Hola') }] });
    await dashboard(w, async pg => {
      await open(pg, 'settings'); assert.equal(await pg.inputValue('#dup'), 'skip'); await pg.selectOption('#dup', 'adopt'); await until(async () => (await config(w)).duplicate_policy === 'adopt', 'duplicate_policy');
      await pg.fill('#frames', 'pagos'); await pg.click('button[onclick="saveFrames()"]'); await pg.waitForTimeout(300); assert.equal((await w.api('config')).body.allowed_frame_origins, undefined);
      await pg.fill('#frames', 'https://pagos.test/ruta\nhttps://www.test'); await pg.click('button[onclick="saveFrames()"]'); await until(async () => (await config(w)).allowed_frame_origins, 'allowed_frame_origins');
      const c = (await w.api('config')).body; assert.equal(c.duplicate_policy, 'adopt'); assert.deepEqual(c.allowed_frame_origins, ['https://pagos.test', 'https://www.test']); assert.equal(await pg.inputValue('#dup'), 'adopt');
    });
  } finally { await w.stop(); }
});

test('una receta activa que falla en el sitio llega al dashboard con una alternativa, y al elegirla vuelve a medir', async () => {
  const price = p => ({ currency: { source: 'const', value: 'CLP' }, value: p, items: { source: 'array', of: [{ item_name: { source: 'dom', selector: 'h1' } }] } });
  const w = await worker({ ai: i => i.problems ? { event: 'add_to_cart', confidence: 1, params: price({ source: 'dom', selector: '#nuevo', extract: 'number' }) } : { event: 'ignore' } });
  const s = await site({ pages: { '/': page('<h1>Mat Pro</h1><p id="nuevo">$24.990</p><button id="add">Agregar</button>') }, backend: { recipes: (q, r) => { pass(w, q, r); }, collect: (q, r, b) => { pass(w, q, r, b); return true; }, report: (q, r, b) => { pass(w, q, r, b); return true; } } });
  try {
    await s.go('/?argoz_debug=1'); const fp = await s.page.evaluate(() => window.argozFp(document.querySelector('#add')).fp);
    await w.approved(fp, button('Agregar'), { event: 'add_to_cart', kind: 'ecommerce', params: price({ source: 'dom', selector: '#viejo', extract: 'number' }) }); await w.kv.delete('r:demo');
    for (let i = 0; i < 3; i++) { await s.page.evaluate(() => sessionStorage.clear()); await s.go(); await s.page.click('#add'); await s.flush(); await ms(s, 300); assert.deepEqual(await s.dl(), []); }
    await w.cron();
    await dashboard(w, async pg => {
      await open(pg, 'events'); await pg.locator('.it').first().click(); const b = pg.locator('button:has-text("Usar la nueva")'); assert.equal(await b.count(), 1);
      await Promise.all([pg.waitForResponse(r => r.url().includes('/api/review')), b.click()]);
    });
    await s.page.evaluate(() => localStorage.clear()); await s.go(); await s.page.click('#add'); assert.equal((await s.dl())[0].ecommerce.value, 24990);
  } finally { await s.stop(); await w.stop(); }
});
