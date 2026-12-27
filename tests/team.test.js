// Quién ve qué: clientes, proyectos, personas e invitaciones. Lo importante es lo que debe fallar.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { button, worker } from './helpers/worker.js';
import { authenticator, visitor } from './helpers/passkey.js';
import { METHODS } from '../src/routes.js';
import { TEAM } from '../src/team.js';

const link = () => (Date.now() + 3600e3).toString(36) + '.enlace-de-prueba-largo';
const ROUTES = Object.entries(METHODS).flatMap(([path, methods]) => methods.map(method => [method, path]));

// Una agencia: Ana es la propietaria; hay dos clientes, con dos sitios y uno, y un sitio sin asignar.
async function agency(options) {
  const x = { key: link() };
  x.w = await worker({ bindings: { SETUP_KEY: x.key }, ...options });
  for (const site of ['norte-a', 'norte-b', 'sur', 'suelto'])
    await x.w.approved('e1', button('Botón de ' + site), { event: 'evento_' + site.replace('-', '_') }, { site });
  x.ana = visitor(x.w);
  assert.equal((await x.ana.register('claim', authenticator(), { key: x.key, name: 'Ana' })).status, 200);
  x.team = async (path, body, by = x.ana) => by.call('team/' + path, body);
  x.norte = (await x.team('client', { name: 'Norte' })).body.id;
  x.sur = (await x.team('client', { name: 'Sur' })).body.id;
  for (const [site, client] of [
    ['norte-a', x.norte],
    ['norte-b', x.norte],
    ['sur', x.sur]
  ])
    assert.equal((await x.team('site', { site, name: site, client })).status, 200);
  // Invita a alguien y devuelve su navegador, ya dentro.
  x.join = async (name, role, scopes) => {
    const r = await x.team('invite', { name, role, scopes });
    assert.equal(r.status, 200);
    const v = visitor(x.w);
    v.key = r.body.link.split('#invitacion=')[1];
    v.device = authenticator();
    v.codes = (await v.register('invite', v.device, { key: v.key })).body.codes;
    v.id = (await x.ana.call('team')).body.people.find(p => p.name === name).id;
    return v;
  };
  return x;
}
const ask = (v, method, path, site) =>
  v.call(path + (path.includes('?') ? '&' : '?') + 'site=' + site, method === 'GET' ? undefined : {}, { method });
const sites = async v => (await v.call('sites')).body.map(s => s.id).sort();

