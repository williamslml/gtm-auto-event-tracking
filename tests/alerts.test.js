import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { Response } from 'miniflare';
import { worker, button } from './helpers/worker.js';

const URL_ = 'https://hooks.example.com/services/T0/B0/secreto';
const run = async (o, f) => {
  const w = await worker(o);
  try {
    await f(w);
  } finally {
    await w.stop();
  }
};
const save = (w, url = URL_, site) => w.api('webhook', { method: 'PUT', body: { url }, site });
const state = async (w, site) => (await w.api('webhook', { site })).body;
const GONE = { present_ever: 1, misses: 3, last_present: Date.parse('2026-12-18T10:00:00Z') };
// Un evento activo; con GONE, su elemento lleva tres visitas sin aparecer.
const event = (w, fp, cols = GONE, { name = 'purchase', path = '/checkout', site } = {}) =>
  w.approved(
    fp,
    button('Pagar ' + fp, { path }),
    { event: name, params: { [fp]: { source: 'element' } } },
    { ...cols, ...(site ? { site } : {}) }
  );
const set = (w, fp, sql) => w.db.prepare(`update elements set ${sql} where fp=?`).bind(fp).run();

describe('aviso cuando un evento cae', () => {
  test('avisa una vez, con el evento, la página, el motivo y el enlace al dashboard', () =>
    run({}, async w => {
      await event(w, 'a');
      await event(w, 'ok', {});
      await save(w);
      await w.cron();
      await w.cron();
      assert.deepEqual(w.hooks, [
        {
          url: URL_,
          text: 'Argoz: cayó un evento en demo\n• purchase en /checkout: El elemento ya no aparece en la página desde 2026-12-18\nRevisar: http://localhost/dashboard?site=demo#events'
        }
      ]);
    }));
  test('sin webhook no se envía nada, y un evento con problemas pero no caído tampoco avisa', () =>
    run({}, async w => {
      await event(w, 'a');
      await w.cron();
      assert.deepEqual(w.hooks, []);
      await set(w, 'a', 'misses=0');
      await w.collect({ unresolved: { a: 9 } });
      assert.equal((await w.api('health_events')).body.a.state, 'problemas');
      await save(w);
      await w.cron();
      assert.deepEqual(w.hooks, []);
    }));
  test('si se recupera y vuelve a caer avisa otra vez, pero no el mismo día', () =>
    run({}, async w => {
      await event(w, 'a');
      await save(w);
      await w.cron();
      await set(w, 'a', 'misses=0');
      await w.cron();
      await set(w, 'a', 'misses=3');
      await w.cron();
      assert.equal(w.hooks.length, 1, 'el mismo día no repite');
      await w.db
        .prepare("update ai_state set v=json_set(v,'$.sent.a',?) where k='hookstate:demo'")
        .bind(Date.now() - 2 * 864e5)
        .run();
      await w.cron();
      assert.equal(w.hooks.length, 1, 'mientras siga caído es la misma caída');
      await set(w, 'a', 'misses=0');
      await w.cron();
      await set(w, 'a', 'misses=3');
      await w.cron();
      assert.equal(w.hooks.length, 2);
    }));
  test('un rediseño que tira muchos eventos manda un solo mensaje', () =>
    run({}, async w => {
      for (const fp of ['a', 'b', 'c', 'd', 'e', 'f']) await event(w, fp);
      await save(w);
      await w.cron();
      await event(w, 'g');
      await w.cron();
      assert.equal(w.hooks.length, 1);
      assert.match(w.hooks[0].text, /^Argoz: cayeron 6 eventos a la vez en demo\. Puede ser un rediseño del sitio\./);
    }));
  test('si el servicio falla se reintenta en la siguiente pasada y el dashboard dice por qué', () => {
    let down = true;
    return run({ hook: () => (down ? new Response('', { status: 404 }) : null) }, async w => {
      await event(w, 'a');
      await save(w);
      await w.cron();
      assert.deepEqual(await state(w), { host: 'hooks.example.com', error: 'el servicio respondió 404' });
      down = false;
      await w.cron();
      await w.cron();
      assert.equal(w.hooks.length, 2);
      assert.equal((await state(w)).error, null);
    });
  });
  test('cada sitio avisa a su webhook, y un sitio que falla no calla a los demás', () =>
    run({ hook: (b, url) => (url.includes('uno') ? new Response('', { status: 500 }) : null) }, async w => {
      for (const site of ['uno', 'dos']) {
        await event(w, 'x' + site, GONE, { site });
        await save(w, 'https://hooks.example.com/' + site, site);
      }
      await w.cron();
      assert.deepEqual(w.hooks.map(h => h.url).sort(), ['https://hooks.example.com/dos', 'https://hooks.example.com/uno']);
      assert.equal((await state(w, 'dos')).error, null);
    }));
  test('una página con nombre malicioso no puede mencionar a nadie ni meter enlaces', () =>
    run({}, async w => {
      await event(w, 'a', GONE, { path: '/<!channel>&<https://malo.test|clic>' });
      await save(w);
      await w.cron();
      assert.ok(!w.hooks[0].text.includes('<'));
      await save(w, 'https://discord.com/api/webhooks/1/x');
      await w.cron();
      assert.deepEqual(w.hooks[1].allowed_mentions, { parse: [] });
      assert.match(w.hooks[1].content, /purchase/);
      assert.equal(w.hooks[1].text, undefined);
    }));
});

