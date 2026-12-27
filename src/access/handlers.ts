// Rutas de acceso (/api/auth/…): alta del propietario, entrada, recuperación, invitaciones y dispositivos propios.
// Qué exige cada una lo declara la tabla de rutas (src/app/routes.ts).
import type { Member, Visitor } from '../app/door.ts';
import { exists, one } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { deny, J, same } from '../platform/http.ts';
import { random } from '../platform/seal.ts';
import { isNumber, isObj, isText, shape } from '../shared/guards.ts';
import { FOREVER, log, once, record, spend } from './live.ts';
import {
  authenticated,
  authentication,
  device,
  flowOf,
  flowUser,
  isCredential,
  isUser,
  place,
  registered,
  registration,
  type User
} from './passkeys.ts';
import { codeHash, newCodes } from './recovery.ts';
import { hash, hasOwner, newSession, noCookie, sessionToken } from './session.ts';

const BAD_LINK = 'Este enlace ya no sirve. Pide uno nuevo a quien instaló Argoz.';
const BAD_INVITE = 'Esta invitación ya no sirve. Pide otra a quien te invitó.';
const BAD_CODE = 'Ese código no es correcto o ya se usó.';
const BAD_DEVICE = 'No se reconoce este dispositivo. Usa otro o un código de recuperación.';
const AGAIN = 'Vuelve a intentarlo.';
const forget = (env: Env, table: 'credentials' | 'sessions', user: string): D1PreparedStatement =>
  env.DB.prepare(`delete from ${table} where user_id=?`).bind(user);

// ---- Quedar como propietario ----
// Quién puede: el enlace de un solo uso de `npm run access` (secreto SETUP_KEY, con su caducidad delante) o, mientras no haya
// propietario, la clave de la instalación. Con el enlace también se recupera una cuenta perdida.
async function authority(env: Env, key: unknown): Promise<{ h: string; setup: boolean } | null> {
  if (!isText(key) || !key) return null;
  const h = await hash(key);
  if (env.SETUP_KEY && (await same(key, env.SETUP_KEY))) {
    const fresh = parseInt(key, 36) > Date.now();
    return fresh && !(await exists(env.DB.prepare('select 1 from used where h=?').bind(h))) ? { h, setup: true } : null;
  }
  return env.ADMIN_TOKEN && !(await hasOwner(env)) && (await same(key, env.ADMIN_TOKEN)) ? { h: 'owner', setup: false } : null;
}
export async function claimStart({ env, url, body }: Visitor): Promise<Response> {
  const by = (await authority(env, body.key)) || deny(401, BAD_LINK);
  const owner = await one(env.DB.prepare("select id,name from users where role='owner' order by created_at limit 1"), isUser);
  const name = String(body.name || '').trim();
  if (!owner && (!name || name.length > 60)) deny(400, 'Escribe tu nombre');
  return registration(env, url, 'claim', owner || { id: random(16), name }, { by, replace: !!owner });
}
export async function claimFinish(v: Visitor): Promise<Response> {
  const { env, url, body } = v,
    flow = await flowOf(env, 'claim', body.flow),
    user = flowUser(flow),
    by = isObj(flow.by) && isText(flow.by.h) ? { h: flow.by.h, setup: flow.by.setup === true } : deny(401, BAD_LINK);
  // El enlace pudo cambiarse o usarse mientras tanto.
  if (by.setup ? by.h !== (await hash(env.SETUP_KEY || '')) : await hasOwner(env)) deny(401, BAD_LINK);
  const credential = await registered(v, flow, body.response, 'user', user.id),
    session = await newSession(env, url, 'user', user.id),
    recovery = await newCodes(env, user.id, 'user', user.id);
  await once(
    env,
    [
      spend(env, by.h, FOREVER),
      ...(by.setup && !flow.replace ? [spend(env, 'owner', FOREVER)] : []), // el primer propietario es uno solo, venga del enlace o de la clave
      // Recuperar la cuenta retira lo anterior: los dispositivos perdidos y las sesiones abiertas.
      forget(env, 'credentials', user.id),
      forget(env, 'sessions', user.id),
      flow.replace
        ? env.DB.prepare('update users set disabled_at=null where id=?').bind(user.id)
        : env.DB.prepare("insert into users(id,name,role,created_at) values(?,?,'owner',?)").bind(user.id, user.name, Date.now()),
      credential,
      ...recovery.save,
      session.save,
      env.DB.prepare("insert or replace into ai_state(k,v) values('auth:origin',?)").bind(url.origin),
      record(env, flow.replace ? 'propietario recuperado' : 'propietario creado', null, 'user', user.id)
    ],
    BAD_LINK
  );
  return J({ ok: 1, codes: recovery.codes }, 200, session.headers);
}

