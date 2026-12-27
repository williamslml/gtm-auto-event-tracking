import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { worker, button, route, SITE, TOKEN } from './helpers/worker.js';

const make = o => {
  const x = {};
  before(async () => {
    x.w = await worker(o);
  });
  after(() => x.w.stop());
  return x;
};
const today = () => new Date().toISOString().slice(0, 10);

describe('/collect', () => {
  const x = make();
  test('guarda el elemento, suma repeticiones, resultados distintos y rutas', async () => {
    const { w } = x,
      ctx = button('Comprar');
    assert.equal((await w.collect({ items: [{ fp: 'a1', ctx, outcome: { url: '/ok' } }] })).status, 204);
    await w.collect({ items: [{ fp: 'a1', ctx: { ...ctx, path: '/otra' }, outcome: { url: '/error' } }] });
    const e = await w.el('a1');
    assert.equal(e.count, 2);
    assert.equal(e.status, 'pending');
    assert.deepEqual(JSON.parse(e.paths), ['/', '/otra']);
    assert.equal(JSON.parse(e.outcomes).length, 2);
  });

  test('un envío con miles de elementos guarda como mucho 1000', async () => {
    const many = Array.from({ length: 1500 }, (_, i) => ({ fp: 'z' + i.toString(36), ctx: { tag: 'a', path: '/' } }));
    await x.w.collect({ site: 'abuso', items: many, fires: Object.fromEntries(many.map(i => [i.fp, 1])) });
    assert.equal((await x.w.one("select count(*) n from elements where site='abuso'")).n, 1000);
    assert.equal((await x.w.one("select count(*) n from stats where site='abuso'")).n, 1000);
  });
  test('un elemento mal formado no descarta los demás ni los contadores', async () => {
    const { w } = x,
      bad = [
        null,
        5,
        'x',
        {},
        { fp: 'm1', ctx: 'texto' },
        { fp: 'm2', ctx: {} },
        { fp: 'm3', ctx: { tag: { a: 1 }, path: ['/'] } },
        { fp: 'm4', ctx: { tag: 'a', path: 7 } }
      ];
    await w.collect({
      items: [...bad, { fp: 'ok1', ctx: button('Bien') }],
      fires: { ok1: 2, m1: 'x', m2: { a: 1 } },
      unresolved: { ok1: 1 },
      steps: [null, { fp: 'ok1', n: { a: 1 } }, { fp: 'ok1', n: 1 }],
      pres: [null, { seen: ['ok1'], miss: 'x' }],
      vals: { ok1: { option: ['Bien'] }, m1: null },
      dl: [null, 3, { n: 'login', k: ['method'] }]
    });
    const e = await w.el('ok1');
    assert.ok(e, 'se guarda el elemento válido');
    assert.equal(e.present_ever, 1);
    assert.deepEqual(JSON.parse(e.vals), { option: ['Bien'] });
    assert.deepEqual(await w.one("select fires,unresolved from stats where fp='ok1'"), { fires: 2, unresolved: 1 });
    assert.equal((await w.all("select * from steps where fp='ok1'")).length, 1);
    assert.deepEqual((await w.api('health')).body.site_events, [{ n: 'login', k: ['method'] }]);
    assert.equal(await w.el('m1'), null);
    assert.equal(await w.el('m2'), null);
  });

  test('lo que no tiene el tipo esperado se quita del contexto; lo que envía el script se conserva', async () => {
    const { w } = x,
      bad = { toString: 0, valueOf: 0 },
      saved = async fp => JSON.parse((await w.el(fp)).ctx);
    const good = {
      ...button('Talla M'),
      zone: 'contenido',
      group: { count: 3, options: ['S', 'M'] },
      cmp: { count: 4 },
      view: [{ t: 'Mat', fs: 20, fw: 700 }],
      item: { texts: [{ t: '$10', fs: 12 }] },
      rows: { sample: [[{ t: 'Fila' }]] },
      query: [{ name: 'q', shape: '3 dígitos' }]
    };
    await w.collect({
      items: [
        { fp: 'g1', ctx: good },
        {
          fp: 'g2',
          ctx: {
            ...good,
            zone: bad,
            group: { count: bad, options: [bad, 'S'] },
            cmp: bad,
            view: [{ t: bad }, { t: 'Mat', fs: bad }],
            item: { texts: [{ t: bad }, { t: '$10' }] },
            rows: { sample: [[{ t: bad }, { t: 'Fila' }]] },
            query: [{ name: bad }, { name: 'q', shape: bad }]
          }
        },
        { fp: 'g3', ctx: { ...good, group: 'x', cmp: 3 } }
      ]
    });
    assert.deepEqual(await saved('g1'), good);
    const { zone, group, cmp, view, item, rows, query } = await saved('g2');
    assert.deepEqual([zone, group, cmp], [undefined, undefined, undefined]);
    assert.deepEqual(
      [view, item, rows, query],
      [[{ t: 'Mat' }], { texts: [{ t: '$10' }] }, { sample: [[{ t: 'Fila' }]] }, [{ name: 'q' }]]
    );
    const g3 = await saved('g3');
    assert.deepEqual([g3.group, g3.cmp], [undefined, undefined]);
  });

  test('más de 50 sentencias: un fallo a mitad no pierde el resto', async () => {
    const { w } = x,
      items = Array.from({ length: 120 }, (_, i) => ({ fp: 'n' + i, ctx: button('B' + i) }));
    items[60].outcome = 'no es un objeto';
    await w.collect({ items });
    assert.ok((await w.one("select count(*) n from elements where fp like 'n%'")).n >= 119);
  });

  test('un contexto con tipos inesperados se guarda sin romper la clasificación', async () => {
    const { w } = x;
    await w.collect({
      site: 'tipos',
      items: [
        {
          fp: 'raro',
          ctx: {
            tag: 'button',
            path: '/',
            text: 5,
            fields: {},
            types: 'Product',
            item: { texts: 'x' },
            rows: 3,
            view: { a: 1 },
            neighbors: 'x',
            query: 1
          }
        },
        { fp: 'raro2', ctx: route('/r', { types: { a: 1 } }), outcome: { net: 'x', added: { a: 1 }, landed: 'x' } }
      ]
    });
    const r = await w.api('elements', { site: 'tipos' });
    assert.equal(r.status, 200);
    assert.equal(r.body.length, 2);
  });

  test('un contexto demasiado grande pierde lo accesorio, no el elemento', async () => {
    const { w } = x;
    await w.collect({ site: 'grande', items: [{ fp: 'gordo1', ctx: button('Comprar', { stores: { local: { a: 'x'.repeat(90000) } } }) }] });
    const e = (await w.api('elements', { site: 'grande' })).body;
    assert.equal(e.length, 1);
    assert.equal(e[0].ctx.text, 'Comprar');
    assert.equal(e[0].ctx.stores, undefined);
  });

  test('JSON inválido, vacío o enorme responde 204 y no guarda nada', async () => {
    const { w } = x,
      n = (await w.one('select count(*) n from elements')).n;
    for (const b of ['', '{', 'null', '[]', '5']) assert.equal((await w.collect(b)).status, 204, b);
    assert.equal((await w.collect({ items: [{ fp: 'gordo', ctx: button('x'.repeat(3e6)) }] })).status, 204);
    assert.equal((await w.one('select count(*) n from elements')).n, n);
  });

  test('un origen fuera de la lista o de pruebas no guarda señales', async () => {
    const { w } = x;
    await w.api('config', { method: 'PUT', body: { origins: [SITE, 'https://qa.test'], test_origins: ['https://qa*'] }, site: 'orig' });
    for (const [origin, fp] of [
      ['https://malo.test', 'o1'],
      ['https://qa.test', 'o2'],
      [SITE, 'o3']
    ])
      await w.collect({ site: 'orig', items: [{ fp, ctx: button(fp) }] }, { origin });
    assert.deepEqual(
      (await w.all("select fp from elements where site='orig'")).map(r => r.fp),
      ['o3']
    );
  });
  // La lista de orígenes filtra navegadores, no es una barrera: fuera de un navegador la cabecera Origin se omite o se inventa.
  test('una señal sin cabecera Origin se guarda aunque el sitio limite sus orígenes', async () => {
    const { w } = x;
    await w.collect({ site: 'orig', items: [{ fp: 'o4', ctx: button('o4') }] });
    assert.ok(await w.el('o4', 'orig'));
  });

  test('una huella inválida o una página ignorada se descarta', async () => {
    const { w } = x;
    await w.api('pages', { method: 'PUT', body: { rules: [{ pattern: '/admin*', ignore: true }] }, site: 'ign' });
    await w.collect({
      site: 'ign',
      items: [
        { fp: "x' or 1", ctx: button('a') },
        { fp: 'adm', ctx: button('a', { path: '/admin/x' }) },
        { fp: 'pub', ctx: button('a') }
      ]
    });
    assert.deepEqual(
      (await w.all("select fp from elements where site='ign'")).map(r => r.fp),
      ['pub']
    );
  });
});