describe('aislamiento entre clientes', () => {
  let x, editor, viewer, single;
  before(async () => {
    x = await agency();
    editor = await x.join('Eva', 'editor', ['c:' + x.norte]);
    viewer = await x.join('Leo', 'viewer', ['c:' + x.norte]);
    single = await x.join('Uma', 'editor', ['s:norte-a']);
  });
  after(() => x.w.stop());

  test('cada quien ve en la lista solo lo suyo', async () => {
    assert.deepEqual(await sites(x.ana), ['demo', 'norte-a', 'norte-b', 'suelto', 'sur']); // demo existe siempre
    assert.deepEqual(await sites(editor), ['norte-a', 'norte-b']);
    assert.deepEqual(await sites(viewer), ['norte-a', 'norte-b']);
    assert.deepEqual(await sites(single), ['norte-a']);
    // La lista no depende del sitio que se pida.
    assert.deepEqual(
      (await single.call('sites?site=sur')).body.map(s => s.id),
      ['norte-a']
    );
  });
  test('ninguna ruta, con ningún método, responde sobre un sitio ajeno, sin asignar o inexistente', async () => {
    const before = JSON.stringify(await x.w.all('select * from elements order by site,fp'));
    for (const v of [editor, viewer, single])
      for (const site of ['sur', 'suelto', 'inventado', ...(v === single ? ['norte-b'] : [])])
        for (const [method, path] of ROUTES)
          if (path !== 'sites') {
            const r = await ask(v, method, path, site);
            assert.equal(r.status, 403, `${method} ${path} ${site}`);
            assert.deepEqual(r.body, { error: 'sin permiso' });
          }
    assert.equal(await x.w.one("select 1 from sites where id='inventado'"), null, 'pedir un sitio no lo crea');
    assert.equal(JSON.stringify(await x.w.all('select * from elements order by site,fp')), before);
  });
  test('en lo suyo, cada papel puede lo que le toca', async () => {
    for (const [method, path] of ROUTES) {
      const owner = ['ai', 'ai_models'].includes(path),
        read = method === 'GET' && path !== 'captoken';
      if (path === 'sites') continue;
      assert.equal((await ask(viewer, method, path, 'norte-a')).status === 403, owner || !read, `lector ${method} ${path}`);
      if (path !== 'classify') assert.equal((await ask(editor, method, path, 'norte-a')).status === 403, owner, `editor ${method} ${path}`);
    }
    assert.equal((await editor.call('elements?site=norte-a')).body[0].event, 'evento_norte_a');
  });
  test('la IA, el equipo y las rutas desconocidas son solo del propietario', async () => {
    for (const v of [editor, viewer]) {
      for (const p of ['status', 'start', 'finish', 'model', 'models', 'disconnect'])
        for (const method of ['GET', 'POST']) assert.equal((await ask(v, method, 'chatgpt/' + p, 'norte-a')).status, 403, p);
      for (const p of TEAM.reads) assert.equal((await v.call('team' + (p && '/' + p))).status, 403, p);
      for (const p of TEAM.writes) assert.equal((await x.team(p, {}, v)).status, 403, p);
      assert.equal((await ask(v, 'GET', 'nueva', 'norte-a')).status, 403);
    }
    for (const p of TEAM.writes) assert.equal((await x.team(p, {}, visitor(x.w))).status, 401, p);
    assert.equal((await visitor(x.w).call('team')).status, 401);
  });
  test('la cuenta y los errores de la IA no se enseñan a los clientes', async () => {
    await x.w.db.prepare("insert or replace into ai_state(k,v) values('error','fallo en sur')").run();
    assert.equal((await x.ana.call('health?site=norte-a')).body.error, 'fallo en sur');
    const h = (await viewer.call('health?site=norte-a')).body;
    assert.deepEqual([h.error, h.ai], [null, 'sin proveedor']);
  });
  test('el historial dice quién lo hizo; quien ya no tiene acceso solo lo ve el propietario', async () => {
    await editor.call('status?site=norte-a', { fp: 'e1', status: 'rejected' });
    const last = async (v = viewer) => (await v.call('changes?site=norte-a')).body[0];
    assert.deepEqual([(await last()).action, (await last()).by], ['descartado', 'Eva']);
    await x.team('person/remove', { id: editor.id });
    assert.equal((await last(x.ana)).by, 'Eva');
    assert.equal((await last()).by, null);
  });
});

