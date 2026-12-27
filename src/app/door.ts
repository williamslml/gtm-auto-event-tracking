// La única puerta del Worker. Cada ruta de la tabla (src/app/routes.ts) pasa por aquí, que comprueba quién la pide y qué puede hacer
// antes de ejecutarla. Todo está cerrado por defecto: lo que la tabla no declara es solo del propietario, y no existe.
import type { Context } from 'hono';
import { fromElsewhere, hasOwner, identify, isLocal, sameOrigin, sees, type Me } from '../access/session.ts';
import { readBody } from '../platform/body.ts';
import type { Env } from '../platform/env.ts';
import { Denied, deny, J, notFound, same } from '../platform/http.ts';
import { allowed } from '../platform/limit.ts';
import { isObj, readJson, type Json } from '../shared/guards.ts';
import { atLeast, type Role } from '../shared/roles.ts';
import { blankSite, getSite, type Site } from '../sites/data.ts';

export interface Open {
  req: Request;
  env: Env;
  url: URL;
}
export interface Visitor extends Open {
  body: Json;
  me: Me | null;
}
export interface Member extends Visitor {
  me: Me;
}
// me es null mientras no haya propietario: entonces quien tiene la clave de la instalación lo puede todo. boss: es el propietario, o eso.
export interface Panel extends Visitor {
  db: D1Database;
  query: URLSearchParams;
  site: Site;
  boss: boolean;
}

type Method = 'GET' | 'POST' | 'PUT' | 'ANY';
type Run<T> = (x: T) => Response | Promise<Response>;
interface Row<K extends string, W, T> {
  door: K;
  path: string;
  method: Method;
  who: W;
  run: Run<T>;
}
// open: pública. Se protege sola (límites, permiso en el cuerpo) y no conoce a nadie.
export type OpenRoute = Row<'open', 'public', Open>;
// access: entrar y gestionar el acceso. fresh: pide además haber entrado hace poco.
export type AccessRoute = (Row<'access', 'visitor', Visitor> | Row<'access', 'member' | 'owner', Member>) & { fresh?: true };
// panel: los datos de un sitio, con el papel que hace falta. site: false si la ruta no es de un sitio concreto.
export type PanelRoute = Row<'panel', Role, Panel> & { site: boolean };
export type Route = OpenRoute | AccessRoute | PanelRoute;

type Handler = (c: Context<{ Bindings: Env }>) => Promise<Response>;
const methodOf = (req: Request): string => (req.method === 'HEAD' ? 'GET' : req.method);
const pick = <R extends Route>(rows: R[], method: string): R | undefined => rows.find(r => r.method === 'ANY' || r.method === method);

async function openDoor(rows: OpenRoute[], o: Open): Promise<Response> {
  const row = rows.find(r => r.method === 'ANY' || r.method === o.req.method);
  return row ? row.run(o) : notFound();
}

const FRESH = 10 * 60e3; // cuánto vale una entrada para cambiar el acceso: una sesión olvidada no basta
async function accessDoor(rows: AccessRoute[], o: Open): Promise<Response> {
  const { req, env, url } = o;
  if (!env.ADMIN_TOKEN && !isLocal(url)) deny(503, 'Falta activar Argoz');
  // Quién entra: una visita, alguien con sesión o el propietario.
  const run = (row: AccessRoute, me: Me | null, raw: unknown): Response | Promise<Response> => {
    const body = (): Json => (isObj(raw) ? raw : deny(400, 'cuerpo inválido'));
    if (row.who === 'visitor') return row.run({ ...o, body: body(), me });
    if (!me) return deny(401, 'unauthorized');
    if (row.who === 'owner' && me.role !== 'owner') deny(403, 'Solo puede hacerlo el propietario');
    if (row.fresh && Date.now() - me.auth_at > FRESH) deny(403, 'Confirme su identidad', { again: true });
    return row.run({ ...o, body: body(), me });
  };
  if (req.method === 'GET') {
    const row = rows.find(r => r.method === 'GET') || deny(404, 'not found');
    return run(row, await identify(req, env, url), {});
  }
  const row = rows.find(r => r.method === 'POST') || deny(404, 'not found');
  if (req.method !== 'POST') deny(405, 'método no permitido');
  if (!sameOrigin(req, url)) deny(403, 'origen no permitido');
  const visitor = row.who === 'visitor';
  if (visitor && !(await allowed(env, req, 'auth', 100))) deny(429, 'Demasiados intentos. Espere un minuto.');
  // Primero el cuerpo y después la sesión: quien envía el cuerpo despacio no conserva un acceso que ya se le quitó.
  const body = readJson(await readBody(req, 50000, 50000).catch(() => null));
  return run(row, visitor ? null : await identify(req, env, url), body);
}