describe('sitios', () => {
  const x = make();
  const ids = async () => (await x.w.all('select id from sites order by id')).map(r => r.id);
  test('/recipes y /api/ping no crean sitios', async () => {
    const r = await x.w.recipes('nuevo');
    assert.deepEqual(r.recipes, {});
    assert.equal(r.config.template.custom.event, 'atm_event');
    await x.w.fetch('/api/ping?site=ping');
    assert.deepEqual(await ids(), []);
    assert.equal((await x.w.kv.list()).keys.length, 0, 'tampoco gasta escrituras de KV');
  });
  test('/collect crea el sitio solo con un id válido y alguna señal válida', async () => {
    await x.w.collect({ site: '<script>', items: [{ fp: 'a', ctx: button('a') }] });
    await x.w.collect({ site: 'x'.repeat(65), items: [{ fp: 'a', ctx: button('a') }] });
    await x.w.collect({ site: { a: 1 }, items: [{ fp: 'a', ctx: button('a') }] });
    await x.w.collect({ site: 'vacio' });
    assert.deepEqual(await ids(), []);
    await x.w.collect({ site: 'mi-sitio_1', items: [{ fp: 'a', ctx: button('a') }] });
    assert.deepEqual(await ids(), ['mi-sitio_1']);
  });
  test('un sitio ya creado con un id antiguo (con puntos) sigue funcionando', async () => {
    await x.w.db.prepare("insert into sites(id,name,config) values('tienda.cl','tienda.cl','{}')").run();
    await x.w.collect({ site: 'tienda.cl', items: [{ fp: 'pt', ctx: button('a') }] });
    assert.ok(await x.w.el('pt', 'tienda.cl'));
    assert.equal((await x.w.api('config', { site: 'tienda.cl' })).status, 200);
  });
  test('dos primeras visitas a la vez no chocan', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => x.w.collect({ site: 'doble', items: [{ fp: 'd' + i, ctx: button('b' + i) }] })));
    assert.equal((await x.w.one("select count(*) n from elements where site='doble'")).n, 12);
    // La carrera, forzada: otra visita crea el sitio justo entre la lectura y la inserción.
    await x.w.db
      .prepare(
        "create trigger carrera before insert on sites when new.id='carrera' and not exists (select 1 from sites where id='carrera') begin insert into sites(id,name,config) values('carrera','otra','{\"prefix\":\"p_\"}'); end"
      )
      .run();
    const r = await x.w.api('config', { site: 'carrera' });
    assert.equal(r.status, 200);
    assert.equal(r.body.prefix, 'p_', 'vale la configuración de quien llegó primero');
  });
  test('cambiar un sitio nuevo no contamina a otros', async () => {
    await x.w.api('rename', { method: 'POST', body: { event: 'add_to_cart', out: 'agregar' }, site: 'uno' });
    await x.w.db.prepare("insert into sites(id,name,config) values('sinnombres','x','{}')").run();
    await x.w.api('rename', { method: 'POST', body: { event: 'login', out: 'entrar' }, site: 'sinnombres' });
    assert.deepEqual((await x.w.api('config', { site: 'dos' })).body.names, {});
  });
});

