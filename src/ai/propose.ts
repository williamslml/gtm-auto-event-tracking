// Pide a la IA la receta de un elemento: con el contexto del sitio, un reintento si tiene problemas y una segunda opinión.
import type { Catalog } from '../catalog/catalog.ts';
import { many } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { finalParams } from '../recipes/finalize.ts';
import { normParams } from '../recipes/params.ts';
import { problems, type KnownEvent } from '../recipes/problems.ts';
import { isNumber, isText, isUnknown, obj, orNull, readJson, shape, type Json } from '../shared/guards.ts';
import type { SiteConfig } from '../sites/config.ts';
import type { Site } from '../sites/data.ts';
import { BadAnswer, isAnswer, type Answer } from './answer.ts';
import { askAI } from './ask.ts';
import { LANDED, target } from './conversion.ts';
import type { Decided, Element } from './element.ts';
import type { Example } from './examples.ts';
import { pickAI, type AI } from './key.ts';
import { mock } from './mock.ts';
import { jaccard } from './similarity.ts';

// Estado de una pasada. ai: la IA que responde (se averigua al primer uso). examples: recetas aprobadas a mano (se cargan al primer
// uso). bad: última respuesta inservible de la IA.
export interface Run {
  env: Env;
  db: D1Database;
  site: Site;
  cfg: SiteConfig;
  now: number;
  decided: Decided[];
  names: string[];
  cat: Catalog;
  ai?: AI | null;
  examples?: { of: string | null; list: Example[] };
  bad?: string;
}
export const LIMIT = 'límite de nombres de evento: ';
// Al llegar a max_event_names solo se reutilizan los nombres en uso.
const full = (run: Run): boolean => run.names.length >= run.cfg.max_event_names;
export const setError = (db: D1Database, m: string): Promise<unknown> =>
  db.prepare("insert or replace into ai_state(k,v) values('error',?)").bind(m).run();

// Eventos que el sitio ya tiene, con los nombres de sus parámetros y si alguno está activo.
const isKnown = shape({ event: isText, params: orNull(isText), ok: orNull(isNumber) });
export type Known = KnownEvent & { approved: boolean };
async function knownEvents(db: D1Database, siteId: string): Promise<Known[]> {
  const rows = await many(
    db
      .prepare(
        `
    select r.event, r.params, max(case when e.status in ('approved','healed') then 1 else 0 end) ok
    from recipes r join elements e on e.recipe_id=r.id
    where r.site=? and e.status in ('approved','healed','proposed') group by r.event limit 40`
      )
      .bind(siteId),
    isKnown
  );
  return rows.map(k => ({ event: k.event, params: Object.keys(obj(readJson(k.params))), approved: !!k.ok }));
}

// Relación acción ↔ página: las acciones que llevan a esta página, o la página a la que lleva esta acción y cómo quedó clasificada.
async function relationOf(db: D1Database, siteId: string, { ctx, out, isRoute }: Element): Promise<Json | undefined> {
  if (isRoute) {
    const actions = await db
      .prepare(
        `
      select json_extract(e.ctx,'$.tag') tag, coalesce(nullif(json_extract(e.ctx,'$.text'),''), json_extract(e.ctx,'$.fields')) what, r.event
      from elements e left join recipes r on r.id=e.recipe_id
      where e.site=? and ${LANDED}=? limit 5`
      )
      .bind(siteId, ctx.path)
      .all();
    return { reached_after: actions.results };
  }
  const path = target(out);
  if (!path) return undefined;
  const page = await db
    .prepare(
      `
    select e.status, r.event from elements e left join recipes r on r.id=e.recipe_id
    where e.site=? and json_extract(e.ctx,'$.tag')='route' and json_extract(e.ctx,'$.path')=?`
    )
    .bind(siteId, path)
    .first();
  return { leads_to_page: { path, ...(page || { status: 'not classified yet' }) } };
}

// Fuera del catálogo = ignorar (la IA no puede inventar eventos).
function inCatalog(run: Run, x: Answer): Answer {
  if (x.event !== 'ignore' && !run.cat.events[x.event]) return { ...x, event: 'ignore', reason: 'fuera del catálogo: ' + x.event };
  if (x.event !== 'ignore' && full(run) && !run.names.includes(x.event)) return { ...x, event: 'ignore', reason: LIMIT + x.event };
  return x;
}
async function callAI(run: Run, ai: AI, input: Json): Promise<Answer> {
  const a = await askAI(run.env, ai, run.cat, input);
  if (!isAnswer(a)) throw new BadAnswer('La IA respondió sin evento');
  return inCatalog(run, a);
}

// Lo que propone la IA y, si sus dos pasadas no coinciden, la alternativa que se enseña a quien revisa.
export interface Alternative extends Json {
  event: string;
  params?: unknown;
}
export interface Proposal {
  answer: Answer;
  alternative: Alternative | null;
}
const isIgnored = (x: Answer): boolean => x.event === 'ignore';