// Qué papel hace falta. Un método que la ruta no declara pide el que pediría si existiera: leer o cambiar.
function needs(rows: PanelRoute[], method: string): Role {
  const row = pick(rows, method);
  if (row) return row.who;
  return rows.every(r => r.who === 'owner') ? 'owner' : method === 'GET' ? 'viewer' : 'editor';
}
async function panelDoor(rows: PanelRoute[], o: Open): Promise<Response> {
  const { req, env, url } = o,
    query = url.searchParams,
    siteId = query.get('site') || 'demo',
    method = methodOf(req),
    aboutSite = rows.some(r => r.site);
  // Cerrada por defecto: sin ADMIN_TOKEN solo se permite en local (wrangler dev).
  if (!env.ADMIN_TOKEN && !isLocal(url)) deny(503, 'ADMIN_TOKEN no configurado');
  // Quién la pide y si puede: su papel permite esta ruta y tiene asignado este sitio. Un sitio ajeno y uno que no existe responden igual.
  const enter = async (): Promise<Me> => {
    const me = (await identify(req, env, url)) || deny(401, 'unauthorized');
    if (!atLeast(me.role, needs(rows, method)) || (aboutSite && !(await sees(env, me, siteId)))) deny(403, 'sin permiso');
    return me;
  };
  let me: Me | null = null;
  const owned = await hasOwner(env);
  if (owned) {
    // Con propietario solo vale una sesión: la clave de la instalación deja de dar acceso.
    me = await enter();
    if (method !== 'GET' && !sameOrigin(req, url)) deny(403, 'origen no permitido');
  } else if (env.ADMIN_TOKEN) {
    if (!(await same(req.headers.get('x-admin-token'), env.ADMIN_TOKEN))) deny(401, 'unauthorized');
  }
  // En local y sin clave no hace falta entrar, pero otra página abierta en el mismo navegador no puede usar la API.
  else if (fromElsewhere(req, url)) deny(403, 'origen no permitido');
  const row = pick(rows, method) || deny(405, 'método no permitido', {}, { allow: rows.map(r => r.method).join(', ') });
  const boss = !me || me.role === 'owner';
  // Solo el propietario crea un sitio al abrirlo.
  const site = !aboutSite && !boss ? blankSite(siteId) : (await getSite(env, siteId, boss)) || deny(400, 'sitio inválido');
  let body: Json = {};
  if (method !== 'GET') {
    const raw: unknown = await req.json().catch(() => null);
    // El cuerpo puede tardar en llegar: se vuelve a comprobar todo antes de cambiar nada.
    if (owned) me = await enter();
    if (isObj(raw)) body = raw;
    else if (method === 'PUT') deny(400, 'cuerpo inválido'); // un cuerpo ilegible nunca vacía la configuración
  }
  return row.run({ ...o, db: env.DB, query, site, body, me, boss: !me || me.role === 'owner' });
}

const isOpen = (r: Route): r is OpenRoute => r.door === 'open',
  isAccess = (r: Route): r is AccessRoute => r.door === 'access',
  isPanel = (r: Route): r is PanelRoute => r.door === 'panel';
// Envuelve las filas de una misma dirección. Si alguna es del panel, manda la puerta más cerrada.
// closed: la dirección no está en la tabla, pero es de acceso y responde como una de ellas.
export function door(rows: Route[], closed = false): Handler {
  const panel = rows.filter(isPanel),
    access = rows.filter(isAccess),
    open = rows.filter(isOpen);
  return async c => {
    const o = { req: c.req.raw, env: c.env, url: new URL(c.req.url) };
    try {
      return await (panel.length ? panelDoor(panel, o) : access.length || closed ? accessDoor(access, o) : openDoor(open, o));
    } catch (e) {
      if (e instanceof Denied) return J({ error: e.message, ...e.extra }, e.status, e.headers);
      throw e;
    }
  };
}