describe('/recipes y salud', () => {
  const x = make();
  test('entrega solo lo aprobado, con su nombre de salida; la simulación añade lo propuesto no sensible', async () => {
    const { w } = x;
    await w.approved('r1', button('A'), { event: 'button_click', params: { option: { source: 'element' } } });
    await w.approved('r2', button('B'), { event: 'tab_click' }, { status: 'proposed' });
    await w.approved('r3', button('C'), { event: 'login', sensitive: 1 }, { status: 'proposed' });
    await w.approved('r4', button('D'), { event: 'share' }, { status: 'rejected' });
    await w.api('rename', { method: 'POST', body: { event: 'button_click', out: 'clic' } });
    const r = await w.recipes();
    assert.deepEqual(Object.keys(r.recipes), ['r1']);
    assert.equal(r.recipes.r1.out, 'clic');
    assert.equal(r.recipes.r1.event, 'button_click');
    assert.deepEqual(Object.keys((await w.recipes('demo', '&preview=1')).recipes).sort(), ['r1', 'r2']);
  });
  test('una huella con muestras suficientes queda saturada', async () => {
    await x.w.approved('sat', button('S'), { event: 'share' }, { count: 30 });
    await x.w.api('status', { method: 'POST', body: { fp: 'sat', status: 'approved' } });
    assert.deepEqual((await x.w.recipes()).saturated, ['sat']);
  });
  test('un elemento eliminado aparece caído; en un test A/B, su reemplazo lo mantiene bien', async () => {
    const { w } = x;
    await w.approved('ido', button('Ido', { path: '/ido' }), { event: 'link_click' });
    await w.approved('va', button('A', { path: '/ab' }), { event: 'image_click' });
    await w.approved('vb', button('B', { path: '/ab' }), { event: 'image_click' });
    await w.collect({ pres: [{ path: '/ido', seen: ['ido', 'va'], miss: [] }] });
    await new Promise(r => setTimeout(r, 5));
    for (let i = 0; i < 3; i++) await w.collect({ pres: [{ path: '/', seen: ['vb'], miss: ['ido', 'va'] }] });
    const h = (await w.api('health_events')).body;
    assert.equal(h.ido.state, 'caido');
    assert.equal(h.va.state, 'ok');
  });
  test('avisa cuando más de la mitad de los intentos no se envían', async () => {
    await x.w.approved('prob', button('P', { path: '/p' }), { event: 'search' });
    await x.w.collect({ items: [], fires: { prob: 2 }, unresolved: { prob: 4 } });
    assert.equal((await x.w.api('health_events')).body.prob.state, 'problemas');
    await x.w.collect({ covered: { prob: 50 } });
    assert.equal((await x.w.api('health_events')).body.prob.state, 'ok', 'lo que ya cubre el sitio no es un fallo');
  });
  test('un rediseño da un solo aviso', async () => {
    const { w } = x,
      fps = [1, 2, 3, 4, 5, 6].map(i => 'z' + i);
    for (const [i, fp] of fps.entries()) await w.approved(fp, button(fp, { path: '/z' + i }), { event: 'share' }, { site: 'red' });
    await w.collect({ site: 'red', pres: [{ seen: fps }] });
    for (let i = 0; i < 3; i++) await w.collect({ site: 'red', pres: [{ miss: fps }] });
    assert.deepEqual((await w.api('health_events', { site: 'red' })).body.__site, { redesign: true, down: 6 });
  });
});