describe('cambios de acceso', () => {
  let x;
  before(async () => (x = await agency()));
  after(() => x.w.stop());

  test('mover un proyecto de cliente lo quita al momento a quien lo tenía, y volver no se lo devuelve', async () => {
    const one = await x.join('Uma', 'viewer', ['s:norte-a']),
      whole = await x.join('Leo', 'viewer', ['c:' + x.norte]);
    await x.team('site', { site: 'norte-a', name: 'A', client: x.sur });
    assert.deepEqual([await sites(one), await sites(whole)], [[], ['norte-b']]);
    assert.equal((await one.call('elements?site=norte-a')).status, 403);
    await x.team('site', { site: 'norte-a', name: 'A', client: x.norte });
    assert.deepEqual([await sites(one), await sites(whole)], [[], ['norte-a', 'norte-b']]);
  });
  const img = 'data:image/jpeg;base64,/9j/4AAQ';
  const capture = (site, t) =>
    x.w.fetch('/capture', { method: 'POST', body: JSON.stringify({ site, fp: 'e1', img, t }) }).then(r => r.status);
  const hooks = async () => (await x.w.all("select k from ai_state where k like 'hook%' order by k")).map(r => r.k);
  const setHook = (v, site) => v.call('webhook?site=' + site, { url: 'https://hooks.example.com/a' }, { method: 'PUT' });
  test('al cambiar de cliente no sobreviven la invitación pendiente, los avisos ni el permiso de captura', async () => {
    const v = await x.join('Iris', 'editor', ['c:' + x.norte]);
    assert.equal((await setHook(v, 'norte-b')).status, 200);
    assert.equal((await setHook(v, 'norte-a')).status, 200);
    const t = (await v.call('captoken?site=norte-b&fp=e1')).body.t;
    assert.equal(await capture('norte-b', t), 204);
    const key = (await x.team('invite', { name: 'Uma', role: 'editor', scopes: ['s:norte-b'] })).body.link.split('=')[1],
      other = (await x.team('invite', { name: 'Olga', role: 'editor', scopes: ['s:norte-a'] })).body.link.split('=')[1];
    await x.team('site', { site: 'norte-b', name: 'B', client: x.sur });
    assert.equal((await visitor(x.w).register('invite', authenticator(), { key })).status, 401);
    assert.equal((await visitor(x.w).register('invite', authenticator(), { key: other })).status, 200, 'las demás siguen valiendo');
    assert.deepEqual(await hooks(), ['hook:norte-a', 'hookby:norte-a']);
    assert.equal(await capture('norte-b', t), 403);
    await x.team('site', { site: 'norte-b', name: 'B', client: x.norte });
    await x.team('person/remove', { id: v.id });
    assert.deepEqual(await hooks(), [], 'los avisos de quien se va dejan de enviarse');
    assert.equal(await capture('norte-b', t), 403);
  });
  test('perder el permiso de editar un sitio borra solo los avisos que esa persona puso en él', async () => {
    const v = await x.join('Blas', 'editor', ['c:' + x.norte, 'c:' + x.sur]);
    await setHook(v, 'norte-a');
    await setHook(v, 'sur');
    await setHook(x.ana, 'norte-b');
    await x.team('person', { id: v.id, role: 'editor', scopes: ['c:' + x.sur] });
    assert.deepEqual(await hooks(), ['hook:norte-b', 'hook:sur', 'hookby:norte-b', 'hookby:sur']);
    await x.team('person', { id: v.id, role: 'viewer', scopes: ['c:' + x.sur] });
    assert.deepEqual(await hooks(), ['hook:norte-b', 'hookby:norte-b']);
    await setHook(x.ana, 'suelto');
    await x.team('site', { site: 'suelto', name: 'Suelto', client: x.sur });
    assert.ok((await hooks()).includes('hook:suelto'), 'asignar por primera vez no borra los avisos del propietario');
    await x.team('site', { site: 'suelto', name: 'Suelto', client: null });
  });
  test('cambiar solo el nombre de un proyecto no quita a nadie', async () => {
    const v = await x.join('Rita', 'viewer', ['s:norte-b']);
    await x.team('site', { site: 'norte-b', name: 'Otro nombre', client: x.norte });
    assert.deepEqual(await sites(v), ['norte-b']);
  });
  test('cambiar el papel o lo asignado vale para la petición siguiente', async () => {
    const v = await x.join('Pau', 'editor', ['c:' + x.norte]);
    assert.equal((await v.call('config?site=norte-a', { prefix: 'p_' }, { method: 'PUT' })).status, 200);
    await x.team('person', { id: v.id, role: 'viewer', scopes: ['c:' + x.sur] });
    assert.deepEqual(await sites(v), ['sur']);
    assert.equal((await v.call('config?site=norte-a')).status, 403);
    assert.equal((await v.call('config?site=sur', { prefix: 'p_' }, { method: 'PUT' })).status, 403);
  });
  test('quitar a una persona cierra su sesión, y ni su dispositivo ni sus códigos ni su enlace valen', async () => {
    const v = await x.join('Gil', 'editor', ['c:' + x.norte]);
    const again = (await x.team('person/link', { id: v.id })).body.link.split('=')[1];
    assert.equal((await x.team('person/remove', { id: v.id })).status, 200);
    assert.equal((await v.call('sites')).status, 401);
    assert.equal((await visitor(x.w).login(v.device)).status, 401);
    assert.equal((await visitor(x.w).register('recover', authenticator(), { code: v.codes[0] })).status, 401);
    assert.equal((await visitor(x.w).register('invite', authenticator(), { key: again })).status, 401);
    assert.equal((await x.team('person', { id: v.id, role: 'editor', scopes: [] })).status, 404);
  });
  test('quitar un cliente deja sus proyectos sin asignar, sin borrar datos', async () => {
    const id = (await x.team('client', { name: 'Este' })).body.id;
    await x.team('site', { site: 'este', name: 'Este', client: id });
    await x.w.collect({ site: 'este', items: [{ fp: 'q', ctx: button('q') }] });
    const v = await x.join('Noa', 'viewer', ['c:' + id, 's:este']);
    assert.deepEqual(await sites(v), ['este']);
    await x.team('client/remove', { id });
    assert.deepEqual(await sites(v), []);
    assert.equal((await x.ana.call('elements?site=este')).body.length, 1);
  });
  test('el propietario no se puede quitar ni degradar', async () => {
    const id = (await x.ana.call('team')).body.people.find(p => p.role === 'owner').id;
    for (const [path, more] of [
      ['person', { role: 'viewer', scopes: [] }],
      ['person/remove', {}],
      ['person/link', {}]
    ])
      assert.equal((await x.team(path, { id, ...more })).status, 404, path);
  });
  test('no se puede dar un papel ni un alcance inventado', async () => {
    const base = { name: 'Eva', role: 'viewer', scopes: ['c:' + x.norte] };
    for (const bad of [
      { role: 'owner' },
      { role: 'toString' },
      { scopes: [] },
      { scopes: ['c:otro'] },
      { scopes: ['s:suelto'] },
      { scopes: 'c:' + x.norte },
      { name: ' ' },
      { name: 'x'.repeat(61) }
    ])
      assert.equal((await x.team('invite', { ...base, ...bad })).status, 400, JSON.stringify(bad));
  });
  test('lo que amplía el acceso pide haber entrado hace poco', async () => {
    await x.w.db.prepare("update sessions set auth_at=auth_at-11*60000 where user_id in (select id from users where role='owner')").run();
    for (const p of ['site', 'invite', 'person', 'person/link']) assert.equal((await x.team(p, {})).body.again, true, p);
    await x.w.db.prepare('update sessions set auth_at=auth_at+11*60000').run();
  });
});

