// Quién entra al dashboard: alta del propietario, llaves de acceso, sesión y recuperación, y lo que debe fallar.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { TOKEN, worker } from './helpers/worker.js';
import { authenticator, visitor } from './helpers/passkey.js';

const link = (minutes = 60) => (Date.now() + minutes * 60e3).toString(36) + '.enlace-de-prueba-largo';
// Un Worker para cada grupo, con su enlace de un solo uso.
function make(options = {}) {
  const x = {};
  before(async () => {
    x.key = link();
    x.w = await worker({ bindings: { SETUP_KEY: x.key }, ...options });
  });
  after(() => x.w.stop());
  return x;
}
// Una instalación con su propietaria dentro.
async function owned(x) {
  const ana = visitor(x.w),
    device = authenticator();
  const r = await ana.register('claim', device, { key: x.key, name: 'Ana' });
  assert.equal(r.status, 200);
  return { ana, device, codes: r.body.codes };
}
const count = async (w, table) => (await w.one(`select count(*) n from ${table}`)).n;

describe('alta del propietario', () => {
  const x = make();
  test('sin el enlace nadie puede quedarse con la instalación, y probar no escribe nada', async () => {
    const eva = visitor(x.w);
    for (const key of [undefined, '', 'otra', x.key + 'x', TOKEN + 'x', { a: 1 }])
      assert.equal((await eva.register('claim', authenticator(), { key, name: 'Eva' })).status, 401);
    assert.deepEqual((await eva.call('auth/state')).body, { owner: false, open: false, user: null });
    for (const t of ['users', 'credentials', 'sessions', 'used', 'audit']) assert.equal(await count(x.w, t), 0, t);
  });
  test('dos personas con el mismo enlace a la vez: solo una queda como propietaria', async () => {
    const people = [visitor(x.w), visitor(x.w)],
      devices = [authenticator(), authenticator()];
    const starts = await Promise.all(people.map((p, i) => p.call('auth/claim/start', { key: x.key, name: 'P' + i })));
    const ends = await Promise.all(
      people.map((p, i) => p.call('auth/claim/finish', { flow: starts[i].body.flow, response: devices[i].create(starts[i].body.options) }))
    );
    assert.deepEqual(ends.map(r => r.status === 200).sort(), [false, true]);
    assert.equal(await count(x.w, 'users'), 1);
    assert.equal(await count(x.w, 'credentials'), 1);
  });
  test('después, ni el enlace usado ni la clave de la instalación dan acceso', async () => {
    const eva = visitor(x.w);
    for (const key of [x.key, TOKEN]) assert.equal((await eva.register('claim', authenticator(), { key, name: 'Eva' })).status, 401);
    assert.equal((await x.w.api('config')).status, 401);
    assert.equal((await x.w.api('config', { method: 'PUT', body: { prefix: 'x' } })).status, 401);
  });
});

test('un enlace caducado no sirve', async () => {
  const key = link(-1),
    w = await worker({ bindings: { SETUP_KEY: key } });
  try {
    assert.equal((await visitor(w).register('claim', authenticator(), { key, name: 'Ana' })).status, 401);
  } finally {
    await w.stop();
  }
});

test('una instalación anterior se activa con su clave, y hasta entonces funciona como siempre', async () => {
  const w = await worker();
  try {
    assert.equal((await w.api('config')).status, 200);
    assert.equal((await visitor(w).register('claim', authenticator(), { key: TOKEN, name: 'Ana' })).status, 200);
    assert.equal((await w.api('config')).status, 401);
  } finally {
    await w.stop();
  }
});

