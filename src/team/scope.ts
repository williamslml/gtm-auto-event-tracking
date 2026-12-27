// Qué deja de valer cuando cambia lo que alguien puede ver. Son sentencias, para ir en el mismo lote que el cambio.
import { ASSIGNED } from '../access/session.ts';
import type { Env } from '../platform/env.ts';
import { dropHooks } from '../health/webhook.ts';
import { deny } from '../platform/http.ts';
import { many } from '../platform/db.ts';
import { isText, shape } from '../shared/guards.ts';
import type { Role } from '../shared/roles.ts';

// Lo asignado: 'c:<cliente>' da todos sus proyectos, también los futuros; 's:<sitio>' da solo ese.
export async function readScopes(env: Env, list: unknown): Promise<string[]> {
  if (!Array.isArray(list) || list.length > 100) return deny(400, 'Elija qué puede ver');
  const rows = await many(
    env.DB.prepare("select 'c:'||id s from clients union all select 's:'||id from sites where client_id is not null"),
    shape({ s: isText })
  );
  const valid = new Set(rows.map(r => r.s)),
    chosen = new Set(list.map(String));
  if (![...chosen].every(s => valid.has(s))) deny(400, 'Ese cliente o proyecto ya no existe');
  return [...chosen];
}

// Los sitios de una consulta cambian de cliente: se retira a quién veía solo ese sitio, las invitaciones que lo incluían y su
// dirección de avisos.
export const detach = (env: Env, sites: string, ...b: unknown[]): D1PreparedStatement[] => [
  env.DB.prepare(`delete from access where scope in (select 's:'||id from (${sites}))`).bind(...b),
  env.DB.prepare(
    `delete from invites where exists(select 1 from json_each(invites.scopes) j where j.value in (select 's:'||id from (${sites})))`
  ).bind(...b),
  dropHooks(env, `select id from (${sites})`, ...b)
];

// Los avisos que configuró una persona en sitios que ya no puede cambiar: todos, si ya no edita.
const HOOKS = "select substr(k,8) from ai_state where k like 'hookby:%' and v=?";
export const dropHooksOf = (env: Env, person: string, role: Role | null): D1PreparedStatement =>
  role === 'editor'
    ? dropHooks(env, `${HOOKS} except select s.id from sites s where ${ASSIGNED}`, person, person)
    : dropHooks(env, HOOKS, person);
