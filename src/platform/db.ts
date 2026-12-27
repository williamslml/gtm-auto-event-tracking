// Lecturas de la base ya comprobadas y la tabla ai_state, donde se guardan valores sueltos por clave.
import { isText, type Guard } from '../shared/guards.ts';
import type { Env } from './env.ts';
import { trace } from './trace.ts';

// Una fila que no tiene la forma esperada se salta, para que no detenga a las demás.
export async function many<T>(st: D1PreparedStatement, is: Guard<T>): Promise<T[]> {
  const { results } = await st.all(),
    good: T[] = [];
  for (const r of results) if (is(r)) good.push(r);
  if (good.length < results.length) trace('base', null, results.length - good.length + ' filas con otra forma');
  return good;
}
export async function one<T>(st: D1PreparedStatement, is: Guard<T>): Promise<T | null> {
  const r: unknown = await st.first();
  return is(r) ? r : null;
}
export const exists = async (st: D1PreparedStatement): Promise<boolean> => !!(await st.first());

export async function getState(env: Pick<Env, 'DB'>, k: string): Promise<string | null> {
  const v = (await env.DB.prepare('select v from ai_state where k=?').bind(k).first())?.v;
  return v == null ? null : isText(v) ? v : String(v);
}
export const putState = (env: Pick<Env, 'DB'>, k: string, v: string): D1PreparedStatement =>
  env.DB.prepare('insert or replace into ai_state(k,v) values(?,?)').bind(k, v);
export const delState = (env: Pick<Env, 'DB'>, k: string): D1PreparedStatement => env.DB.prepare('delete from ai_state where k=?').bind(k);