describe('entrada con llave de acceso', () => {
  const x = make();
  let ana, device;
  before(async () => ({ ana, device } = await owned(x)));

  test('el dispositivo registrado entra; uno desconocido, no', async () => {
    const v = visitor(x.w);
    assert.equal((await v.call('config')).status, 401);
    assert.equal((await v.login(authenticator())).status, 401);
    assert.equal((await v.login(device)).status, 200);
    assert.equal((await v.call('config')).status, 200);
    assert.deepEqual((await v.call('auth/state')).body.user, { name: 'Ana', role: 'owner' });
  });
  test('se rechaza una firma de otra página, de otro dominio, sin huella ni PIN, o con otra llave', async () => {
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    for (const bad of [{ origin: 'https://copia.test' }, { rpId: 'copia.test' }, { verified: false }, { key: other }]) {
      const v = visitor(x.w);
      assert.equal((await v.login(device, bad)).status, 401, JSON.stringify(Object.keys(bad)));
      assert.equal((await v.call('config')).status, 401);
    }
  });
  test('una respuesta capturada no se puede repetir, ni usar con otro reto', async () => {
    const v = visitor(x.w),
      start = (await v.call('auth/login/start', {})).body,
      response = device.get(start.options);
    assert.equal((await v.call('auth/login/finish', { flow: start.flow, response })).status, 200);
    const thief = visitor(x.w);
    assert.notEqual((await thief.call('auth/login/finish', { flow: start.flow, response })).status, 200);
    const next = (await thief.call('auth/login/start', {})).body;
    assert.equal((await thief.call('auth/login/finish', { flow: next.flow, response })).status, 401);
    assert.equal(thief.cookie, '');
  });
  test('un reto manipulado, de otra operación o caducado no vale', async () => {
    const v = visitor(x.w),
      start = (await v.call('auth/login/start', {})).body,
      response = device.get(start.options);
    const add = (await ana.call('auth/device/start', {})).body;
    for (const flow of [undefined, 'x.y', start.flow.slice(0, -4) + 'AAAA', add.flow])
      assert.equal((await v.call('auth/login/finish', { flow, response })).status, 400);
  });
  test('pedir la entrada muchas veces no escribe en la base', async () => {
    const before = await Promise.all(['used', 'sessions', 'audit'].map(t => count(x.w, t)));
    for (let i = 0; i < 5; i++) await visitor(x.w).call('auth/login/start', {});
    assert.deepEqual(await Promise.all(['used', 'sessions', 'audit'].map(t => count(x.w, t))), before);
  });
  test('otra página no puede enviar cambios con la sesión abierta', async () => {
    for (const headers of [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-site': '', 'origin': 'https://mala.test' },
      { 'sec-fetch-site': '' }
    ]) {
      assert.equal((await ana.call('config', { prefix: 'mal' }, { method: 'PUT', headers })).status, 403);
      assert.equal((await ana.call('auth/logout', {}, { headers })).status, 403);
    }
    assert.equal((await ana.call('config', { prefix: 'bien_' }, { method: 'PUT' })).status, 200);
    assert.equal((await ana.call('config')).body.prefix, 'bien_');
  });
  test('ninguna ruta de la API responde sin sesión', async () => {
    const { METHODS } = await import('../src/routes.js');
    const eva = visitor(x.w);
    eva.cookie = 'argoz=inventada';
    for (const [path, methods] of Object.entries(METHODS))
      for (const method of methods)
        assert.equal((await eva.call(path, method === 'GET' ? undefined : {}, { method })).status, 401, method + ' ' + path);
    for (const path of ['auth/devices', 'chatgpt/status']) assert.equal((await eva.call(path)).status, 401, path);
    for (const path of ['device/start', 'device/finish', 'device/remove', 'codes', 'logout'])
      assert.equal((await eva.call('auth/' + path, {})).status, 401, path);
  });
});

