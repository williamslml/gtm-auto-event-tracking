// De quién es lo que se guarda, leído en el mismo lote que lo guarda. Si la sesión, la llave o el código se retiraron mientras la
// petición estaba en curso, sale null, la columna no lo admite y el lote entero falla.
import type { Env } from '../platform/env.ts';
import { deny } from '../platform/http.ts';
import { messageOf } from '../shared/guards.ts';

export const LIVE = {
  invite: '(select user_id from invites where h=?)',
  session: '(select s.user_id from sessions s join users u on u.id=s.user_id where s.h=? and u.disabled_at is null)',
  credential: '(select c.user_id from credentials c join users u on u.id=c.user_id where c.id=? and u.disabled_at is null)',
  code: '(select r.user_id from recovery r join users u on u.id=r.user_id where r.h=? and u.disabled_at is null)',
  user: '?'
};
export type Proof = keyof typeof LIVE;

export const FOREVER = 8.64e15;
// Anota algo que solo vale una vez. Va en el mismo lote que lo que autoriza: si ya estaba usado, el lote entero falla.
export const spend = (env: Env, h: string, until: number): D1PreparedStatement =>
  env.DB.prepare('insert into used(h,expires_at) values(?,?)').bind(h, until);

export async function once(env: Env, statements: D1PreparedStatement[], message: string): Promise<void> {
  try {
    await env.DB.batch(statements);
  } catch (e) {
    if (/NOT NULL/i.test(messageOf(e))) deny(401, 'Tu acceso cambió mientras tanto. Vuelve a entrar.');
    if (/UNIQUE|constraint/i.test(messageOf(e))) deny(409, message);
    throw e;
  }
}

// Quién hizo qué. Lee la sesión en el mismo lote: si ya no está, no se guarda nada de ese lote.
export const record = (env: Env, action: string, detail: string | null, by: Proof, id: string): D1PreparedStatement =>
  env.DB.prepare(`insert into audit(t,user_id,action,detail) values(?,${LIVE[by]},?,?)`).bind(Date.now(), id, action, detail);
export const log = (env: Env, me: { h: string }, action: string, detail: string | null = null): D1PreparedStatement =>
  record(env, action, detail, 'session', me.h);
