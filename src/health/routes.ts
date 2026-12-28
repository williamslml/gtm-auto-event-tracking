// Salud de un sitio: instalación, estado de cada evento y avisos fuera del dashboard.
import { aiStatus } from '../ai/key.ts';
import { status as chatgptStatus } from '../ai/chatgpt.ts';
import type { Panel } from '../app/door.ts';
import { getState, one } from '../platform/db.ts';
import { deny, J } from '../platform/http.ts';
import { full } from '../platform/limit.ts';
import { isNumber, messageOf, obj, optNumber, optText, readJson, shape } from '../shared/guards.ts';
import { originsOf, siteEventsOf } from '../signals/data.ts';
import { siteHealth } from './health.ts';
import { hookStatus, removeHook, saveHook, testHook, validHook } from './webhook.ts';

export async function eventHealth({ db, site }: Panel): Promise<Response> {
  const { byFp, redesign } = await siteHealth(db, site.id);
  return J(redesign ? { ...byFp, __site: { redesign: true, down: redesign } } : byFp);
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
  else deny(400, 'Use una dirección https de Slack, Discord u otro servicio');
  return readWebhook(p);
}
export async function tryWebhook(p: Panel): Promise<Response> {
  const sent = await testHook(p.env, p.site.id).catch((e: unknown) => deny(502, 'No se pudo enviar: ' + messageOf(e)));
  if (!sent) deny(400, 'Guarde antes la dirección');
  return readWebhook(p);
}
