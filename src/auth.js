// Acceso al dashboard: llaves de acceso (WebAuthn), sesiones, códigos de recuperación y alta del propietario.
// La firma de cada llave la comprueba @simplewebauthn/server; aquí se decide quién puede registrar una y cuánto dura su sesión.
// Quien aún no ha demostrado quién es nunca provoca escrituras: el reto viaja cifrado con el navegador y solo se anota al usarlo.
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { J, same, isObj } from './http.js';
import { readBody } from './body.js';
import { allowed } from './limit.js';
import { seal, open, b64u, installSalt } from './seal.js';

const MIN = 60e3;
export const HOUR = 60 * MIN;
const FLOW = 5 * MIN, // para completar un registro o una entrada
  FRESH = 10 * MIN, // cuánto vale una entrada para cambiar el propio acceso
  IDLE = 12 * HOUR,
  MAX = 7 * 24 * HOUR,
  FOREVER = 8.64e15;
const LOCAL = ['localhost', '127.0.0.1'];
export const isLocal = url => LOCAL.includes(url.hostname);

class Denied extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const deny = (status, message, extra) => {
  throw new Denied(status, message, extra);
};

export const random = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const hash = async text => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const state = async (env, k) => (await env.DB.prepare('select v from ai_state where k=?').bind(k).first())?.v ?? null;

// Una vez hay propietario deja de preguntarse: nunca se vuelve al acceso anterior.
let owned = false;
export async function hasOwner(env) {
  return (owned ||= !!(await env.DB.prepare("select 1 from users where role='owner' limit 1").first()));
}

// ---- Sesión ----
// En https, el prefijo __Host- impide que otro subdominio ponga o cambie la cookie. En local no hay https.
const cookieName = url => (url.protocol === 'https:' ? '__Host-argoz' : 'argoz');
const cookie = (url, value, maxAge) =>
  `${cookieName(url)}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${url.protocol === 'https:' ? '; Secure' : ''}`;
function sessionToken(req, url) {
  const name = cookieName(url) + '=';
  return (req.headers.get('cookie') || '')
    .split(/;\s*/)
    .find(c => c.startsWith(name))
    ?.slice(name.length);
}
// Quién hace la petición, o null. Se consulta en cada una: cerrar una sesión o quitar a alguien vale al momento.
export async function identify(req, env, url) {
  const token = sessionToken(req, url);
  if (!token) return null;
  const h = await hash(token),
    now = Date.now();
  const s = await env.DB.prepare(
    `select s.h, s.auth_at, s.seen_at, u.id, u.name, u.role from sessions s join users u on u.id=s.user_id
      where s.h=? and s.expires_at>? and s.seen_at>? and u.disabled_at is null`
  )
    .bind(h, now, now - IDLE)
    .first();
  if (!s) return null;
  // Si la base no admite más escrituras hoy, quien ya entró sigue dentro: solo se deja de alargar su sesión.
  if (now - s.seen_at > 10 * MIN)
    await env.DB.prepare('update sessions set seen_at=? where h=?')
      .bind(now, h)
      .run()
      .catch(() => {});
  return s;
}
// Un cambio solo se acepta desde el propio dashboard: otra página no puede enviarlo en nombre de quien tiene la sesión abierta.
export function sameOrigin(req, url) {
  const from = req.headers.get('sec-fetch-site');
  return from ? from === 'same-origin' : req.headers.get('origin') === url.origin;
}
// De quién es lo que se guarda, leído en el mismo lote que lo guarda. Si la sesión, la llave o el código se retiraron mientras la
// petición estaba en curso, sale null, la columna no lo admite y el lote entero falla.
const LIVE = {
  invite: '(select user_id from invites where h=?)',
  session: '(select s.user_id from sessions s join users u on u.id=s.user_id where s.h=? and u.disabled_at is null)',
  credential: '(select c.user_id from credentials c join users u on u.id=c.user_id where c.id=? and u.disabled_at is null)',
  code: '(select r.user_id from recovery r join users u on u.id=r.user_id where r.h=? and u.disabled_at is null)',
  user: '?'
};
async function newSession(env, url, by, id) {
  const token = random(32),
    now = Date.now();
  return {
    save: env.DB.prepare(`insert into sessions(h,user_id,created_at,auth_at,seen_at,expires_at) values(?,${LIVE[by]},?,?,?,?)`).bind(
      await hash(token),
      id,
      now,
      now,
      now,
      now + MAX
    ),
    headers: { 'set-cookie': cookie(url, token, MAX / 1000) }
  };
}