describe('ajuste del webhook', () => {
  test('la dirección se guarda cifrada y nunca se devuelve', () =>
    run({}, async w => {
      assert.deepEqual(await state(w), { host: null, error: null });
      assert.deepEqual((await save(w)).body, { host: 'hooks.example.com', error: null });
      const stored = JSON.stringify([await w.all('select * from ai_state'), await w.all('select * from sites')]);
      assert.ok(stored.includes('hook:demo') && !stored.includes('secreto'));
      for (const p of ['webhook', 'config', 'health']) assert.ok(!JSON.stringify((await w.api(p)).body).includes('secreto'), p);
      assert.ok(!JSON.stringify(await w.recipes()).includes('hooks.'));
    }));
  test('solo acepta direcciones https con un dominio público', () =>
    run({}, async w => {
      const bad = [
        'http://hooks.example.com/x',
        'https://127.0.0.1/x',
        'https://[::1]/x',
        'https://2130706433/x',
        'https://localhost/x',
        'https://servidor.internal/x',
        'https://hooks.example.com:8443/x',
        'https://u:p@hooks.example.com/x',
        'javascript:alert(1)',
        'texto',
        'https://hooks.example.com/' + 'x'.repeat(1000),
        null,
        undefined,
        { a: 1 }
      ];
      for (const url of bad) assert.equal((await w.api('webhook', { method: 'PUT', body: { url } })).status, 400, String(url));
      assert.equal((await state(w)).host, null);
      assert.equal((await w.api('webhook', { token: 'mala' })).status, 401);
    }));
  test('el mensaje de prueba llega, y al quitar la dirección se deja de avisar', () =>
    run({}, async w => {
      assert.equal((await w.api('webhook', { method: 'POST', body: {} })).status, 400, 'sin dirección');
      await save(w);
      assert.equal((await w.api('webhook', { method: 'POST', body: {} })).status, 200);
      assert.match(w.hooks[0].text, /mensaje de prueba de demo/);
      assert.deepEqual((await save(w, '')).body, { host: null, error: null });
      await event(w, 'a');
      await w.cron();
      assert.equal(w.hooks.length, 1);
      assert.deepEqual(await w.all("select k from ai_state where k like 'hook%'"), []);
    }));
  test('el mensaje de prueba dice por qué falla, sin mostrar la dirección', () =>
    run({ hook: () => new Response('', { status: 302, headers: { location: 'https://hooks.example.com/otra' } }) }, async w => {
      await save(w);
      const r = await w.api('webhook', { method: 'POST', body: {} });
      assert.deepEqual([r.status, r.body], [502, { error: 'No se pudo enviar: el servicio respondió 302' }]);
      assert.equal(w.hooks.length, 1, 'no sigue redirecciones');
    }));
  test('si cambia la clave de cifrado se pide guardar la dirección otra vez', () =>
    run({}, async w => {
      await save(w);
      await w.db.prepare("update ai_state set v='AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAA' where k='hook:demo'").run();
      assert.match((await state(w)).error, /vuelve a guardar la dirección/);
      assert.equal((await save(w)).body.host, 'hooks.example.com');
    }));
});
