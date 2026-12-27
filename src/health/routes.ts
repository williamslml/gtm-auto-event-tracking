// Salud de un sitio: instalación, caídas, actividad y avisos fuera del dashboard.
import { aiStatus } from '../ai/key.ts';
import { status as chatgptStatus } from '../ai/chatgpt.ts';
import type { Panel } from '../app/door.ts';
import { getState, many, one } from '../platform/db.ts';
import { deny, J } from '../platform/http.ts';
import { full } from '../platform/limit.ts';
import { isNumber, isText, messageOf, obj, optNumber, optText, orNull, readJson, shape, texts } from '../shared/guards.ts';
import { anyPath } from '../shared/page-rules.ts';
import { originsOf, siteEventsOf } from '../signals/data.ts';
import { outName } from '../sites/config.ts';
import { siteHealth } from './health.ts';
import { hookStatus, removeHook, saveHook, testHook, validHook } from './webhook.ts';

const dayAgo = (n: number): string => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

// Vigila solo eventos en páginas marcadas "watch": ayer < 20 % de la media de los 7 días previos.
export async function listAlerts({ db, site }: Panel): Promise<Response> {
  const active = await many(
    db
      .prepare(
        "select e.fp,e.paths,r.event from elements e join recipes r on r.id=e.recipe_id where e.site=? and e.status in ('approved','healed')"
      )
      .bind(site.id),
    shape({ fp: isText, paths: orNull(isText), event: isText })
  );
  const watched = active.filter(e => anyPath(site.config.pages, texts(readJson(e.paths)), 'watch')),
    yesterday = dayAgo(1);
  const stats = await many(
    db
      .prepare('select fp,day,fires+coalesce(covered,0) fires,unresolved from stats where site=? and day>=? and day<=?')
      .bind(site.id, dayAgo(8), yesterday),
    shape({ fp: isText, day: isText, fires: isNumber, unresolved: isNumber })
  );
  return J(
    watched.flatMap(({ fp, event }) => {
      const rows = stats.filter(s => s.fp === fp),
        last = rows.find(s => s.day === yesterday),
        { fires, unresolved } = last || { fires: 0, unresolved: 0 },
        avg = rows.filter(s => s.day < yesterday).reduce((n, s) => n + s.fires, 0) / 7,
        names = { event, out: outName(site.config, event) };
      return [
        ...(avg >= 3 && fires < avg * 0.2 ? [{ kind: 'caida', ...names, yesterday: fires, avg: +avg.toFixed(1) }] : []),
        ...(fires + unresolved >= 3 && unresolved / (fires + unresolved) > 0.5
          ? [{ kind: 'sin_resolver', ...names, unresolved, fires }]
          : [])
      ];
    })
  );
}

export async function eventHealth({ db, site }: Panel): Promise<Response> {
  const { byFp, redesign } = await siteHealth(db, site.id);
  return J(redesign ? { ...byFp, __site: { redesign: true, down: redesign } } : byFp);
}

// Envíos y datos sin resolver por día (últimos 7 días, hoy incluido).
export async function activity({ db, site }: Panel): Promise<Response> {
  const days = [6, 5, 4, 3, 2, 1, 0].map(dayAgo);
  const rows = await many(
    db.prepare('select fp,day,fires,unresolved from stats where site=? and day>=?').bind(site.id, days[0]),
    shape({ fp: isText, day: isText, fires: isNumber, unresolved: isNumber })
  );
  // Un Map: una huella recibida puede llamarse «constructor».
  const by = new Map<string, { fires: number[]; unresolved: number }>();
  for (const r of rows) {
    const x = by.get(r.fp) || { fires: days.map(() => 0), unresolved: 0 };
    by.set(r.fp, x);
    x.fires = x.fires.map((n, i) => (days[i] === r.day ? n + r.fires : n));
    x.unresolved += r.unresolved;
  }
  return J({ days, by: Object.fromEntries(by) });
}

// Qué IA responde, en pocas palabras. El detalle (cuenta y modelo) es de toda la instalación: solo lo ve el propietario.
async function aiSummary({ env, boss }: Panel): Promise<string> {
  const cg = await chatgptStatus(env).catch(() => null),
    own = await aiStatus(env);
  if (!boss) return cg?.connected || own.active || env.LLM_KEY || env.AI_MOCK ? 'conectada' : 'sin proveedor';
  if (cg?.connected) return 'chatgpt' + (cg.email ? ` (${cg.email})` : '');
  if (own.active === 'key') return `${own.name} (${own.model})`;
  return env.LLM_KEY ? 'llm' : env.AI_MOCK ? 'mock (solo pruebas)' : 'sin proveedor';
}
export async function siteStatus(p: Panel): Promise<Response> {
  const { env, db, site, boss } = p;
  const { results: elements } = await db.prepare('select status,count(*) n from elements where site=? group by status').bind(site.id).all();
  const ai = await aiSummary(p),
    seen = obj(readJson(await getState(env, 'seen:' + site.id))),
    last = (await one(db.prepare('select max(last_seen) t from elements where site=?').bind(site.id), shape({ t: isNumber })))?.t || 0,
    origins = await originsOf(env, site.id);
  // Dominio para "Ver en el sitio": el que más señales envía y no es de pruebas.
  const main = origins.filter(o => !site.config.test_origins?.includes(o.origin)).sort((a, b) => b.n - a.n)[0];
  return J({
    install: { last: Math.max(last, optNumber(seen.t) || 0) || null, origin: main?.origin || optText(seen.origin) || null },
    origins,
    site_events: await siteEventsOf(env, site.id),
    elements,
    ...((await full(env)) ? { full: true } : {}),
    error: (boss && (await getState(env, 'error'))) || null,
    ai
  });
}

// ---- Webhook de avisos ----
// GET dice a qué servicio avisa, PUT guarda la dirección (vacía la quita) y POST envía un mensaje de prueba.
export const readWebhook = async ({ env, site }: Panel): Promise<Response> => J(await hookStatus(env, site.id));
export async function saveWebhook(p: Panel): Promise<Response> {
  const { env, url, site, me, body } = p;
  if (body.url === '') await removeHook(env, site.id);
  else if (validHook(body.url)) await saveHook(env, site.id, { url: body.url, base: url.origin }, me?.id ?? null);
  else deny(400, 'Usa una dirección https de Slack, Discord u otro servicio');
  return readWebhook(p);
}
export async function tryWebhook(p: Panel): Promise<Response> {
  const sent = await testHook(p.env, p.site.id).catch((e: unknown) => deny(502, 'No se pudo enviar: ' + messageOf(e)));
  if (!sent) deny(400, 'Guarda antes la dirección');
  return readWebhook(p);
}
