// Señales del script: /collect guarda lo que el script ve en el sitio y /report avisa de una receta que ya no lee un dato.
// Son públicas y siempre responden 204: un error aquí nunca llega al sitio que carga el script.
import type { Open } from '../app/door.ts';
import { readBody } from '../platform/body.ts';
import { putState } from '../platform/db.ts';
import { noContent } from '../platform/http.ts';
import { allowed, full, reserve } from '../platform/limit.ts';
import { trace } from '../platform/trace.ts';
import { isFp } from '../shared/formats.ts';
import { isObj, texts, type Json } from '../shared/guards.ts';
import { getSite } from '../sites/data.ts';
import { addSiteEvents, countOrigin, saveAll, saveCounts, saveItem, savePresence, saveSteps, saveValues } from './data.ts';
import { MAX_BODY, cleanContext, readOrigin, readPacket } from './packet.ts';

async function bodyOf(req: Request): Promise<Json> {
  const d: unknown = JSON.parse(await readBody(req, MAX_BODY));
  if (!isObj(d)) throw new Error('paquete sin formato');
  return d;
}
const quietly = (at: string, task: (o: Open) => Promise<void>) => async (o: Open) => {
  await task(o).catch((e: unknown) => trace(at, null, e));
  return noContent();
};

export const collect = quietly('collect', async ({ req, env }) => {
  const d = await bodyOf(req),
    packet = readPacket(d);
  if (packet.extra) trace('collect', String(d.site), packet.extra + ' elementos de más');
  // Lo que pasa del límite se descarta: el script repite lo importante en la visita siguiente.
  if (!(await allowed(env, req, 'collect', packet.weight))) throw new Error('demasiadas señales por minuto desde la misma conexión');
  if (await full(env)) throw new Error('límite diario de señales alcanzado (DAILY_ROWS)');
  const isNew = packet.items.some(it => it.ctx),
    site = await getSite(env, d.site || 'demo', isNew);
  if (!site) throw new Error('sitio desconocido');
  if (packet.wrong) trace('collect', site.id, packet.wrong + ' elementos mal formados');
  const { origin, refused, test } = readOrigin(req, site.config);
  if (refused) return;
  const db = env.DB,
    now = Date.now(),
    day = new Date(now).toISOString().slice(0, 10);
  const st = origin ? [await countOrigin(env, site.id, origin, now)] : [];
  if (!(origin && test)) {
    st.push(
      ...(await addSiteEvents(env, site.id, packet.siteEvents)),
      ...packet.items.flatMap(it => saveItem(db, site, it, now)),
      ...saveCounts(db, site.id, day, packet.counts),
      ...saveSteps(db, site.id, packet, now),
      ...(origin ? [putState(env, 'seen:' + site.id, JSON.stringify({ t: now, origin }))] : []),
      ...(await saveValues(db, site.id, packet.vals)),
      ...savePresence(db, site.id, packet, now),
      ...(packet.inventory ? [putState(env, 'inv:' + site.id, JSON.stringify(packet.inventory))] : [])
    );
  }
  await reserve(env, st.length, () => saveAll(db, st, site.id));
});

// Aviso del script: una receta activa ya no lee un dato obligatorio. Se guarda uno por elemento, con las sesiones que lo vieron y su
// contexto actual. Nunca cambia la receta, solo hace que la IA proponga otra (src/ai/repair.ts).
export const report = quietly('report', async ({ req, env }) => {
  if (!(await allowed(env, req, 'report', 20)) || (await full(env))) throw new Error('demasiados avisos');
  const d = await bodyOf(req),
    missing = texts(d.missing)
      .filter(x => /^\w{1,40}$/.test(x))
      .slice(0, 10);
  if (!isFp(d.fp) || !missing.length) throw new Error('aviso sin formato');
  const site = await getSite(env, d.site, false);
  if (!site) throw new Error('sitio desconocido');
  const { refused, test } = readOrigin(req, site.config);
  if (refused || test) return;
  const sid = String(d.sid || 'x').slice(0, 40),
    v = JSON.stringify({ n: 1, sid, t: Date.now(), missing, ctx: cleanContext(d.ctx) });
  await env.DB.prepare(
    `insert into ai_state(k,v) select ?,? from elements where site=? and fp=? and status in ('approved','healed') and recipe_id is not null
      on conflict(k) do update set v=json_set(excluded.v,'$.n',json_extract(ai_state.v,'$.n')+(json_extract(ai_state.v,'$.sid')<>json_extract(excluded.v,'$.sid')),'$.asked',json_extract(ai_state.v,'$.asked'),'$.tried',json_extract(ai_state.v,'$.tried'),'$.ctx',json(coalesce(json_extract(excluded.v,'$.ctx'),json_extract(ai_state.v,'$.ctx'),'null')))`
  )
    .bind('report:' + site.id + ':' + d.fp, v, site.id, d.fp)
    .run();
});