describe('invitaciones', () => {
  let x;
  before(async () => (x = await agency()));
  after(() => x.w.stop());
  const invite = async (more = {}) =>
    (await x.team('invite', { name: 'Eva', role: 'viewer', scopes: ['c:' + x.norte], ...more })).body.link.split('#invitacion=')[1];
  const people = async () => (await x.w.one('select count(*) n from users')).n;

  test('una invitación inventada, retirada o caducada no vale', async () => {
    const before = await people(),
      gone = await invite(),
      old = await invite();
    const { invites } = (await x.ana.call('team')).body;
    assert.equal(invites.length, 2);
    await x.w.db.prepare('update invites set expires_at=1 where h<>?').bind(invites[0].id).run();
    await x.team('invite/remove', { id: invites[0].id });
    for (const key of [undefined, '', 'x', gone, old, invites[1].id])
      assert.equal((await visitor(x.w).register('invite', authenticator(), { key })).status, 401);
    assert.equal(await people(), before);
  });
  test('sirve una vez, aunque dos personas la abran a la vez', async () => {
    const key = await invite(),
      before = await people(),
      two = [visitor(x.w), visitor(x.w)];
    const starts = await Promise.all(two.map(v => v.call('auth/invite/start', { key })));
    const ends = await Promise.all(
      two.map((v, i) =>
        v.call('auth/invite/finish', { flow: starts[i].body.flow, response: authenticator().create(starts[i].body.options) })
      )
    );
    assert.equal(ends.filter(r => r.status === 200).length, 1);
    assert.equal(await people(), before + 1);
    assert.equal((await visitor(x.w).register('invite', authenticator(), { key })).status, 401);
  });
  test('retirada mientras la persona pone su huella, no entra', async () => {
    const key = await invite(),
      v = visitor(x.w),
      start = (await v.call('auth/invite/start', { key })).body,
      before = await people();
    await x.w.db.prepare('delete from invites').run();
    assert.equal((await v.call('auth/invite/finish', { flow: start.flow, response: authenticator().create(start.options) })).status, 401);
    assert.equal(await people(), before);
  });
  test('un enlace nuevo renueva el acceso de la misma persona y retira sus dispositivos anteriores', async () => {
    const v = await x.join('Leo', 'viewer', ['c:' + x.norte]),
      before = await people();
    const key = (await x.team('person/link', { id: v.id })).body.link.split('#invitacion=')[1];
    assert.equal((await v.call('sites')).status, 200, 'hasta que lo usa, sigue dentro');
    const n = visitor(x.w);
    assert.equal((await n.register('invite', authenticator(), { key })).status, 200);
    assert.deepEqual(await sites(n), ['norte-a', 'norte-b']);
    assert.equal((await v.call('sites')).status, 401);
    assert.equal((await visitor(x.w).login(v.device)).status, 401);
    assert.equal((await visitor(x.w).register('recover', authenticator(), { code: v.codes[0] })).status, 401);
    assert.equal(await people(), before);
  });
  test('la base no guarda el enlace y queda anotado quién invitó', async () => {
    const key = await invite();
    for (const t of ['invites', 'audit', 'used']) assert.ok(!JSON.stringify(await x.w.all('select * from ' + t)).includes(key), t);
    const log = (await x.ana.call('team/log')).body;
    assert.ok(log.some(a => a.name === 'Ana' && a.action === 'invitación creada' && a.detail === 'Eva'));
  });
});