// ---- Piezas ----
// Quién hizo qué. Lee la sesión en el mismo lote: si ya no está, no se guarda nada de ese lote.
export const log = (env, me, action, detail = null) => record(env, action, detail, 'session', me.h);
const record = (env, action, detail, by, id) =>
  env.DB.prepare(`insert into audit(t,user_id,action,detail) values(?,${LIVE[by]},?,?)`).bind(Date.now(), id, action, detail);
// Anota algo que solo vale una vez. Va en el mismo lote que lo que autoriza: si ya estaba usado, el lote entero falla.
const spend = (env, h, until) => env.DB.prepare('insert into used(h,expires_at) values(?,?)').bind(h, until);
export async function once(env, statements, message) {
  try {
    await env.DB.batch(statements);
  } catch (e) {
    if (/NOT NULL/i.test(e.message)) deny(401, 'Tu acceso cambió mientras tanto. Vuelve a entrar.');
    if (/UNIQUE|constraint/i.test(e.message)) deny(409, message);
    throw e;
  }
}
// Clave del reto cifrado, que se entrega a cualquiera que abra la entrada.
async function flowKey(env) {
  const raw = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`flow|${await installSalt(env)}|${env.TOKEN_KEY || ''}|${env.ADMIN_TOKEN || ''}`)
  );
  return { TOKEN_KEY: btoa(String.fromCharCode(...new Uint8Array(raw))) };
}
const flowOf = async (env, kind, text) => {
  const f = typeof text === 'string' ? await open(await flowKey(env), text).catch(() => null) : null;
  if (!isObj(f) || f.kind !== kind || !(f.exp > Date.now())) deny(400, 'Se agotó el tiempo. Vuelve a intentarlo.');
  return f;
};
const device = (req, response) => {
  if (response?.authenticatorAttachment === 'cross-platform') return 'Móvil o llave externa';
  const ua = req.headers.get('user-agent') || '';
  return (ua.match(/iPhone|iPad|Android|Windows|Mac|Linux/) || ['Dispositivo'])[0];
};
// Las llaves quedan ligadas a la dirección donde se activó Argoz. En local se admite cualquier puerto.
async function place(env, url) {
  const origin = isLocal(url) ? url.origin : (await state(env, 'auth:origin')) || url.origin;
  if (origin !== url.origin) deny(409, `Entra desde ${origin}/dashboard`);
  return { origin, rpID: url.hostname };
}

async function registration(env, url, kind, user, extra = {}) {
  const known = (await env.DB.prepare('select id from credentials where user_id=?').bind(user.id).all()).results;
  const options = await generateRegistrationOptions({
    rpName: 'Argoz',
    rpID: url.hostname,
    userName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: extra.replace ? [] : known,
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
  });
  return J({ options, flow: await seal(await flowKey(env), { kind, user, ch: options.challenge, exp: Date.now() + FLOW, ...extra }) });
}
async function registered(req, env, url, flow, response, by, id) {
  const v = await verifyRegistrationResponse({
    response,
    expectedChallenge: flow.ch,
    expectedOrigin: url.origin,
    expectedRPID: url.hostname,
    requireUserVerification: true
  }).catch(() => null);
  if (!v?.verified) deny(400, 'No se pudo comprobar tu dispositivo. Vuelve a intentarlo.');
  const c = v.registrationInfo.credential,
    now = Date.now();
  return env.DB.prepare(
    `insert into credentials(id,user_id,public_key,counter,transports,name,created_at,used_at) values(?,${LIVE[by]},?,?,?,?,?,?)`
  ).bind(c.id, id, isoBase64URL.fromBuffer(c.publicKey), c.counter, JSON.stringify(c.transports || []), device(req, response), now, now);
}