describe('/api', () => {
  const x = make();
  test('sin clave o con una incorrecta responde 401 y no crea nada', async () => {
    for (const token of [null, 'mala'])
      for (const p of ['config', 'elements', 'health', 'captoken?fp=a', 'chatgpt/status'])
        assert.equal((await x.w.api(p, { token, site: 'intruso' })).status, 401, p);
    assert.equal((await x.w.api('config', { token: null, method: 'PUT', body: {} })).status, 401);
    assert.equal((await x.w.all('select * from sites')).length, 0);
  });
  test('sin ADMIN_TOKEN solo responde en local', async () => {
    const w = await worker({ bindings: { ADMIN_TOKEN: '' } });
    try {
      assert.equal((await w.mf.dispatchFetch('https://argoz.test/api/config')).status, 503);
      assert.equal((await w.fetch('/api/config')).status, 200);
    } finally {
      await w.stop();
    }
  });
  test('PUT /api/config parcial conserva lo que no incluye', async () => {
    await x.w.api('config', { method: 'PUT', body: { prefix: 'az_', currency: 'CLP', pages: [{ pattern: '/x', ignore: true }] } });
    await x.w.api('config', { method: 'PUT', body: { auto_approve: true } });
    const c = (await x.w.api('config')).body;
    assert.equal(c.prefix, 'az_');
    assert.equal(c.currency, 'CLP');
    assert.equal(c.pages.length, 1);
    assert.equal(c.auto_approve, true);
  });
  test('PUT /api/config rechaza valores inválidos sin guardar nada', async () => {
    const antes = (await x.w.api('config')).body;
    for (const body of [
      '{',
      [],
      { template: null },
      { template: { custom: 'x' } },
      { clear_after: 'event_data' },
      { pages: {} },
      { names: [] },
      { prefix: 5 },
      { case: 'otro' },
      { auto_threshold: 'x' },
      { auto_approve: 'no' },
      { saturation_samples: -1 },
      { origins: [1] },
      { currency: 'pesos' },
      { templates: 'x' }
    ])
      assert.equal((await x.w.api('config', { method: 'PUT', body })).status, 400, JSON.stringify(body));
    assert.deepEqual((await x.w.api('config')).body, antes);
  });
  test('la configuración completa que ya envía el dashboard se acepta', async () => {
    const c = (await x.w.api('config')).body;
    assert.equal(
      (
        await x.w.api('config', {
          method: 'PUT',
          body: { ...c, dedupe_site: false, consent_strict: true, test_origins: ['https://qa.test'] }
        })
      ).status,
      200
    );
    const r = await x.w.recipes();
    assert.equal(r.config.dedupe_site, false);
    assert.equal(r.config.consent, 'strict');
  });
  test('un cuerpo vacío o incompleto da un error claro, nunca un 500', async () => {
    for (const p of ['status', 'review', 'rename', 'catalog', 'config', 'pages'])
      for (const body of ['null', '{}', '[]', '5']) {
        const r = await x.w.api(p, { method: p === 'catalog' || p === 'config' || p === 'pages' ? 'PUT' : 'POST', body });
        assert.ok(r.status < 500, p + ' ' + body + ' → ' + r.status);
      }
  });
  test('dos eventos no pueden terminar con el mismo nombre de salida', async () => {
    await x.w.approved('n1', button('1'), { event: 'login' });
    await x.w.approved('n2', button('2'), { event: 'share' });
    await x.w.api('config', { method: 'PUT', body: { prefix: '' } });
    assert.equal((await x.w.api('rename', { method: 'POST', body: { event: 'login', out: 'share' } })).status, 409);
    assert.equal((await x.w.api('rename', { method: 'POST', body: { event: 'login', out: '1x' } })).status, 400);
  });
  test('aprobar en bloque deja fuera lo sensible y lo dudoso', async () => {
    const { w } = x;
    await w.approved('b1', button('1'), { event: 'share' }, { status: 'proposed', site: 'blq' });
    await w.approved('b2', button('2'), { event: 'share', sensitive: 1 }, { status: 'proposed', site: 'blq' });
    const rid = await w.approved('b3', button('3'), { event: 'share' }, { status: 'proposed', site: 'blq' });
    await w.db.prepare("update recipes set review='{}' where id=?").bind(rid).run();
    await w.api('approve_all', { method: 'POST', body: {}, site: 'blq' });
    assert.deepEqual(
      (await w.all("select fp,status from elements where site='blq' order by fp")).map(r => r.status),
      ['approved', 'proposed', 'proposed']
    );
  });
});

