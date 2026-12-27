import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { Response } from 'miniflare';
import { worker, button } from './helpers/worker.js';
import { PROVIDERS } from '../src/ai/providers.ts';

const KEY = 'clave-secreta-123';
const answer = { event: 'button_click', params: { option: { source: 'element' } }, confidence: 1, reason: 'prueba' };
const run = async (o, f) => {
  const w = await worker(o);
  try {
    await f(w);
  } finally {
    await w.stop();
  }
};
const put = (w, body) => w.api('ai', { method: 'PUT', body });
const status = async w => (await w.api('ai')).body;
const analyze = async (w, fp = 'a', text = 'Ver planes') => {
  await w.api('config', { method: 'PUT', body: { double_check: false } });
  await w.collect({ items: [{ fp, ctx: button(text) }] });
  return (await w.api('classify', { method: 'POST', body: {} })).body;
};
const event = async (w, fp = 'a') =>
  (await w.one('select r.event from recipes r join elements e on e.recipe_id=r.id where e.fp=?', fp))?.event;
const error = async w => (await w.one("select v from ai_state where k='error'"))?.v;
// Un proveedor simulado: lista de modelos y respuesta, en el formato de cada uno.
const fake = (models, reply) => (url, body) => {
  if (/\/key$/.test(url)) return Response.json({ data: {} });
  if (!body) return Response.json({ data: models.map(id => ({ id })) });
  if (reply) return reply(body, url);
  const text = JSON.stringify(answer);
  return url.endsWith('/messages')
    ? Response.json({
        stop_reason: 'end_turn',
        content: [
          { type: 'thinking', thinking: '' },
          { type: 'text', text }
        ]
      })
    : Response.json({ choices: [{ finish_reason: 'stop', message: { content: text } }] });
};
const connected = w =>
  w.db.batch(
    [
      ['cg:tokens', 'x'],
      ['cg:model', 'luna-1']
    ].map(([k, v]) => w.db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind(k, v))
  );