// ---- Entrar ----
export async function loginStart({ env, url }: Visitor): Promise<Response> {
  await place(env, url);
  return authentication(env, url);
}
export async function loginFinish({ req, env, url, body }: Visitor): Promise<Response> {
  const flow = await flowOf(env, 'login', body.flow);
  await place(env, url);
  const id = isObj(body.response) && isText(body.response.id) ? body.response.id : deny(401, BAD_DEVICE);
  const c =
    (await one(
      env.DB.prepare('select c.* from credentials c join users u on u.id=c.user_id where c.id=? and u.disabled_at is null').bind(id),
      isCredential
    )) || deny(401, BAD_DEVICE);
  const counter = (await authenticated(url, flow, body.response, c)) ?? deny(401, BAD_DEVICE);
  const session = await newSession(env, url, 'credential', c.id),
    old = sessionToken(req, url);
  await once(
    env,
    [
      spend(env, await hash(flow.ch), flow.exp),
      env.DB.prepare('update credentials set counter=?, used_at=? where id=?').bind(counter, Date.now(), c.id),
      env.DB.prepare('delete from sessions where h=?').bind(old ? await hash(old) : ''),
      session.save,
      record(env, 'entrada', c.name, 'credential', c.id)
    ],
    AGAIN
  );
  return J({ ok: 1 }, 200, session.headers);
}

// ---- Código de recuperación ----
// No da acceso por sí solo: permite registrar un dispositivo nuevo, y se gasta al hacerlo.
const codeOwner = (env: Env, code: string): Promise<User | null> =>
  one(
    env.DB.prepare('select u.id, u.name from recovery r join users u on u.id=r.user_id where r.h=? and u.disabled_at is null').bind(code),
    isUser
  );
export async function recoverStart({ env, url, body }: Visitor): Promise<Response> {
  await place(env, url);
  const code = await codeHash(body.code),
    user = (await codeOwner(env, code)) || deny(401, BAD_CODE);
  return registration(env, url, 'recover', user, { code });
}
export async function recoverFinish(v: Visitor): Promise<Response> {
  const { env, url, body } = v,
    flow = await flowOf(env, 'recover', body.flow),
    code = isText(flow.code) ? flow.code : deny(401, BAD_CODE),
    user = flowUser(flow);
  await place(env, url);
  if (!(await codeOwner(env, code))) deny(401, BAD_CODE);
  const credential = await registered(v, flow, body.response, 'code', code),
    session = await newSession(env, url, 'code', code);
  await once(
    env,
    [
      spend(env, code, FOREVER),
      forget(env, 'sessions', user.id),
      credential,
      session.save,
      env.DB.prepare('delete from recovery where h=?').bind(code),
      record(env, 'entrada con código de recuperación', null, 'user', user.id)
    ],
    BAD_CODE
  );
  return J({ ok: 1 }, 200, session.headers);
}

// ---- Invitación ----
// Ella, o el enlace nuevo que el propietario da a quien perdió su acceso, registra el primer dispositivo de esa persona.
const isInvite = shape({ user_id: isText, name: isText, known: isNumber });
const invitation = async (env: Env, h: string) =>
  (await one(
    env.DB.prepare(
      'select i.user_id, i.name, u.id is not null known from invites i left join users u on u.id=i.user_id where i.h=? and i.expires_at>?'
    ).bind(h, Date.now()),
    isInvite
  )) || deny(401, BAD_INVITE);