describe('capturas', () => {
  const x = make(),
    img = 'data:image/jpeg;base64,' + Buffer.from('foto').toString('base64');
  const send = b =>
    x.w.fetch('/capture', { method: 'POST', body: JSON.stringify({ site: 'demo', fp: 'cap1', img, ...b }) }).then(r => r.status);
  test('solo acepta un permiso vigente, sin alterar y de ese elemento', async () => {
    const t = (await x.w.api('captoken?fp=cap1')).body.t,
      [exp, sig] = t.split('.');
    assert.equal(await send({ t }), 204);
    assert.equal(await send({ t, fp: 'otro' }), 403);
    assert.equal(await send({ t, site: 'otro' }), 403);
    assert.equal(await send({ t: (parseInt(exp, 36) + 9e6).toString(36) + '.' + sig }), 403);
    assert.equal(await send({ t: exp + '.' + 'A'.repeat(31) }), 403);
    assert.equal(await send({}), 403);
    assert.equal(await send({ t: { a: 1 } }), 403);
  });
  // La firma, hecha aquí con la misma clave que el Worker.
  const signed = async (key, exp) => {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = Buffer.from(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('demo|cap1|' + exp))).toString('base64url');
    return exp.toString(36) + '.' + sig.slice(0, 32);
  };
  test('un permiso vencido se rechaza aunque la firma sea correcta', async () => {
    await x.w.api('captoken?fp=cap1');
    const key = 'cap|' + (await x.w.one("select v from ai_state where k='auth:salt'")).v + '|' + TOKEN;
    assert.equal(await send({ t: await signed(key, Date.now() + 60000) }), 204, 'la firma es la correcta');
    assert.equal(await send({ t: await signed(key, Date.now() - 1000) }), 403);
  });
  test('con un permiso en la mano no se puede averiguar la clave de la instalación', async () => {
    const t = (await x.w.api('captoken?fp=cap1')).body.t;
    assert.notEqual(await signed('cap|' + TOKEN, parseInt(t, 36)), t);
  });
  test('no acepta otra cosa que un JPEG de tamaño razonable', async () => {
    const t = (await x.w.api('captoken?fp=cap1')).body.t;
    assert.equal(await send({ t, img: 'data:text/html;base64,PGI+' }), 400);
    assert.equal(await send({ t, img: 'data:image/jpeg;base64,' + 'A'.repeat(820004) }), 400);
  });
  test('la imagen más grande permitida se guarda', async () => {
    const t = (await x.w.api('captoken?fp=cap1')).body.t;
    assert.equal(await send({ t, img: 'data:image/jpeg;base64,' + 'A'.repeat(820000) }), 204);
  });
  // Por encima de 1 MB no se lee el contenido, así que tampoco se llega a comprobar el permiso.
  test('un cuerpo de más de 1 MB se rechaza sin guardarlo, con o sin content-length y con o sin permiso', async () => {
    const t = (await x.w.api('captoken?fp=cap1')).body.t;
    for (const token of [t, 'malo']) {
      const body = JSON.stringify({ site: 'demo', fp: 'cap1', t: token, img: 'data:image/jpeg;base64,' + 'A'.repeat(2000000) });
      const stream = new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode(body));
          c.close();
        }
      });
      assert.equal((await x.w.fetch('/capture', { method: 'POST', body })).status, 400);
      assert.equal((await x.w.fetch('/capture', { method: 'POST', body: stream, duplex: 'half' })).status, 400);
    }
  });
});