describe('proveedores de IA con clave', () => {
  for (const [id, p] of Object.entries(PROVIDERS)) {
    const base = p.url || 'https://ia.ejemplo.com/v1',
      model = p.model || 'modelo-1';
    test(`${p.name}: guarda la clave, elige el modelo y clasifica`, () =>
      run({ net: fake([model, 'text-embedding-9']) }, async w => {
        const saved = await put(w, { provider: id, key: KEY, url: base + '/' });
        assert.equal(saved.status, 200, JSON.stringify(saved.body));
        assert.deepEqual(
          saved.body.models.map(m => m.id),
          [model],
          'solo modelos de texto'
        );
        await put(w, { model });
        assert.deepEqual([(await status(w)).active, (await status(w)).model], ['key', model]);
        await analyze(w);
        assert.equal(await event(w), 'button_click');
        const call = w.net.at(-1);
        assert.equal(call.url, base + (p.format === 'anthropic' ? '/messages' : '/chat/completions'));
        assert.equal(call.body.model, model);
        if (p.format === 'anthropic') {
          assert.deepEqual([call.headers['x-api-key'], call.headers['anthropic-version']], [KEY, '2026-10-21']);
          assert.equal(call.headers.authorization, undefined);
          assert.deepEqual(call.body.system[0].cache_control, { type: 'ephemeral' });
          assert.ok(call.body.max_tokens > 0);
          for (const k of ['temperature', 'top_p', 'response_format']) assert.ok(!(k in call.body), k);
        } else {
          assert.equal(call.headers.authorization, 'Bearer ' + KEY);
          assert.equal(call.body.messages[0].role, 'system');
          assert.deepEqual(call.body.response_format, p.json ? { type: 'json_object' } : undefined);
        }
      }));
  }
  test('POST prueba la clave con un botón de ejemplo aunque ChatGPT vaya primero, y no guarda nada', () =>
    run({ net: fake([PROVIDERS.openai.model]) }, async w => {
      const probe = () => w.api('ai', { method: 'POST', body: {} });
      assert.equal((await probe()).status, 502, 'sin clave no hay nada que probar');
      assert.equal(w.net.length, 0);
      assert.equal((await put(w, { provider: 'openai', key: KEY })).body.model, PROVIDERS.openai.model, 'el modelo se elige solo');
      await connected(w);
      assert.deepEqual((await probe()).body, { text: 'Solicitar presupuesto', event: 'button_click' });
      assert.match(w.net.at(-1).body.messages[1].content, /Solicitar presupuesto/);
      assert.deepEqual(await w.all('select * from recipes'), []);
      assert.equal((await w.api('ai', { method: 'POST', body: {}, token: 'mala' })).status, 401);
    }));
  test('una clave que se reconoce por su comienzo va a su proveedor; con un servicio propio se respeta la dirección', () =>
    run({ net: fake(['m']) }, async w => {
      assert.equal((await put(w, { provider: 'openai', key: 'sk-ant-abc12345' })).body.provider, 'anthropic');
      assert.equal((await put(w, { provider: 'openai', key: 'sk-or-v1-abc12345' })).body.provider, 'openrouter');
      assert.ok(w.net.every(c => !c.url.startsWith(PROVIDERS.openai.url)));
      const own = await put(w, { provider: 'custom', key: 'sk-ant-abc12345', url: 'https://ia.ejemplo.com/v1' });
      assert.equal(own.body.provider, 'custom');
    }));
  test('la clave se guarda cifrada y no vuelve al navegador', () =>
    run({ net: fake(['m']) }, async w => {
      const saved = await put(w, { provider: 'openai', key: KEY });
      await put(w, { model: 'm' });
      const seen = JSON.stringify([saved.body, await status(w), (await w.api('health')).body, (await w.api('config')).body]);
      const stored = JSON.stringify([await w.all('select * from ai_state'), await w.all('select * from sites')]);
      assert.ok(stored.includes('ai:key') && !stored.includes(KEY));
      assert.ok(!seen.includes(KEY));
      assert.equal((await w.api('health')).body.ai, 'OpenAI (m)');
      assert.equal((await w.api('ai', { token: 'mala' })).status, 401);
    }));
  test('una clave rechazada o un dato inválido no se guardan ni pisan la anterior', () => {
    let code = 200;
    return run({ net: (u, b) => (code === 200 ? fake(['m'])(u, b) : new Response('', { status: code })) }, async w => {
      await put(w, { provider: 'openai', key: KEY });
      code = 401;
      for (const provider of ['gemini', 'openrouter']) {
        const r = await put(w, { provider, key: KEY });
        assert.equal(r.status, 400);
        assert.match(r.body.error, /no acepta esta clave/);
      }
      code = 302;
      assert.equal((await put(w, { provider: 'mistral', key: KEY })).status, 400, 'no sigue redirecciones con la clave');
      code = 200;
      const n = w.net.length;
      for (const body of [
        { provider: 'nadie', key: KEY },
        { provider: 'constructor', key: KEY },
        { provider: 'openai', key: 'con espacios dentro' },
        { provider: 'openai', key: 'x\ny'.repeat(9) },
        { provider: 'openai' },
        { provider: 'custom', key: KEY, url: 'http://ia.ejemplo.com' },
        { provider: 'custom', key: KEY, url: 'https://127.0.0.1/v1' },
        { provider: 'custom', key: KEY },
        { model: 'con espacios' },
        { first: 'otro' },
        {}
      ])
        assert.equal((await put(w, body)).status, 400, JSON.stringify(body));
      assert.equal(w.net.length, n, 'no se llama a nadie');
      assert.equal((await status(w)).provider, 'openai');
    });
  });
  test('la dirección de un proveedor conocido no se puede cambiar', () =>
    run({ net: fake(['m']) }, async w => {
      await put(w, { provider: 'openai', key: KEY, url: 'https://malo.ejemplo.com/v1' });
      assert.equal(w.net[0].url, 'https://api.openai.com/v1/models');
    }));
  test('sin modelo elegido no se usa la clave; un servicio propio sin lista admite escribirlo', () =>
    run({ net: (u, b) => (b ? fake([])(u, b) : new Response('', { status: 404 })) }, async w => {
      const r = await put(w, { provider: 'custom', key: KEY, url: 'https://ia.ejemplo.com/v1' });
      assert.deepEqual([r.body.models, r.body.active], [[], null]);
      await analyze(w);
      assert.match(await error(w), /Sin proveedor de IA/);
      await put(w, { model: 'llama' });
      await analyze(w);
      assert.equal(await event(w), 'button_click');
      await put(w, { provider: null });
      assert.deepEqual(await w.all("select k from ai_state where k like 'ai:%'"), []);
    }));
  test('si el modelo no admite el modo JSON se repite sin él, y se ignora el razonamiento que escriba antes', () =>
    run(
      {
        net: fake(['m'], b =>
          b.response_format
            ? new Response('', { status: 400 })
            : Response.json({ choices: [{ message: { content: '<think>quizá {raro}</think>' + JSON.stringify(answer) } }] })
        )
      },
      async w => {
        await put(w, { provider: 'groq', key: KEY });
        await put(w, { model: 'm' });
        await analyze(w);
        assert.equal(await event(w), 'button_click');
      }
    ));
  test('una negativa o una respuesta cortada solo afecta a ese elemento; una clave caducada se ve en el dashboard', () => {
    let reply = () => Response.json({ stop_reason: 'refusal', content: [] });
    return run({ net: fake(['claude-opus-5-6'], (...a) => reply(...a)) }, async w => {
      await put(w, { provider: 'anthropic', key: KEY });
      assert.equal((await status(w)).model, 'claude-opus-5-6', 'el modelo recomendado se elige solo');
      await analyze(w);
      assert.equal((await w.el('a')).status, 'pending');
      assert.match(await error(w), /no quiso responder/);
      reply = () => new Response('', { status: 401 });
      await analyze(w);
      assert.match(await error(w), /LLM 401 \(Claude \(Anthropic\)\)/);
    });
  });
});

