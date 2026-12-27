// Clientes, proyectos y personas: quién ve qué (/api/team/…). Todo lo de aquí es solo del propietario.
// Un proyecto es un sitio. Pertenece a un cliente o está sin asignar, y entonces solo lo ve el propietario.
import { log, once } from '../access/live.ts';
import { HOUR, hash } from '../access/session.ts';
import type { Member } from '../app/door.ts';
import { one } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { deny, J } from '../platform/http.ts';
import { random } from '../platform/seal.ts';
import { SITE } from '../shared/formats.ts';
import { isText, shape, type Json } from '../shared/guards.ts';
import { isRole, type Role } from '../shared/roles.ts';
import { getSite } from '../sites/data.ts';
import { detach, dropHooksOf, readScopes } from './scope.ts';

const INVITE = 72 * HOUR;
const AGAIN = 'Vuelve a intentarlo.';
const all = async (env: Env, sql: string, ...b: unknown[]): Promise<Json[]> =>
  (
    await env.DB.prepare(sql)
      .bind(...b)
      .all()
  ).results;

function readName(x: unknown): string {
  const n = String(x || '').trim();
  return n && n.length <= 60 ? n : deny(400, 'Escribe un nombre de hasta 60 caracteres');
}
const readRole = (x: unknown): Role => (x === 'editor' || x === 'viewer' ? x : deny(400, 'Elige si puede editar o solo mirar'));
const clientOf = async (env: Env, id: unknown) =>
  (await one(env.DB.prepare('select id,name from clients where id=?').bind(String(id)), shape({ id: isText, name: isText }))) ||
  deny(404, 'Ese cliente ya no existe');
// Nadie cambia al propietario desde aquí.
const personOf = async (env: Env, id: unknown) =>
  (await one(
    env.DB.prepare("select id,name,role from users where id=? and role<>'owner' and disabled_at is null").bind(String(id)),
    shape({ id: isText, name: isText, role: isRole })
  )) || deny(404, 'Esa persona ya no tiene acceso');

// ---- Lectura ----
export async function readTeam({ env }: Member): Promise<Response> {
  const [clients, sites, people, invites, access] = await Promise.all([
    all(env, 'select id,name from clients order by name collate nocase'),
    all(
      env,
      'select s.id,s.name,s.client_id client,count(e.fp) elements from sites s left join elements e on e.site=s.id group by s.id order by s.id'
    ),
    all(
      env,
      'select u.id,u.name,u.role,(select max(used_at) from credentials c where c.user_id=u.id) last from users u where u.disabled_at is null order by u.created_at'
    ),
    all(
      env,
      'select i.h id,i.name,i.role,i.expires_at,u.id is not null again from invites i left join users u on u.id=i.user_id where i.expires_at>? order by i.expires_at',
      Date.now()
    ),
    all(env, 'select user_id,scope from access')
  ]);
  return J({
    clients,
    sites,
    people: people.map(p => ({ ...p, scopes: access.filter(a => a.user_id === p.id).map(a => a.scope) })),
    invites: invites.map(i => ({ ...i, again: !!i.again }))
  });
}
export const readLog = async ({ env }: Member): Promise<Response> =>
  J(await all(env, 'select a.t,u.name,a.action,a.detail from audit a left join users u on u.id=a.user_id order by a.t desc limit 50'));