describe('base de datos', () => {
  test('una base de una versión anterior se actualiza sin perder datos', async () => {
    const w = await worker({
      setup: db =>
        db.batch(
          [
            'create table sites(id text primary key, name text, config text)',
            "create table elements(site text, fp text, kind text, ctx text, outcome text, count integer default 1, paths text, recipe_id integer, alias_of text, status text default 'pending', first_seen integer, last_seen integer, primary key(site, fp))",
            "create table recipes(id integer primary key autoincrement, site text, event text, kind text default 'custom', params text, confidence real, reason text, sensitive integer default 0, created_by text, updated_at integer)",
            'create table ai_state(k text primary key, v text)',
            'create table stats(site text, fp text, day text, fires integer default 0, unresolved integer default 0, primary key(site, fp, day))',
            "insert into ai_state values('schema','4')",
            "insert into sites values('demo','demo','{\"prefix\":\"v1_\"}')",
            "insert into recipes(site,event,params) values('demo','share','{}')",
            "insert into elements(site,fp,kind,ctx,paths,recipe_id,status) values('demo','viejo','button','{\"tag\":\"button\",\"path\":\"/\"}','[\"/\"]',1,'approved')"
          ].map(s => db.prepare(s))
        )
    });
    try {
      assert.equal((await w.recipes()).recipes.viejo.out, 'v1_share');
      await w.collect({
        items: [{ fp: 'nuevo', ctx: button('n'), outcome: { url: '/a' } }],
        fires: { viejo: 2 },
        vals: { viejo: { option: ['a'] } },
        pres: [{ seen: ['viejo'] }]
      });
      assert.ok(await w.el('nuevo'));
      assert.deepEqual(await w.one("select fires,covered from stats where fp='viejo'"), { fires: 2, covered: 0 });
      assert.equal((await w.el('viejo')).present_ever, 1);
      assert.equal((await w.api('elements')).body.length, 2);
    } finally {
      await w.stop();
    }
  });
  test('si la base falla, /collect sigue respondiendo 204 y /recipes da un error legible desde el sitio', async () => {
    const w = await worker();
    try {
      await w.recipes();
      await w.collect({ items: [{ fp: 'a', ctx: button('a') }] });
      await w.db.batch(['sites', 'elements'].map(t => w.db.prepare('drop table ' + t)));
      await w.kv.delete('r:demo');
      assert.equal((await w.collect({ items: [{ fp: 'b', ctx: button('b') }] })).status, 204);
      const r = await w.fetch('/recipes?site=demo');
      assert.equal(r.status, 500);
      assert.equal(r.headers.get('access-control-allow-origin'), '*');
      assert.ok((await r.json()).error);
    } finally {
      await w.stop();
    }
  });
  test('la purga borra lo antiguo y conserva lo vigente', async () => {
    const w = await worker();
    try {
      await w.collect({
        items: [
          { fp: 'v', ctx: button('v') },
          { fp: 'n', ctx: button('n') }
        ],
        fires: { n: 1 },
        steps: [{ fp: 'n', n: 1 }]
      });
      await w.db.batch([
        w.db.prepare("update elements set status='ignored', last_seen=1 where fp='v'"),
        w.db.prepare("insert into stats(site,fp,day,fires,unresolved) values('demo','n','2020-01-01',1,0)"),
        w.db.prepare("insert into steps values('demo','s','v',1,1)")
      ]);
      await w.cron('0 3 * * *');
      assert.deepEqual(
        (await w.all('select fp from elements')).map(r => r.fp),
        ['n']
      );
      assert.deepEqual(await w.all('select day from stats'), [{ day: today() }]);
      assert.equal((await w.all('select * from steps')).length, 1);
    } finally {
      await w.stop();
    }
  });
});

describe('/report y orígenes', () => {
  const x = make(),
    send = (w, p, headers = {}) =>
      w.fetch('/report', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', ...headers },
        body: typeof p === 'string' ? p : JSON.stringify({ site: 'demo', sid: 's1', missing: ['value'], ...p })
      });
  const saved = async w => (await w.all("select k, v from ai_state where k like 'report:%'")).map(r => ({ k: r.k, ...JSON.parse(r.v) }));
  test('cuenta sesiones, guarda el último contexto y no toca la receta', async () => {
    const { w } = x;
    await w.approved('a', button('Agregar'), { event: 'add_to_cart', kind: 'ecommerce', params: { value: { source: 'const', value: 1 } } });
    const before = await w.recipes();
    for (const sid of ['s1', 's1', 's2']) assert.equal((await send(w, { fp: 'a', sid, ctx: button('Agregar ' + sid) })).status, 204);
    await send(w, { fp: 'a', sid: 's3' });
    const [r] = await saved(w);
    assert.equal(r.k, 'report:demo:a');
    assert.equal(r.n, 3);
    assert.equal(r.ctx.text, 'Agregar s2');
    assert.deepEqual(await w.recipes(), before);
  });
  test('ignora lo mal formado, los sitios y elementos desconocidos y los dominios de pruebas', async () => {
    const { w } = x;
    await w.collect({ items: [{ fp: 'p', ctx: button('Pendiente') }] });
    await w.api('config', { method: 'PUT', body: { test_origins: ['https://prueba.test'] } });
    const n = (await saved(w)).length;
    for (const b of ['{', 'null', { fp: 'a', missing: [] }, { fp: 'A!' }, { fp: 'p' }, { fp: 'zz' }, { fp: 'a', site: 'nuevo' }])
      assert.equal((await send(w, b)).status, 204);
    const t = (await saved(w))[0].n;
    await send(w, { fp: 'a', sid: 'x9' }, { origin: 'https://prueba.test' });
    assert.equal((await saved(w)).length, n);
    assert.equal((await saved(w))[0].n, t);
    assert.equal(await w.one("select id from sites where id='nuevo'"), null);
  });
  test('la purga borra los avisos de más de 30 días', async () => {
    const { w } = x;
    await w.db.prepare("update ai_state set v=json_set(v,'$.t',1) where k='report:demo:a'").run();
    await w.cron('0 3 * * *');
    assert.deepEqual(await saved(w), []);
  });
  test('política de duplicados y orígenes: se validan y llegan al script; el ajuste anterior sigue valiendo', async () => {
    const { w } = x,
      put = body => w.api('config', { method: 'PUT', body }),
      cfg = async () => (await w.recipes()).config;
    for (const b of [
      { duplicate_policy: 'otra' },
      { allowed_frame_origins: ['*'] },
      { allowed_frame_origins: ['https://a.test/ruta'] },
      { allowed_frame_origins: 'https://a.test' }
    ])
      assert.equal((await put(b)).status, 400);
    let c = await cfg();
    assert.ok(!('duplicate_policy' in c) && !('dedupe_site' in c) && !('allowed_frame_origins' in c));
    await put({ dedupe_site: false });
    assert.equal((await cfg()).dedupe_site, false);
    await put({ duplicate_policy: 'adopt', allowed_frame_origins: ['https://pagos.test'] });
    c = await cfg();
    assert.equal(c.duplicate_policy, 'adopt');
    assert.ok(!('dedupe_site' in c));
    assert.deepEqual(c.allowed_frame_origins, ['https://pagos.test']);
    await put({ duplicate_policy: 'replace' });
    assert.equal((await cfg()).dedupe_site, false);
  });
});

