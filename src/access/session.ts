// Sesión del dashboard: quién hace la petición, desde dónde y qué sitios puede ver.
import { exists, one } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { b64u, random } from '../platform/seal.ts';
import { isNumber, isText, shape } from '../shared/guards.ts';
import { isRole, type Role } from '../shared/roles.ts';
import { LIVE, type Proof } from './live.ts';

const MIN = 60e3;
export const HOUR = 60 * MIN;
export const IDLE = 12 * HOUR;
const MAX = 7 * 24 * HOUR;

export const isLocal = (url: URL): boolean => url.hostname === 'localhost' || url.hostname === '127.0.0.1';
export const hash = async (text: string): Promise<string> => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

// Una vez hay propietario deja de preguntarse: nunca se vuelve al acceso anterior.
let owned = false;
export async function hasOwner(env: Env): Promise<boolean> {
  return (owned ||= await exists(env.DB.prepare("select 1 from users where role='owner' limit 1")));
}

// En https, el prefijo __Host- impide que otro subdominio ponga o cambie la cookie. En local no hay https.
const cookieName = (url: URL): string => (url.protocol === 'https:' ? '__Host-argoz' : 'argoz');
const cookie = (url: URL, value: string, maxAge: number): string =>
  `${cookieName(url)}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${url.protocol === 'https:' ? '; Secure' : ''}`;
export const noCookie = (url: URL): Record<string, string> => ({ 'set-cookie': cookie(url, '', 0) });
export function sessionToken(req: Request, url: URL): string | undefined {
  const name = cookieName(url) + '=';
  return (req.headers.get('cookie') || '')
    .split(/;\s*/)
    .find(c => c.startsWith(name))
    ?.slice(name.length);
}

export interface Me {
  h: string; // resumen de la sesión
  auth_at: number;
  seen_at: number;
  id: string;
  name: string;
  role: Role;
}
const isMe = shape({ h: isText, auth_at: isNumber, seen_at: isNumber, id: isText, name: isText, role: isRole });
// Quién hace la petición, o null. Se consulta en cada una: cerrar una sesión o quitar a alguien vale al momento.
export async function identify(req: Request, env: Env, url: URL): Promise<Me | null> {
  const token = sessionToken(req, url);
  if (!token) return null;
  const h = await hash(token),
    now = Date.now();
  const me = await one(
    env.DB.prepare(
      `select s.h, s.auth_at, s.seen_at, u.id, u.name, u.role from sessions s join users u on u.id=s.user_id
      where s.h=? and s.expires_at>? and s.seen_at>? and u.disabled_at is null`
    ).bind(h, now, now - IDLE),
    isMe
  );
  if (!me) return null;
  // Si la base no admite más escrituras hoy, quien ya entró sigue dentro: solo se deja de alargar su sesión.
  if (now - me.seen_at > 10 * MIN)
    await env.DB.prepare('update sessions set seen_at=? where h=?')
      .bind(now, h)
      .run()
      .catch(() => null);
  return me;
}

// Un cambio solo se acepta desde el propio dashboard: otra página no puede enviarlo en nombre de quien tiene la sesión abierta.
export function sameOrigin(req: Request, url: URL): boolean {
  const from = req.headers.get('sec-fetch-site');
  return from ? from === 'same-origin' : req.headers.get('origin') === url.origin;
}
// Un navegador siempre dice de dónde viene la petición; una herramienta de consola no envía nada.
export const fromElsewhere = (req: Request, url: URL): boolean =>
  !['same-origin', 'none', null].includes(req.headers.get('sec-fetch-site')) || ![url.origin, null].includes(req.headers.get('origin'));

export interface NewSession {
  save: D1PreparedStatement;
  headers: Record<string, string>;
}
export async function newSession(env: Env, url: URL, by: Proof, id: string): Promise<NewSession> {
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

// Los sitios `s` asignados a una persona. Uno sin cliente no se ve aunque quedara anotado.
export const ASSIGNED =
  "s.client_id is not null and exists(select 1 from access a where a.user_id=? and a.scope in ('c:'||s.client_id,'s:'||s.id))";
// Si puede ver ese sitio. Se consulta en cada petición: cambiar lo asignado vale al momento.
export async function sees(env: Env, me: Pick<Me, 'id' | 'role'>, site: string): Promise<boolean> {
  return me.role === 'owner' || exists(env.DB.prepare(`select 1 from sites s where s.id=? and ${ASSIGNED}`).bind(site, me.id));
}

// Limpieza diaria: lo que ya caducó.
export const purge = (env: Env): D1PreparedStatement[] => [
  env.DB.prepare('delete from sessions where expires_at<? or seen_at<?').bind(Date.now(), Date.now() - IDLE),
  env.DB.prepare('delete from invites where expires_at<?').bind(Date.now()),
  env.DB.prepare('delete from used where expires_at<?').bind(Date.now()),
  env.DB.prepare('delete from audit where t<?').bind(Date.now() - 365 * 24 * HOUR)
];