// ---- Clientes y proyectos ----
export async function saveClient({ env, me, body }: Member): Promise<Response> {
  const name = readName(body.name),
    old = body.id ? await clientOf(env, body.id) : null,
    id = old ? old.id : random(9);
  await once(
    env,
    [
      log(env, me, old ? 'cliente renombrado' : 'cliente creado', name),
      old
        ? env.DB.prepare('update clients set name=? where id=?').bind(name, id)
        : env.DB.prepare('insert into clients(id,name,created_at) values(?,?,?)').bind(id, name, Date.now())
    ],
    AGAIN
  );
  return J({ id });
}
// Quitar un cliente no borra sus proyectos: quedan sin asignar, solo a la vista del propietario.
export async function removeClient({ env, me, body }: Member): Promise<Response> {
  const c = await clientOf(env, body.id);
  await once(
    env,
    [
      log(env, me, 'cliente quitado', c.name),
      ...detach(env, 'select id from sites where client_id=?', c.id),
      env.DB.prepare('delete from access where scope=?').bind('c:' + c.id),
      env.DB.prepare('delete from invites where exists(select 1 from json_each(invites.scopes) j where j.value=?)').bind('c:' + c.id),
      env.DB.prepare('update sites set client_id=null where client_id=?').bind(c.id),
      env.DB.prepare('delete from clients where id=?').bind(c.id)
    ],
    AGAIN
  );
  return J({ ok: 1 });
}
// Crea el proyecto si no existe, y dice de qué cliente es y cómo se llama.
export async function saveSite({ env, me, body }: Member): Promise<Response> {
  const bad = 'Usa letras, números, guiones o guiones bajos, sin espacios';
  if (!isText(body.site) || !SITE.test(body.site)) return deny(400, bad);
  const c = body.client ? await clientOf(env, body.client) : null,
    name = readName(body.name || body.site),
    site = (await getSite(env, body.site)) || deny(400, bad);
  await once(
    env,
    [
      log(env, me, 'proyecto asignado', `${name} → ${c ? c.name : 'sin asignar'}`),
      ...detach(env, 'select id from sites where id=? and client_id is not null and client_id is not ?', site.id, c ? c.id : null),
      env.DB.prepare('update sites set name=?, client_id=? where id=?').bind(name, c ? c.id : null, site.id)
    ],
    AGAIN
  );
  return J({ ok: 1 });
}

// ---- Personas e invitaciones ----
interface Guest {
  user: string;
  name: string;
  role: Role;
  scopes: string[];
}
async function sendLink({ env, url, me }: Member, to: Guest, action: string): Promise<Response> {
  const key = random(32);
  await once(
    env,
    [
      log(env, me, action, to.name),
      env.DB.prepare('delete from invites where user_id=?').bind(to.user), // el enlace anterior de esa persona deja de valer
      env.DB.prepare('insert into invites(h,user_id,name,role,scopes,expires_at) values(?,?,?,?,?,?)').bind(
        await hash(key),
        to.user,
        to.name,
        to.role,
        JSON.stringify(to.scopes),
        Date.now() + INVITE
      )
    ],
    AGAIN
  );
  return J({ link: `${url.origin}/dashboard#invitacion=${key}`, hours: INVITE / HOUR });
}
export async function invite(m: Member): Promise<Response> {
  const { env, body } = m,
    to = { user: random(16), name: readName(body.name), role: readRole(body.role), scopes: await readScopes(env, body.scopes) };
  if (!to.scopes.length) deny(400, 'Elige al menos un cliente o proyecto');
  return sendLink(m, to, 'invitación creada');
}
export async function removeInvite({ env, me, body }: Member): Promise<Response> {
  await once(env, [log(env, me, 'invitación retirada'), env.DB.prepare('delete from invites where h=?').bind(String(body.id))], AGAIN);
  return J({ ok: 1 });
}
export async function savePerson({ env, me, body }: Member): Promise<Response> {
  const p = await personOf(env, body.id),
    role = readRole(body.role),
    scopes = await readScopes(env, body.scopes);
  await once(
    env,
    [
      log(env, me, 'permisos cambiados', p.name),
      env.DB.prepare('update users set role=? where id=?').bind(role, p.id),
      env.DB.prepare('delete from access where user_id=?').bind(p.id),
      ...scopes.map(s => env.DB.prepare('insert into access(user_id,scope) values(?,?)').bind(p.id, s)),
      dropHooksOf(env, p.id, role)
    ],
    AGAIN
  );
  return J({ ok: 1 });
}
// Para quien perdió sus dispositivos y sus códigos. Los anteriores dejan de servir cuando usa el enlace.
export async function renewPerson(m: Member): Promise<Response> {
  const p = await personOf(m.env, m.body.id);
  return sendLink(m, { user: p.id, name: p.name, role: p.role, scopes: [] }, 'enlace nuevo de acceso');
}
// Se conserva su nombre para el historial; todo lo que le permitía entrar se borra.
export async function removePerson({ env, me, body }: Member): Promise<Response> {
  const p = await personOf(env, body.id);
  await once(
    env,
    [
      log(env, me, 'acceso retirado', p.name),
      env.DB.prepare('update users set disabled_at=? where id=?').bind(Date.now(), p.id),
      dropHooksOf(env, p.id, null),
      ...['credentials', 'sessions', 'recovery', 'access', 'invites'].map(t =>
        env.DB.prepare(`delete from ${t} where user_id=?`).bind(p.id)
      )
    ],
    AGAIN
  );
  return J({ ok: 1 });
}