describe('tamaño del cuerpo en /collect y /report', () => {
  const x = make();
  const pack = (fp, pad) => JSON.stringify({ site: 'peso', sid: 's1', items: [{ fp, ctx: button('Comprar') }], pad });
  // Sin content-length: el cuerpo llega como flujo, en trozos.
  const stream = text => {
    const bytes = new TextEncoder().encode(text);
    return new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 65536) c.enqueue(bytes.subarray(i, i + 65536));
        c.close();
      }
    });
  };
  const post = (path, text, streamed) =>
    x.w.fetch(path, { method: 'POST', body: streamed ? stream(text) : text, ...(streamed ? { duplex: 'half' } : {}) });
  const saved = async fp => !!(await x.w.el(fp, 'peso'));

  for (const streamed of [false, true]) {
    const how = streamed ? 'sin content-length' : 'con content-length';
    test(`${how}: un paquete de 400 KB se guarda`, async () => {
      assert.equal((await post('/collect', pack('ok' + +streamed, 'x'.repeat(400000)), streamed)).status, 204);
      assert.equal(await saved('ok' + +streamed), true);
    });
    test(`${how}: un paquete de 600 KB se descarta y responde 204`, async () => {
      assert.equal((await post('/collect', pack('big' + +streamed, 'x'.repeat(600000)), streamed)).status, 204);
      assert.equal(await saved('big' + +streamed), false);
    });
  }

  test('sin content-length: un paquete de 3 MB se descarta y el Worker sigue respondiendo', async () => {
    assert.equal((await post('/collect', pack('huge', 'x'.repeat(3000000)), true)).status, 204);
    assert.equal(await saved('huge'), false);
    assert.equal((await post('/collect', pack('after', ''), false)).status, 204);
    assert.equal(await saved('after'), true);
  });

  // El límite cuenta bytes cuando hay content-length y caracteres cuando no lo hay: 300.000 "ñ" son 600 KB.
  test('un paquete de 300.000 caracteres y 600 KB se guarda sin content-length y se descarta con él', async () => {
    await post('/collect', pack('wide1', 'ñ'.repeat(300000)), true);
    assert.equal(await saved('wide1'), true);
    await post('/collect', pack('wide0', 'ñ'.repeat(300000)), false);
    assert.equal(await saved('wide0'), false);
  });

  test('/report: un aviso de 600 KB sin content-length se descarta y responde 204', async () => {
    await x.w.approved('rep1', button('Agregar'), { event: 'add_to_cart', params: {} }, { site: 'peso' });
    const body = JSON.stringify({ site: 'peso', fp: 'rep1', sid: 's1', missing: ['value'], pad: 'x'.repeat(600000) });
    assert.equal((await post('/report', body, true)).status, 204);
    assert.equal(await x.w.one("select 1 from ai_state where k='report:peso:rep1'"), null);
    assert.equal((await post('/report', body.replace(/"pad":"x+"/, '"pad":""'), true)).status, 204);
    assert.ok(await x.w.one("select 1 from ai_state where k='report:peso:rep1'"));
  });
});
describe('métodos de la API', () => {
  const x = make();
  const call = (path, method) =>
    x.w.fetch('/api/' + path + '?site=met', { method, headers: { 'x-admin-token': TOKEN }, body: method === 'GET' ? undefined : '{}' });
  test('una ruta que cambia datos no se ejecuta con GET', async () => {
    await x.w.collect({ site: 'met', items: [{ fp: 'm1', ctx: button('Ver') }] });
    await x.w.db.prepare("update elements set status='proposed' where site='met'").run();
    for (const path of ['status', 'approve_all', 'review', 'rename', 'classify']) {
      const r = await call(path, 'GET');
      assert.equal(r.status, 405, path);
      assert.equal(r.headers.get('allow'), 'POST');
      assert.deepEqual(await r.json(), { error: 'método no permitido' });
    }
    assert.equal((await x.w.el('m1', 'met')).status, 'proposed', 'approve_all con GET no aprobó nada');
  });
  test('una ruta de lectura no acepta POST ni PUT, y una de ajustes no acepta POST', async () => {
    for (const path of ['sites', 'elements', 'changes', 'flows', 'alerts', 'health_events', 'activity', 'health', 'captures'])
      for (const method of ['POST', 'PUT']) assert.equal((await call(path, method)).status, 405, method + ' ' + path);
    for (const path of ['catalog', 'config', 'pages']) assert.equal((await call(path, 'POST')).status, 405, path);
  });
  test('una huella que se llama como algo de JavaScript no rompe la actividad', async () => {
    await x.w.collect({ site: 'met', fires: { constructor: 1 } });
    const r = await x.w.api('activity', { site: 'met' });
    assert.equal(r.status, 200);
    assert.equal(r.body.by.constructor.fires.at(-1), 1);
  });
  test('cada ruta sigue respondiendo con su método', async () => {
    for (const path of [
      'sites',
      'elements',
      'changes',
      'flows',
      'alerts',
      'health_events',
      'activity',
      'health',
      'captures',
      'catalog',
      'config',
      'pages'
    ])
      assert.equal((await call(path, 'GET')).status, 200, path);
    assert.equal((await call('approve_all', 'POST')).status, 200);
    assert.equal((await call('config', 'PUT')).status, 200);
    assert.equal((await call('no_existe', 'GET')).status, 404);
  });
});