// Diez códigos de 80 bits para entrar si se pierden los dispositivos. Solo se guarda su resumen y se muestran una vez.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const plain = code =>
  String(code || '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
async function newCodes(env, userId, by, id) {
  const codes = Array.from({ length: 10 }, () =>
    [...crypto.getRandomValues(new Uint8Array(16))].map((b, i) => (i && i % 4 === 0 ? '-' : '') + ALPHABET[b & 31]).join('')
  );
  const hashes = await Promise.all(codes.map(c => hash(plain(c))));
  return {
    codes,
    save: [
      env.DB.prepare('delete from recovery where user_id=?').bind(userId),
      ...hashes.map(h => env.DB.prepare(`insert into recovery(h,user_id) values(?,${LIVE[by]})`).bind(h, id))
    ]
  };
}

// Quién puede quedar como propietario: el enlace de un solo uso de `npm run access` (secreto SETUP_KEY, con su caducidad delante) o,
// mientras no haya propietario, la clave de la instalación. Con el enlace también se recupera una cuenta perdida.
async function authority(env, key) {
  if (typeof key !== 'string' || !key) return null;
  const h = await hash(key);
  if (env.SETUP_KEY && (await same(key, env.SETUP_KEY))) {
    const fresh = parseInt(key, 36) > Date.now();
    return fresh && !(await env.DB.prepare('select 1 from used where h=?').bind(h).first()) ? { h, setup: true } : null;
  }
  return env.ADMIN_TOKEN && !(await hasOwner(env)) && (await same(key, env.ADMIN_TOKEN)) ? { h: 'owner', setup: false } : null;
}
const BAD_LINK = 'Este enlace ya no sirve. Pide uno nuevo a quien instaló Argoz.';

const BAD_INVITE = 'Esta invitación ya no sirve. Pide otra a quien te invitó.';
const invitation = async (env, h) =>
  (await env.DB.prepare(
    'select i.user_id, i.name, u.id is not null known from invites i left join users u on u.id=i.user_id where i.h=? and i.expires_at>?'
  )
    .bind(h, Date.now())
    .first()) || deny(401, BAD_INVITE);

// ---- Rutas: /api/auth/… ----
const PUBLIC = {
  'claim/start': async ({ env, url, body }) => {
    const by = (await authority(env, body.key)) || deny(401, BAD_LINK);
    const owner = await env.DB.prepare("select id,name from users where role='owner' order by created_at limit 1").first();
    const name = String(body.name || '').trim();
    if (!owner && (!name || name.length > 60)) deny(400, 'Escribe tu nombre');
    return registration(env, url, 'claim', owner || { id: random(16), name }, { by, replace: !!owner });
  },
  'claim/finish': async ({ req, env, url, body }) => {
    const flow = await flowOf(env, 'claim', body.flow),
      { by, user } = flow;
    // El enlace pudo cambiarse o usarse mientras tanto.
    if (by.setup ? by.h !== (await hash(env.SETUP_KEY || '')) : await hasOwner(env)) deny(401, BAD_LINK);
    const credential = await registered(req, env, url, flow, body.response, 'user', user.id),
      session = await newSession(env, url, 'user', user.id),
      recovery = await newCodes(env, user.id, 'user', user.id),
      now = Date.now();
    await once(
      env,
      [
        spend(env, by.h, FOREVER),
        ...(by.setup && !flow.replace ? [spend(env, 'owner', FOREVER)] : []), // el primer propietario es uno solo, venga del enlace o de la clave
        // Recuperar la cuenta retira lo anterior: los dispositivos perdidos y las sesiones abiertas.
        env.DB.prepare('delete from credentials where user_id=?').bind(user.id),
        env.DB.prepare('delete from sessions where user_id=?').bind(user.id),
        flow.replace
          ? env.DB.prepare('update users set disabled_at=null where id=?').bind(user.id)
          : env.DB.prepare("insert into users(id,name,role,created_at) values(?,?,'owner',?)").bind(user.id, user.name, now),
        credential,
        ...recovery.save,
        session.save,
        env.DB.prepare("insert or replace into ai_state(k,v) values('auth:origin',?)").bind(url.origin),
        record(env, flow.replace ? 'propietario recuperado' : 'propietario creado', null, 'user', user.id)
      ],
      BAD_LINK
    );
    return J({ ok: 1, codes: recovery.codes }, 200, session.headers);
  },
  'login/start': async ({ env, url }) => {
    const { rpID } = await place(env, url);
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' }); // sin lista: no revela quién tiene cuenta
    return J({ options, flow: await seal(await flowKey(env), { kind: 'login', ch: options.challenge, exp: Date.now() + FLOW }) });
  },
  'login/finish': async ({ req, env, url, body }) => {
    const flow = await flowOf(env, 'login', body.flow),
      { origin, rpID } = await place(env, url),
      wrong = 'No se reconoce este dispositivo. Usa otro o un código de recuperación.';
    const c =
      (typeof body.response?.id === 'string' &&
        (await env.DB.prepare(
          'select c.*, u.id uid from credentials c join users u on u.id=c.user_id where c.id=? and u.disabled_at is null'
        )
          .bind(body.response.id)
          .first())) ||
      deny(401, wrong);
    const v = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: flow.ch,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: c.id, publicKey: isoBase64URL.toBuffer(c.public_key), counter: c.counter, transports: JSON.parse(c.transports) }
    }).catch(() => null);
    if (!v?.verified) deny(401, wrong);
    const session = await newSession(env, url, 'credential', c.id),
      old = sessionToken(req, url);
    await once(
      env,
      [
        spend(env, await hash(flow.ch), flow.exp),
        env.DB.prepare('update credentials set counter=?, used_at=? where id=?').bind(v.authenticationInfo.newCounter, Date.now(), c.id),
        env.DB.prepare('delete from sessions where h=?').bind(old ? await hash(old) : ''),
        session.save,
        record(env, 'entrada', c.name, 'credential', c.id)
      ],
      'Vuelve a intentarlo.'
    );
    return J({ ok: 1 }, 200, session.headers);
  },
  // Un código de recuperación no da acceso por sí solo: permite registrar un dispositivo nuevo, y se gasta al hacerlo.
  'recover/start': async ({ env, url, body }) => {
    await place(env, url);
    const code = await hash(plain(body.code));
    const user =
      (await env.DB.prepare('select u.id, u.name from recovery r join users u on u.id=r.user_id where r.h=? and u.disabled_at is null')
        .bind(code)
        .first()) || deny(401, 'Ese código no es correcto o ya se usó.');
    return registration(env, url, 'recover', user, { code });
  },
  'recover/finish': async ({ req, env, url, body }) => {
    const flow = await flowOf(env, 'recover', body.flow);
    await place(env, url);
    const live = await env.DB.prepare('select 1 from recovery r join users u on u.id=r.user_id where r.h=? and u.disabled_at is null')
      .bind(flow.code)
      .first();
    if (!live) deny(401, 'Ese código no es correcto o ya se usó.');
    const credential = await registered(req, env, url, flow, body.response, 'code', flow.code),
      session = await newSession(env, url, 'code', flow.code);
    await once(
      env,
      [
        spend(env, flow.code, FOREVER),
        env.DB.prepare('delete from sessions where user_id=?').bind(flow.user.id),
        credential,
        session.save,
        env.DB.prepare('delete from recovery where h=?').bind(flow.code),
        record(env, 'entrada con código de recuperación', null, 'user', flow.user.id)
      ],
      'Ese código no es correcto o ya se usó.'
    );
    return J({ ok: 1 }, 200, session.headers);
  },
  // Una invitación (o el enlace nuevo que el propietario da a quien perdió su acceso) registra el primer dispositivo de esa persona.
  'invite/start': async ({ env, url, body }) => {
    await place(env, url);
    const h = await hash(String(body.key || '')),
      i = await invitation(env, h);
    return registration(env, url, 'invite', { id: i.user_id, name: i.name }, { h, replace: true });
  },
  'invite/finish': async ({ req, env, url, body }) => {
    const flow = await flowOf(env, 'invite', body.flow),
      { h, user } = flow;
    await place(env, url);
    const i = await invitation(env, h),
      credential = await registered(req, env, url, flow, body.response, 'invite', h),
      session = await newSession(env, url, 'invite', h),
      recovery = await newCodes(env, user.id, 'invite', h);
    await once(
      env,
      [
        spend(env, h, FOREVER),
        ...(i.known
          ? ['credentials', 'sessions'].map(t => env.DB.prepare(`delete from ${t} where user_id=?`).bind(user.id))
          : [
              env.DB.prepare('insert into users(id,name,role,created_at) values(?,?,(select role from invites where h=?),?)').bind(
                user.id,
                i.name,
                h,
                Date.now()
              ),
              env.DB.prepare(
                'insert into access(user_id,scope) select i.user_id, j.value from invites i, json_each(i.scopes) j where i.h=?'
              ).bind(h)
            ]),
        credential,
        ...recovery.save,
        session.save,
        record(env, i.known ? 'acceso renovado' : 'invitación aceptada', null, 'invite', h),
        env.DB.prepare('delete from invites where user_id=?').bind(user.id)
      ],
      BAD_INVITE
    );
    return J({ ok: 1, codes: recovery.codes }, 200, session.headers);
  }
};
// Con sesión. Las de FRESH_ONLY piden además haber entrado hace poco: una sesión olvidada no basta para cambiar el acceso.
const FRESH_ONLY = ['device/start', 'device/finish', 'device/remove', 'codes'];
const PRIVATE = {
  'device/start': ({ env, url, me }) => registration(env, url, 'device', { id: me.id, name: me.name }),
  'device/finish': async ({ req, env, url, body, me }) => {
    const flow = await flowOf(env, 'device', body.flow);
    if (flow.user.id !== me.id) deny(403, 'No permitido');
    await once(
      env,
      [
        spend(env, await hash(flow.ch), flow.exp),
        await registered(req, env, url, flow, body.response, 'session', me.h),
        log(env, me, 'dispositivo añadido', device(req, body.response))
      ],
      'Ese dispositivo ya estaba añadido.'
    );
    return J({ ok: 1 });
  },
  'device/remove': async ({ env, body, me }) => {
    // En una sola instrucción, para que dos peticiones a la vez no dejen la cuenta sin dispositivos.
    const r = await env.DB.prepare(
      'delete from credentials where id=? and user_id=? and (select count(*) from credentials where user_id=?)>1 and exists(select 1 from sessions where h=?) returning name'
    )
      .bind(String(body.id || ''), me.id, me.id, me.h)
      .first();
    if (!r) deny(400, 'No se puede quitar tu único dispositivo. Añade otro antes.');
    await env.DB.batch([
      env.DB.prepare('delete from sessions where user_id=? and h<>?').bind(me.id, me.h),
      log(env, me, 'dispositivo quitado', r.name)
    ]);
    return J({ ok: 1 });
  },
  'codes': async ({ env, me }) => {
    const { codes, save } = await newCodes(env, me.id, 'session', me.h);
    await once(env, [...save, log(env, me, 'códigos de recuperación nuevos')], 'Vuelve a intentarlo.');
    return J({ codes });
  },
  'logout': async ({ env, url, body, me }) => {
    await env.DB.prepare(body.all ? 'delete from sessions where user_id=?' : 'delete from sessions where h=?')
      .bind(body.all ? me.id : me.h)
      .run();
    return J({ ok: 1 }, 200, { 'set-cookie': cookie(url, '', 0) });
  }
};

