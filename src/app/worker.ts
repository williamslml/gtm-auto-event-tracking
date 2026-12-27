// El Worker de Argoz: reparte cada petición a su ruta y ejecuta las tareas programadas.
import { Hono } from 'hono';
import { purge as purgeAccess } from '../access/session.ts';
import { keepAlive } from '../ai/chatgpt.ts';
import { classify } from '../ai/classify.ts';
import { notify } from '../health/webhook.ts';
import { many } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { J, noContent, notFound } from '../platform/http.ts';
import { ensureSchema } from '../platform/schema.ts';
import { trace } from '../platform/trace.ts';
import { isText, shape } from '../shared/guards.ts';
import { getSite } from '../sites/data.ts';
import { door } from './door.ts';
import { ROUTES, UNKNOWN } from './routes.ts';

// La dirección se compara tal como llega, sin decodificar: /api/%73ites no es /api/sites.
const app = new Hono<{ Bindings: Env }>({ getPath: req => new URL(req.url).pathname });
for (const path of new Set(ROUTES.map(r => r.path))) app.all(path, door(ROUTES.filter(r => r.path === path)));
const unknown = door([UNKNOWN]),
  unknownAccess = door([], true);
app.notFound(async c => {
  const { path } = c.req;
  if (path.startsWith('/api/auth/') || path.startsWith('/api/team/')) return unknownAccess(c);
  return path.startsWith('/api/') ? unknown(c) : notFound();
});
app.onError((e, c) => {
  const { path } = c.req;
  trace(path, null, e);
  // El script nunca recibe un error.
  return path === '/collect' || path === '/report' ? noContent() : J({ error: 'error interno' }, 500);
});

const DAY = 864e5;
const ago = (days: number): number => Date.now() - days * DAY,
  dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
// Limpieza diaria: lo que ya caducó o no hace falta.
const purge = (env: Env): Promise<unknown> =>
  env.DB.batch([
    ...purgeAccess(env),
    env.DB.prepare("delete from ai_state where substr(k,1,5)='rows:' and k<?").bind('rows:' + dayOf(Date.now())),
    env.DB.prepare('delete from steps where t<?').bind(ago(30)),
    env.DB.prepare('delete from stats where day<?').bind(dayOf(ago(14))), // solo lo necesario para la salud
    env.DB.prepare("delete from ai_state where substr(k,1,7)='report:' and json_extract(v,'$.t')<?").bind(ago(30)),
    env.DB.prepare('delete from changes where t<?').bind(ago(365)),
    env.DB.prepare("delete from elements where status in ('rejected','ignored') and last_seen<?").bind(ago(90))
  ]);
// Un sitio que falla no detiene a los demás, y un fallo de la IA no impide avisar de una caída.
async function attend(env: Env): Promise<void> {
  await keepAlive(env); // renueva la sesión de ChatGPT aunque no haya nada que clasificar
  for (const { id } of await many(env.DB.prepare('select id from sites'), shape({ id: isText }))) {
    const attempt = async (at: string, task: typeof notify | typeof classify): Promise<void> => {
      try {
        const site = await getSite(env, id);
        if (site) await task(env, site);
      } catch (e) {
        trace(at, id, e);
      }
    };
    await attempt('webhook', notify);
    await attempt('cron', classify);
  }
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return noContent();
    const { pathname } = new URL(req.url);
    try {
      await ensureSchema(env.DB);
    } catch (e) {
      trace(pathname, null, e);
      return pathname === '/collect' || pathname === '/report' ? noContent() : J({ error: 'error interno' }, 500);
    }
    return app.fetch(req, env, ctx);
  },
  async scheduled(event, env) {
    await ensureSchema(env.DB);
    await (event.cron === '0 3 * * *' ? purge(env) : attend(env));
  }
} satisfies ExportedHandler<Env>;
