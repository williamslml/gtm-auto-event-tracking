// Reparación: una receta activa que ya no lee un dato obligatorio recibe una alternativa de la IA, que decide una persona.
import { catalogFor } from '../catalog/catalog.ts';
import { many } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { trace } from '../platform/trace.ts';
import { ownRecipe } from '../recipes/data.ts';
import { finalParams } from '../recipes/finalize.ts';
import { toParams } from '../shared/params.ts';
import { readContext, readOutcome, storedContext } from '../shared/context.ts';
import { isNumber, isText, messageOf, obj, orNull, readJson, shape, texts, type Json } from '../shared/guards.ts';
import { logChange, type Site } from '../sites/data.ts';
import { BadAnswer } from './answer.ts';
import { askAI } from './ask.ts';
import { pickAI, type AI } from './key.ts';

// Errores al pedir otra receta. CONTENT: por lo que se envió, repetirlo igual no sirve. ACCESS: clave, saldo, modelo o límite, y afecta a
// todas las peticiones. Los demás (caída, tiempo agotado) son de esa petición y se reintentan en otra pasada.
const CONTENT = /^((LLM|ChatGPT) (400|413|422)\b|Respuesta incompleta|ChatGPT falló: (context_length|invalid_prompt))/;
const ACCESS = /^(LLM|ChatGPT) (401|402|403|404|429)\b/;
const WEEK_MS = 7 * 864e5;

const isBroken = shape({
  k: isText,
  v: isText,
  fp: isText,
  ctx: orNull(isText),
  outcome: orNull(isText),
  id: isNumber,
  event: isText,
  params: orNull(isText)
});
type Broken = typeof isBroken extends (x: unknown) => x is infer T ? T : never;
// Avisos de /report con tres sesiones o más, de recetas activas sin alternativa pendiente, que fallan en la mayoría de los intentos
// de sus dos últimos días con uso y a las que no se les pidió otra esta semana. Primero las que aún no se han intentado; tres por pasada.
const broken = (db: D1Database, siteId: string, pre: string, now: number): Promise<Broken[]> =>
  many(
    db
      .prepare(
        `
  select a.k, a.v, e.fp, e.ctx, e.outcome, r.id, r.event, r.params
  from ai_state a join elements e on e.site=? and a.k=?||e.fp join recipes r on r.id=e.recipe_id
  where substr(a.k,1,?)=? and json_extract(a.v,'$.n')>=3 and coalesce(json_extract(a.v,'$.asked'),0)<?
    and e.status in ('approved','healed') and r.review is null
    and (select sum(u)>sum(f) from (
      select unresolved u, fires+coalesce(covered,0) f from stats s where s.site=e.site and s.fp=e.fp order by s.day desc limit 2))
  order by coalesce(json_extract(a.v,'$.tried'),0) limit 3`
      )
      .bind(siteId, pre, pre.length, pre, now - WEEK_MS),
    isBroken
  );

// Pide a la IA otra receta para el elemento del aviso y, si arregla lo que falla, la deja como alternativa por revisar.
async function repairOne(env: Env, site: Site, ai: AI, now: number, row: Broken): Promise<void> {
  const db = env.DB,
    cfg = site.config,
    cat = catalogFor(cfg),
    report = obj(readJson(row.v)),
    missing = texts(report.missing),
    ctx = readContext(report.ctx) || storedContext(readJson(row.ctx)),
    out = readOutcome(readJson(row.outcome)),
    old = toParams(readJson(row.params));
  // Atendido: se vuelve a contar desde cero y solo se pide otra si los fallos siguen.
  const attended = (): Promise<unknown> =>
    db.prepare("update ai_state set v=json_set(v,'$.asked',?,'$.n',0) where k=?").bind(now, row.k).run();
  // Un aviso guardado sin sus datos no dice qué arreglar: se da por atendido para que no ocupe el sitio de los demás.
  if (!missing.length) {
    trace('reparar', site.id, 'aviso sin los datos que faltan');
    await attended();
    return;
  }
  const input = {
    element: ctx,
    outcome_after_action: out,
    site: { currency: cfg.currency || null, frame_origins: cfg.allowed_frame_origins },
    previous_answer: { event: row.event, params: old },
    problems: missing.map(
      k => `param "${k}" no longer finds a value on the current page; read it another way and keep the event "${row.event}"`
    )
  };
  let answer: Json = {};
  try {
    answer = await askAI(env, ai, cat, input);
  } catch (e) {
    if (ACCESS.test(messageOf(e))) throw e;
    trace('reparar', site.id, e);
    if (!(e instanceof BadAnswer) && !CONTENT.test(messageOf(e))) {
      // Primero las que aún no se han intentado.
      await db.prepare("update ai_state set v=json_set(v,'$.tried',?) where k=?").bind(Date.now(), row.k).run();
      return;
    }
  }
  await attended();
  if (answer.event !== row.event) return;
  const next = finalParams(row.event, answer.params, ctx, out ? [out] : [], cfg.currency, cat);
  if (!next) return;
  // Solo cambia lo que fallaba.
  const params = { ...next, ...old };
  for (const k of missing) if (next[k]) params[k] = next[k];
  // No arregla lo que falla.
  if (missing.some(k => !params[k] || JSON.stringify(params[k]) === JSON.stringify(old[k]))) return;
  const review = JSON.stringify({
    event: row.event,
    params,
    conversion: cat.events[row.event]?.conversion === true,
    reason: 'La receta activa dejó de leer: ' + missing.join(', ') + '. Elige si usas la nueva.'
  });
  await db
    .prepare('update recipes set review=? where id=?')
    .bind(review, await ownRecipe(db, site.id, row.fp, row.id))
    .run();
  const detail = 'dejó de leer: ' + missing.join(', ');
  await logChange(db, site.id, { fp: row.fp, event: row.event, action: 'receta nueva por revisar', detail });
}

// Recetas activas que ya no leen un dato obligatorio (avisos de /report): tras tres sesiones se pide otra a la IA, si falla la
// mayoría de los intentos de sus dos últimos días con uso (un carrito vacío de vez en cuando no es una receta rota), como mucho una vez por
// semana y elemento. La activa sigue igual; la nueva queda como alternativa y la decide una persona.
export async function repair(env: Env, site: Site, beat: () => Promise<unknown>): Promise<void> {
  const now = Date.now(),
    rows = await broken(env.DB, site.id, 'report:' + site.id + ':', now);
  if (!rows.length) return;
  const ai = await pickAI(env);
  if (!ai) return;
  for (const row of rows) {
    await beat();
    await repairOne(env, site, ai, now, row);
  }
}