const READS = {
  state: async ({ env, me }) => {
    const owner = await hasOwner(env);
    return J({ owner, open: !env.ADMIN_TOKEN && !owner, user: me && { name: me.name, role: me.role } });
  },
  devices: async ({ env, me }) => {
    if (!me) deny(401, 'unauthorized');
    const devices = (
      await env.DB.prepare('select id,name,created_at,used_at from credentials where user_id=? order by created_at').bind(me.id).all()
    ).results;
    const { n } = await env.DB.prepare('select count(*) n from recovery where user_id=?').bind(me.id).first();
    return J({ name: me.name, devices, codes: n });
  }
};
// Lo que comprueba toda ruta de acceso y de equipo, en este orden: que exista, de dónde viene, quién la pide y qué puede hacer.
// reads: con GET. open y closed: con POST, sin sesión y con ella. fresh: piden además haber entrado hace poco. owner: solo el propietario.
export async function dispatch(req, env, url, { name, reads, open = {}, closed, fresh = [], owner = false }) {
  const pick = table => Object.hasOwn(table, name) && table[name];
  const check = me => {
    if (!me) deny(401, 'unauthorized');
    if (owner && me.role !== 'owner') deny(403, 'Solo puede hacerlo el propietario');
  };
  try {
    if (!env.ADMIN_TOKEN && !isLocal(url)) deny(503, 'Falta activar Argoz');
    if (req.method === 'GET') {
      const read = pick(reads) || deny(404, 'not found'),
        me = await identify(req, env, url);
      if (owner) check(me);
      return await read({ env, url, me });
    }
    const anyone = pick(open),
      route = anyone || pick(closed) || deny(404, 'not found');
    if (req.method !== 'POST') deny(405, 'método no permitido');
    if (!sameOrigin(req, url)) deny(403, 'origen no permitido');
    if (anyone && !(await allowed(env, req, 'auth', 100))) deny(429, 'Demasiados intentos. Espera un minuto.');
    // Primero el cuerpo y después la sesión: quien envía el cuerpo despacio no conserva un acceso que ya se le quitó.
    let body = null;
    try {
      body = JSON.parse(await readBody(req, 50000, 50000));
    } catch (e) {
      /* se responde abajo */
    }
    const me = anyone ? null : await identify(req, env, url);
    if (!anyone) check(me);
    if (fresh.includes(name) && Date.now() - me.auth_at > FRESH) deny(403, 'Confirma que eres tú', { again: true });
    if (!isObj(body)) deny(400, 'cuerpo inválido');
    return await route({ req, env, url, body, me });
  } catch (e) {
    if (e instanceof Denied) return J({ error: e.message, ...e.extra }, e.status);
    throw e;
  }
}
export const auth = (req, env, url) =>
  dispatch(req, env, url, {
    name: url.pathname.slice('/api/auth/'.length),
    reads: READS,
    open: PUBLIC,
    closed: PRIVATE,
    fresh: FRESH_ONLY
  });
// Si puede ver ese sitio. Se consulta en cada petición: cambiar lo asignado vale al momento.
export async function sees(env, me, site) {
  if (me.role === 'owner') return true;
  return !!(await env.DB.prepare(`select 1 from sites s where s.id=? and ${ASSIGNED}`).bind(site, me.id).first());
}
// Los sitios `s` asignados a una persona. Uno sin cliente no se ve aunque quedara anotado.
export const ASSIGNED =
  "s.client_id is not null and exists(select 1 from access a where a.user_id=? and a.scope in ('c:'||s.client_id,'s:'||s.id))";
// Limpieza diaria: lo que ya caducó.
export const purge = env => [
  env.DB.prepare('delete from sessions where expires_at<? or seen_at<?').bind(Date.now(), Date.now() - IDLE),
  env.DB.prepare('delete from invites where expires_at<?').bind(Date.now()),
  env.DB.prepare('delete from used where expires_at<?').bind(Date.now()),
  env.DB.prepare('delete from audit where t<?').bind(Date.now() - 365 * 24 * HOUR)
];