test('una base creada con una versión anterior recibe los clientes sin perder nada', async () => {
  const w = await worker({
    setup: async db => {
      for (const sql of [
        'create table sites(id text primary key, name text, config text)',
        'create table changes(site text, t integer, fp text, event text, action text, detail text)',
        'create table ai_state(k text primary key, v text)',
        "insert into ai_state values('schema','2')",
        "insert into sites values('demo','demo','{\"prefix\":\"v1_\"}')",
        "insert into changes values('demo',1,'a','e','aprobado',null)"
      ])
        await db.prepare(sql).run();
    }
  });
  try {
    assert.equal((await w.api('config')).body.prefix, 'v1_');
    assert.deepEqual((await w.api('changes')).body, [{ t: 1, fp: 'a', event: 'e', action: 'aprobado', detail: null, by: null }]);
    assert.deepEqual((await w.api('sites')).body, [{ id: 'demo', name: 'demo', client: null, elements: 0 }]);
  } finally {
    await w.stop();
  }
});

describe('límites de las rutas públicas', () => {
  const items = (n, k) => Array.from({ length: n }, (_, i) => ({ fp: k + i.toString(36), ctx: { tag: 'a', path: '/' } }));
  test('una conexión que envía demasiado se frena; otra sigue', async () => {
    const w = await worker({ ratelimits: { LIMIT: { namespace_id: '1', simple: { limit: 300, period: 60 } } } });
    try {
      for (const k of ['a', 'b', 'c', 'd']) await w.collect({ items: items(200, k) }, { 'cf-connecting-ip': '203.0.113.1' });
      const n = async () => (await w.one('select count(*) n from elements')).n;
      assert.equal(await n(), 400);
      await w.collect({ items: items(5, 'z') }, { 'cf-connecting-ip': '203.0.113.2' });
      assert.equal(await n(), 405);
      const tries = [];
      for (let i = 0; i < 5; i++)
        tries.push((await visitor(w).call('auth/login/start', {}, { headers: { 'cf-connecting-ip': `2001:db8:1:1::${i}` } })).status);
      assert.deepEqual(tries, [200, 200, 200, 429, 429], 'en IPv6 cuenta el bloque entero');
    } finally {
      await w.stop();
    }
  });
  test('repetir una huella no multiplica lo escrito, y muchos envíos a la vez no pasan del límite diario', async () => {
    const w = await worker({
      bindings: { DAILY_ROWS: '1000' },
      ratelimits: { LIMIT: { namespace_id: '2', simple: { limit: 1000, period: 60 } } }
    });
    try {
      const rows = async () => +(await w.one("select v from ai_state where k like 'rows:%'")).v;
      await w.collect({ items: items(1, 'p') });
      const before = await rows();
      await w.collect({ pres: Array.from({ length: 10 }, () => ({ seen: Array(200).fill('p0'), miss: [] })) });
      assert.ok((await rows()) - before < 20);
      const ip = i => ({ 'cf-connecting-ip': '203.0.113.' + i });
      await Promise.all(Array.from({ length: 20 }, (_, i) => w.collect({ items: items(100, 'q' + i + 'x') }, ip(i))));
      const n = (await w.one('select count(*) n from elements')).n;
      assert.ok(n > 100 && n <= 401, 'guardados: ' + n);
    } finally {
      await w.stop();
    }
  });
  test('al llegar al límite diario se dejan de guardar señales, pero se sigue entrando', async () => {
    const key = link(),
      w = await worker({ bindings: { DAILY_ROWS: '100', SETUP_KEY: key } });
    try {
      const n = async () => (await w.one('select count(*) n from elements')).n;
      await w.collect({ items: items(60, 'a') });
      assert.equal(await n(), 60);
      assert.equal((await w.collect({ items: items(60, 'b') })).status, 204);
      assert.equal(await n(), 60);
      assert.equal((await w.api('health')).body.full, true);
      const ana = visitor(w);
      assert.equal((await ana.register('claim', authenticator(), { key, name: 'Ana' })).status, 200);
      assert.equal((await w.recipes()).recipes !== undefined, true);
    } finally {
      await w.stop();
    }
  });
});