describe('comparación de claves', () => {
  const x = make();
  test('la clave de administración solo vale entera: ni un prefijo, ni con algo de más, ni vacía', async () => {
    for (const token of [TOKEN.slice(0, -1), TOKEN + 'x', TOKEN.toUpperCase(), '']) {
      const r = await x.w.fetch('/api/config?site=demo', { headers: { 'x-admin-token': token } });
      assert.equal(r.status, 401, JSON.stringify(token));
    }
    assert.equal((await x.w.api('config')).status, 200);
  });
  test('el permiso de captura solo vale entero', async () => {
    const t = (await x.w.api('captoken?fp=cap9')).body.t;
    const img = 'data:image/jpeg;base64,' + Buffer.from('foto').toString('base64');
    const send = t2 =>
      x.w.fetch('/capture', { method: 'POST', body: JSON.stringify({ site: 'demo', fp: 'cap9', img, t: t2 }) }).then(r => r.status);
    for (const bad of [t.slice(0, -1), t + 'A', t.toLowerCase() === t ? t.toUpperCase() : t.toLowerCase()])
      assert.equal(await send(bad), 403, bad);
    assert.equal(await send(t), 204);
  });
});

describe('filas dañadas en la base', () => {
  const x = make();
  const bad = '{mal';
  test('una receta con la confirmación dañada no deja sin recetas al sitio', async () => {
    const { w } = x;
    await w.approved('bien', button('Bien'), { event: 'share' }, { site: 'roto' });
    const id = await w.approved('mal', button('Mal'), { event: 'purchase', confirm: { from: true } }, { site: 'roto' });
    await w.db.prepare('update recipes set confirm=? where id=?').bind(bad, id).run();
    await w.kv.delete('r:roto');
    const r = await w.fetch('/recipes?site=roto');
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys((await r.json()).recipes), ['bien']);
  });
  test('la salud, las alertas y el estado del sitio responden aunque haya valores dañados', async () => {
    const { w } = x;
    await w.db.batch([
      w.db.prepare("update elements set paths=? where site='roto' and fp='bien'").bind(bad),
      w.db.prepare("update recipes set params=? where id=(select recipe_id from elements where site='roto' and fp='mal')").bind(bad),
      ...['seen', 'origins', 'dl'].map(k => w.db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind(k + ':roto', bad))
    ]);
    await w.api('config', { method: 'PUT', site: 'roto', body: { pages: [{ pattern: '/*', watch: true }] } });
    for (const p of ['alerts', 'health_events', 'health']) assert.equal((await w.api(p, { site: 'roto' })).status, 200, p);
    const h = (await w.api('health', { site: 'roto' })).body;
    assert.deepEqual(h.origins, []);
    assert.deepEqual(h.site_events, []);
  });
  test('elegir la alternativa de una revisión dañada no falla: se queda la receta actual', async () => {
    const { w } = x;
    const id = await w.approved('duda', button('Duda'), { event: 'share' }, { site: 'roto' });
    await w.db.prepare('update recipes set review=? where id=?').bind(bad, id).run();
    assert.equal((await w.api('review', { method: 'POST', site: 'roto', body: { fp: 'duda', use: 'alternative' } })).status, 200);
    const r = await w.one('select event, review from recipes where id=?', id);
    assert.equal(r.event, 'share');
    assert.equal(r.review, null);
  });
  test('un sitio con la configuración dañada usa la configuración por defecto', async () => {
    const { w } = x;
    await w.collect({ site: 'sincfg', items: [{ fp: 'a', ctx: button('A') }] });
    await w.db.prepare("update sites set config=? where id='sincfg'").bind(bad).run();
    const r = await w.api('config', { site: 'sincfg' });
    assert.equal(r.status, 200);
    assert.equal(r.body.source, 'argoz');
  });
});