describe('orden entre ChatGPT y la clave', () => {
  const both = async w => {
    await put(w, { provider: 'openai', key: KEY });
    await put(w, { model: 'm' });
    await connected(w);
  };
  test('ChatGPT va primero, la clave responde si está en pausa, y se puede invertir', () =>
    run({ net: fake(['m']) }, async w => {
      await both(w);
      assert.equal((await status(w)).active, 'chatgpt');
      await w.db
        .prepare("insert into ai_state(k,v) values('cg:paused',?)")
        .bind(String(Date.now() + 9e5))
        .run();
      assert.equal((await status(w)).active, 'key');
      await analyze(w);
      assert.equal(await event(w), 'button_click');
      await w.db.prepare("delete from ai_state where k='cg:paused'").run();
      assert.equal((await put(w, { first: 'key' })).body.active, 'key');
      await put(w, { provider: null });
      assert.equal((await status(w)).active, 'chatgpt', 'quitar la clave deja ChatGPT como estaba');
    }));
  test('la clave del Worker (LLM_KEY) sigue valiendo, detrás de las demás', () =>
    run({ ai: () => answer, net: fake(['m']) }, async w => {
      assert.equal((await status(w)).active, 'env');
      await analyze(w);
      assert.equal(w.calls.length, 1);
      await put(w, { provider: 'openai', key: KEY });
      assert.equal((await put(w, { model: 'm' })).body.active, 'key');
    }));
  test('si cambia la clave de cifrado se avisa y se puede guardar otra vez', () =>
    run({ net: fake(['m']) }, async w => {
      await put(w, { provider: 'openai', key: KEY });
      await w.db.prepare("update ai_state set v='AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAA' where k='ai:key'").run();
      assert.deepEqual([(await status(w)).lost, (await status(w)).provider], [true, null]);
      assert.equal((await put(w, { provider: 'openai', key: KEY })).body.lost, false);
    }));
});