export async function inviteStart({ env, url, body }: Visitor): Promise<Response> {
  await place(env, url);
  const h = await hash(String(body.key || '')),
    i = await invitation(env, h);
  return registration(env, url, 'invite', { id: i.user_id, name: i.name }, { h, replace: true });
}
export async function inviteFinish(v: Visitor): Promise<Response> {
  const { env, url, body } = v,
    flow = await flowOf(env, 'invite', body.flow),
    h = isText(flow.h) ? flow.h : deny(401, BAD_INVITE),
    user = flowUser(flow);
  await place(env, url);
  const i = await invitation(env, h),
    credential = await registered(v, flow, body.response, 'invite', h),
    session = await newSession(env, url, 'invite', h),
    recovery = await newCodes(env, user.id, 'invite', h);
  await once(
    env,
    [
      spend(env, h, FOREVER),
      ...(i.known
        ? [forget(env, 'credentials', user.id), forget(env, 'sessions', user.id)]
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

// ---- Con sesión: los dispositivos y códigos propios ----
export const deviceStart = ({ env, url, me }: Member): Promise<Response> => registration(env, url, 'device', { id: me.id, name: me.name });
export async function deviceFinish(m: Member): Promise<Response> {
  const { req, env, body, me } = m,
    flow = await flowOf(env, 'device', body.flow);
  if (flowUser(flow).id !== me.id) deny(403, 'No permitido');
  await once(
    env,
    [
      spend(env, await hash(flow.ch), flow.exp),
      await registered(m, flow, body.response, 'session', me.h),
      log(env, me, 'dispositivo añadido', device(req, body.response))
    ],
    'Ese dispositivo ya estaba añadido.'
  );
  return J({ ok: 1 });
}
export async function deviceRemove({ env, body, me }: Member): Promise<Response> {
  // En una sola instrucción, para que dos peticiones a la vez no dejen la cuenta sin dispositivos.
  const removed = await one(
    env.DB.prepare(
      'delete from credentials where id=? and user_id=? and (select count(*) from credentials where user_id=?)>1 and exists(select 1 from sessions where h=?) returning name'
    ).bind(String(body.id || ''), me.id, me.id, me.h),
    shape({ name: isText })
  );
  if (!removed) return deny(400, 'No se puede quitar tu único dispositivo. Añade otro antes.');
  await env.DB.batch([
    env.DB.prepare('delete from sessions where user_id=? and h<>?').bind(me.id, me.h),
    log(env, me, 'dispositivo quitado', removed.name)
  ]);
  return J({ ok: 1 });
}
export async function codes({ env, me }: Member): Promise<Response> {
  const fresh = await newCodes(env, me.id, 'session', me.h);
  await once(env, [...fresh.save, log(env, me, 'códigos de recuperación nuevos')], AGAIN);
  return J({ codes: fresh.codes });
}
export async function logout({ env, url, body, me }: Member): Promise<Response> {
  await env.DB.prepare(body.all ? 'delete from sessions where user_id=?' : 'delete from sessions where h=?')
    .bind(body.all ? me.id : me.h)
    .run();
  return J({ ok: 1 }, 200, noCookie(url));
}
export async function state({ env, me }: Visitor): Promise<Response> {
  const owner = await hasOwner(env);
  return J({ owner, open: !env.ADMIN_TOKEN && !owner, user: me && { name: me.name, role: me.role } });
}
export async function devices({ env, me }: Member): Promise<Response> {
  const { results } = await env.DB.prepare('select id,name,created_at,used_at from credentials where user_id=? order by created_at')
    .bind(me.id)
    .all();
  const left = await one(env.DB.prepare('select count(*) n from recovery where user_id=?').bind(me.id), shape({ n: isNumber }));
  return J({ name: me.name, devices: results, codes: left?.n || 0 });
}