describe('sesión', () => {
  const x = make();
  let ana, device;
  before(async () => ({ ana, device } = await owned(x)));

  test('la cookie no la lee la página ni viaja a otros sitios, y en https lleva el prefijo __Host-', async () => {
    const r = await visitor(x.w).login(device);
    assert.match(r.set, /^argoz=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
    const w = await worker({ bindings: { SETUP_KEY: x.key } });
    try {
      const v = visitor(w, { base: 'https://argoz.test' });
      const c = await v.register('claim', authenticator(), { key: x.key, name: 'Ana' });
      assert.match(c.set, /^__Host-argoz=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
      // En otra dirección de la misma instalación no se entra: dice cuál es la buena.
      const r = await visitor(w, { base: 'https://otra.test' }).call('auth/login/start', {});
      assert.equal(r.status, 409);
      assert.match(r.body.error, /https:\/\/argoz\.test\/dashboard/);
    } finally {
      await w.stop();
    }
  });
  test('en la base no queda nada con lo que entrar', async () => {
    const token = ana.cookie.split('=')[1];
    for (const t of ['sessions', 'used', 'recovery', 'audit', 'users', 'ai_state']) {
      const text = JSON.stringify(await x.w.all('select * from ' + t));
      assert.ok(!text.includes(token) && !text.includes(x.key), t);
    }
  });
  test('caduca por falta de uso y por antigüedad', async () => {
    for (const change of ['seen_at=seen_at-13*3600000', 'expires_at=1']) {
      const v = visitor(x.w);
      await v.login(device);
      assert.equal((await v.call('config')).status, 200);
      await x.w.db.prepare(`update sessions set ${change}`).run();
      assert.equal((await v.call('config')).status, 401, change);
      await x.w.db.prepare('delete from sessions').run();
    }
  });
  test('cerrar sesión, o cerrarlas todas, vale al momento; a quien se desactiva también', async () => {
    const [a, b, c] = [visitor(x.w), visitor(x.w), visitor(x.w)];
    for (const v of [a, b, c]) await v.login(device);
    const old = a.cookie;
    assert.equal((await a.call('auth/logout', {})).status, 200);
    a.cookie = old;
    assert.equal((await a.call('config')).status, 401);
    assert.equal((await b.call('config')).status, 200);
    await b.call('auth/logout', { all: true });
    assert.equal((await c.call('config')).status, 401);
    await c.login(device);
    await x.w.db.prepare('update users set disabled_at=1').run();
    assert.equal((await c.call('config')).status, 401);
    assert.equal((await visitor(x.w).login(device)).status, 401);
    await x.w.db.prepare('update users set disabled_at=null').run();
  });
});

describe('dispositivos y recuperación', () => {
  const x = make();
  let ana, device, codes;
  before(async () => ({ ana, device, codes } = await owned(x)));

  test('cambiar el acceso pide haber entrado hace poco', async () => {
    await x.w.db.prepare('update sessions set auth_at=auth_at-11*60000').run();
    for (const path of ['device/start', 'device/remove', 'codes']) {
      const r = await ana.call('auth/' + path, {});
      assert.deepEqual([r.status, r.body.again], [403, true], path);
    }
    assert.equal((await ana.call('config')).status, 200);
    await ana.login(device);
  });
  test('se añade un segundo dispositivo, entra, y el único que queda no se puede quitar', async () => {
    const phone = authenticator();
    assert.equal((await ana.call('auth/device/remove', { id: device.id })).status, 400);
    assert.equal((await ana.register('device', phone, {}, { authenticatorAttachment: 'cross-platform' })).status, 200);
    const list = (await ana.call('auth/devices')).body;
    assert.deepEqual([list.devices.length, list.codes, list.devices[1].name], [2, 10, 'Móvil o llave externa']);
    assert.ok(!JSON.stringify(list).includes('public_key'));
    const v = visitor(x.w);
    assert.equal((await v.login(phone)).status, 200);
    // Al quitarlo se cierra su sesión y ya no entra.
    assert.equal((await ana.call('auth/device/remove', { id: phone.id })).status, 200);
    assert.equal((await v.call('config')).status, 401);
    assert.equal((await visitor(x.w).login(phone)).status, 401);
    assert.equal((await ana.call('config')).status, 200);
  });
  test('un código de recuperación registra un dispositivo nuevo una sola vez y cierra las demás sesiones', async () => {
    const v = visitor(x.w),
      fresh = authenticator();
    assert.equal((await v.register('recover', authenticator(), { code: 'AAAA-AAAA-AAAA-AAAA' })).status, 401);
    assert.equal((await v.register('recover', fresh, { code: codes[0].toLowerCase().replaceAll('-', ' ') })).status, 200);
    assert.equal((await v.call('config')).status, 200);
    assert.equal((await ana.call('config')).status, 401);
    assert.equal((await visitor(x.w).register('recover', authenticator(), { code: codes[0] })).status, 401);
    assert.equal((await visitor(x.w).login(fresh)).status, 200);
    await ana.login(device);
  });
  test('el mismo código a la vez en dos sitios solo vale en uno', async () => {
    const r = await Promise.all([1, 2].map(() => visitor(x.w).register('recover', authenticator(), { code: codes[1] })));
    assert.equal(r.filter(y => y.status === 200).length, 1);
    await ana.login(device);
  });
  test('pedir códigos nuevos anula los anteriores', async () => {
    const r = await ana.call('auth/codes', {});
    assert.equal(new Set(r.body.codes).size, 10);
    for (const c of r.body.codes) assert.match(c, /^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
    assert.equal((await visitor(x.w).register('recover', authenticator(), { code: codes[2] })).status, 401);
    codes = r.body.codes;
  });
  test('queda registrado quién hizo qué', async () => {
    const actions = (await x.w.all('select action from audit order by t')).map(a => a.action);
    for (const a of ['propietario creado', 'entrada', 'dispositivo añadido', 'dispositivo quitado', 'entrada con código de recuperación'])
      assert.ok(actions.includes(a), a);
  });
});

describe('un acceso retirado con la petición a medias', () => {
  const x = make();
  let ana, device, codes;
  before(async () => ({ ana, device, codes } = await owned(x)));
  // Una petición que ya empezó pero cuyo cuerpo aún no termina de llegar.
  const slow = (cookie, path) => {
    let control;
    const body = new ReadableStream({
      start(c) {
        control = c;
        c.enqueue(new TextEncoder().encode(' '));
      }
    });
    const reply = x.w.mf.dispatchFetch('http://localhost/api/' + path, {
      method: 'POST',
      duplex: 'half',
      headers: { cookie, 'sec-fetch-site': 'same-origin' },
      body
    });
    return async data => {
      control.enqueue(new TextEncoder().encode(JSON.stringify(data)));
      control.close();
      return (await reply).status;
    };
  };

  test('cerrar todas las sesiones frena también lo que estaba llegando', async () => {
    const thief = visitor(x.w),
      extra = authenticator();
    await thief.login(device);
    const start = (await thief.call('auth/device/start', {})).body;
    const pending = ['auth/device/finish', 'auth/codes', 'rename'].map(path => slow(thief.cookie, path));
    await new Promise(r => setTimeout(r, 300)); // que lleguen al Worker antes del cierre
    assert.equal((await ana.call('auth/logout', { all: true })).status, 200);
    const [finish, fresh, rename] = pending;
    assert.equal(await finish({ flow: start.flow, response: extra.create(start.options) }), 401);
    assert.equal(await fresh({}), 401);
    assert.equal(await rename({ event: 'a', out: 'b' }), 401);
    assert.equal((await visitor(x.w).login(extra)).status, 401);
    await ana.login(device);
    assert.equal((await ana.call('auth/devices')).body.codes, 10);
    assert.equal((await visitor(x.w).register('recover', authenticator(), { code: codes[0] })).status, 200, 'los códigos no cambiaron');
    await ana.login(device);
  });
  // El último instante: ya se comprobó todo y se está guardando. Un disparador de la base retira el acceso justo ahí.
  test('si se retira mientras se guarda, no se guarda nada', async () => {
    const during = async (table, on, action) => {
      await x.w.db.prepare(`create trigger corte before insert on ${on} begin delete from ${table}; end`).run();
      try {
        return (await action()).status;
      } finally {
        await x.w.db.prepare('drop trigger corte').run();
      }
    };
    const tables = ['credentials', 'sessions', 'recovery', 'audit'],
      before = await Promise.all(tables.map(t => count(x.w, t)));
    assert.equal(await during('credentials', 'used', () => visitor(x.w).login(device)), 401);
    assert.equal(await during('sessions', 'used', () => ana.register('device', authenticator())), 401);
    assert.equal(await during('recovery', 'used', () => visitor(x.w).register('recover', authenticator(), { code: codes[1] })), 401);
    assert.equal(await during('sessions', 'recovery', () => ana.call('auth/codes', {})), 401);
    assert.deepEqual(await Promise.all(tables.map(t => count(x.w, t))), before);
  });
  test('si la base no admite más escrituras, quien ya entró sigue dentro', async () => {
    await x.w.db.prepare('update sessions set seen_at=seen_at-11*60000').run();
    await x.w.db.prepare("create trigger lleno before update on sessions begin select raise(abort,'sin escrituras'); end").run();
    try {
      assert.equal((await ana.call('config')).status, 200);
    } finally {
      await x.w.db.prepare('drop trigger lleno').run();
    }
  });
});

test('en local y sin clave, otra página abierta en el navegador no puede usar la API', async () => {
  const w = await worker({ bindings: { ADMIN_TOKEN: '' } });
  try {
    const send = (headers, method = 'POST') =>
      w.fetch('/api/' + (method === 'GET' ? 'config' : 'rename'), {
        method,
        headers,
        body: method === 'GET' ? undefined : '{"event":"a","out":"b"}'
      });
    for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://mala.test' }])
      for (const method of ['GET', 'POST']) assert.equal((await send(headers, method)).status, 403, JSON.stringify(headers) + method);
    assert.equal((await send({ 'sec-fetch-site': 'same-origin', 'origin': 'http://localhost' })).status, 200);
    assert.equal((await send({})).status, 200, 'una herramienta de consola');
  } finally {
    await w.stop();
  }
});

test('un enlace nuevo recupera la cuenta del propietario y retira sus dispositivos y sesiones anteriores', async () => {
  const x = { key: link() };
  x.w = await worker({ bindings: { SETUP_KEY: x.key } });
  try {
    const { ana, device } = await owned(x);
    // El enlace nuevo: el secreto cambia, así que el anterior deja de estar anotado como usado.
    await x.w.db.prepare("delete from used where h<>'owner'").run();
    const v = visitor(x.w),
      fresh = authenticator();
    assert.equal((await v.register('claim', fresh, { key: x.key })).status, 200);
    assert.equal(await count(x.w, 'users'), 1);
    assert.deepEqual((await v.call('auth/state')).body.user, { name: 'Ana', role: 'owner' });
    assert.equal((await ana.call('config')).status, 401);
    assert.equal((await visitor(x.w).login(device)).status, 401);
  } finally {
    await x.w.stop();
  }
});

test('sin clave de instalación, fuera de local no hay acceso ni alta', async () => {
  const w = await worker({ bindings: { ADMIN_TOKEN: '', SETUP_KEY: link() } });
  try {
    const v = visitor(w, { base: 'https://argoz.test' });
    for (const r of [await v.call('auth/state'), await v.call('auth/claim/start', { key: '', name: 'Eva' }), await v.call('config')])
      assert.equal(r.status, 503);
  } finally {
    await w.stop();
  }
});