// ¿Dos pasadas dicen cosas distintas? Evento o parámetros muy diferentes.
function disagree(a: Answer, b: Answer): boolean {
  if (a.event !== b.event) return true;
  // La conversión la fija el catálogo, no la IA: no cuenta como desacuerdo.
  const keys = (x: Answer): Set<string> => new Set(Object.keys(normParams(x.params)).filter(k => k !== 'currency'));
  const ka = keys(a),
    kb = keys(b);
  return ka.size || kb.size ? jaccard(ka, kb) < 0.5 : false;
}
const seenOutcome = (el: Element) => (el.out ? [el.out] : []);

// Las dos pasadas no coinciden: qué se propone y qué queda como alternativa a la vista de quien revisa.
function doubt(run: Run, el: Element, a: Answer, b: Answer): Proposal {
  // Si la primera ignoró y la segunda propone algo, se propone (para no perder un evento) y se muestra la duda.
  if (isIgnored(a)) return { answer: b, alternative: { event: 'ignore', reason: a.reason || null } };
  const clean = (x: Answer) => (isIgnored(x) ? {} : finalParams(x.event, x.params, el.ctx, seenOutcome(el), run.cfg.currency, run.cat));
  const alternative = {
    event: b.event,
    params: clean(b),
    conversion: run.cat.events[b.event]?.conversion === true,
    reason: b.reason || null
  };
  // Tras limpiar, si la alternativa queda igual a la propuesta no hay duda real que mostrar.
  const same = alternative.event === a.event && JSON.stringify(alternative.params) === JSON.stringify(clean(a));
  return { answer: a, alternative: same ? null : alternative };
}

// Doble pasada en paralelo: si las dos respuestas no coinciden, la propuesta queda marcada para revisión manual.
async function askTwice(run: Run, ai: AI, el: Element, input: Json, known: Known[]): Promise<Proposal> {
  const second = run.cfg.double_check === false ? null : callAI(run, ai, input).catch(() => null);
  let answer = await callAI(run, ai, input);
  // Validación con un reintento: si la receta tiene problemas, se le devuelven a la IA para que la corrija.
  const wrong = isIgnored(answer)
    ? []
    : problems({ event: answer.event, params: answer.params }, el.ctx, seenOutcome(el), { known, cat: run.cat });
  if (wrong.length) answer = await callAI(run, ai, { ...input, previous_answer: answer, problems: wrong }).catch(() => answer);
  const other = await second;
  return other && disagree(answer, other) ? doubt(run, el, answer, other) : { answer, alternative: null };
}

// Contexto del sitio: eventos que ya existen (con sus parámetros, para poder leerlos de la memoria del embudo) y relación acción ↔ página.
interface Around {
  known: Known[];
  relation: Json | undefined;
}
export const around = async ({ db, site }: Run, el: Element): Promise<Around> => ({
  known: await knownEvents(db, site.id),
  relation: await relationOf(db, site.id, el)
});

// Respuesta para el elemento: de la IA o del modo de prueba. Sin proveedor, null.
export async function propose(run: Run, el: Element, { known, relation }: Around, examples: unknown[]): Promise<Proposal | null> {
  const { env, db, cfg, names } = run;
  const input = {
    element: el.ctx,
    outcome_after_action: el.out,
    outcomes_seen: el.outs.length > 1 ? el.outs : undefined,
    relation,
    site_events: known,
    approved_examples: examples.length ? examples : undefined,
    paths: el.paths,
    site: { currency: cfg.currency || null, frame_origins: cfg.allowed_frame_origins, only_events: full(run) ? names : undefined }
  };
  if (run.ai === undefined) run.ai = await pickAI(env);
  let found: Proposal;
  if (run.ai) found = await askTwice(run, run.ai, el, input, known);
  else if (env.AI_MOCK) found = { answer: mock(el.ctx, el.out), alternative: null };
  else {
    await setError(db, 'Sin proveedor de IA: conecte ChatGPT o guarde una clave en Ajustes');
    return null;
  }
  await db.prepare("delete from ai_state where k='error'").run();
  return found;
}

// Recetas del sitio con este evento y los mismos parámetros (mismas claves), del mismo tipo (página o acción). active: alguna está activa.
const isSame = shape({ id: isNumber, params: orNull(isText), active: isUnknown });
export async function sameOutput(db: D1Database, siteId: string, ev: string, isRoute: boolean, params: object) {
  const keys = (x: object): string => JSON.stringify(Object.keys(x).sort());
  const rows = await many(
    db
      .prepare(
        `
    select r.id, r.params, max(case when e.status in ('approved','healed') then 1 else 0 end) active
    from recipes r join elements e on e.recipe_id=r.id
    where r.site=? and r.event=? and e.status in ('approved','healed','proposed') and (e.kind='route')=? group by r.id`
      )
      .bind(siteId, ev, isRoute ? 1 : 0),
    isSame
  );
  return rows.filter(m => keys(obj(readJson(m.params))) === keys(params));
}
