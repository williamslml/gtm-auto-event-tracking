// Reparación: una receta activa que ya no lee un dato obligatorio recibe una alternativa de la IA, que decide una persona.
import { readJson, trace } from './pages.js';
import { ready as chatgptReady } from './chatgpt.js';
import { catalogFor } from './catalog.js';
import { askAI } from './llm.js';
import { finalParams } from './recipe.js';
import { logc, ownRecipe } from './store.js';

// Errores al pedir otra receta. CONTENT: por lo que se envió, repetirlo igual no sirve. ACCESS: clave, saldo, modelo o límite, y afecta a
// todas las peticiones. Los demás (caída, tiempo agotado) son de esa petición y se reintentan en otra pasada.
const CONTENT = /^((LLM|ChatGPT) (400|413|422)\b|Respuesta incompleta|ChatGPT falló: (context_length|invalid_prompt))/;
const ACCESS = /^(LLM|ChatGPT) (401|402|403|404|429)\b/;
const WEEK_MS = 7 * 864e5;

// Avisos de /report con tres sesiones o más, de recetas activas sin alternativa pendiente, que fallan en la mayoría de los intentos
// de sus dos últimos días con uso y a las que no se les pidió otra esta semana. Primero las que aún no se han intentado; tres por pasada.
const broken = async (db, siteId, pre, now) =>
  (
    await db
      .prepare(
        `
  select a.k, a.v, e.fp, e.ctx, e.outcome, r.*
  from ai_state a join elements e on e.site=? and a.k=?||e.fp join recipes r on r.id=e.recipe_id
  where substr(a.k,1,?)=? and json_extract(a.v,'$.n')>=3 and coalesce(json_extract(a.v,'$.asked'),0)<?
    and e.status in ('approved','healed') and r.review is null
    and (select sum(u)>sum(f) from (
      select unresolved u, fires+coalesce(covered,0) f from stats s where s.site=e.site and s.fp=e.fp order by s.day desc limit 2))
  order by coalesce(json_extract(a.v,'$.tried'),0) limit 3`
      )
      .bind(siteId, pre, pre.length, pre, now - WEEK_MS)
      .all()
  ).results;

// Pide a la IA otra receta para el elemento del aviso y, si arregla lo que falla, la deja como alternativa por revisar.
async function repairOne({ env, db, site, cfg, cat, cg, now }, row) {
  const rep = readJson(row.v, {}),
    ctx = rep.ctx || readJson(row.ctx, {}),
    out = readJson(row.outcome),
    old = readJson(row.params, {});
  // Un aviso guardado sin sus datos no dice qué arreglar: se da por atendido para que no ocupe el sitio de los demás.
  if (!Array.isArray(rep.missing) || !rep.missing.length) {
    trace('reparar', site.id, 'aviso sin los datos que faltan');
    await db.prepare("update ai_state set v=json_set(v,'$.asked',?,'$.n',0) where k=?").bind(now, row.k).run();
    return;
  }
  const input = {
    element: ctx,
    outcome_after_action: out,
    site: { currency: cfg.currency || null, frame_origins: cfg.allowed_frame_origins },
    previous_answer: { event: row.event, params: old },
    problems: rep.missing.map(
      k => `param "${k}" no longer finds a value on the current page; read it another way and keep the event "${row.event}"`
    )
  };
  let a;
  try {
    a = await askAI(env, cg, cat, input);
  } catch (e) {
    if (ACCESS.test(e.message)) throw e;
    trace('reparar', site.id, e);
    if (!e.bad && !CONTENT.test(e.message)) {
      // Primero las que aún no se han intentado.
      await db.prepare("update ai_state set v=json_set(v,'$.tried',?) where k=?").bind(Date.now(), row.k).run();
      return;
    }
  }
  // Se vuelve a contar desde cero: solo se pide otra si los fallos siguen.
  await db.prepare("update ai_state set v=json_set(v,'$.asked',?,'$.n',0) where k=?").bind(now, row.k).run();
  if (a?.event !== row.event || !cat.events[row.event]) return;
  const next = finalParams(row.event, a.params, ctx, out, cfg.currency, cat);
  // Solo cambia lo que fallaba.
  const params = { ...next, ...old, ...Object.fromEntries(rep.missing.filter(k => next[k]).map(k => [k, next[k]])) };
  // No arregla lo que falla.
  if (rep.missing.some(k => !params[k] || JSON.stringify(params[k]) === JSON.stringify(old[k]))) return;
  const review = JSON.stringify({
    event: row.event,
    params,
    conversion: cat.events[row.event].conversion === true,
    reason: 'La receta activa dejó de leer: ' + rep.missing.join(', ') + '. Elige si usas la nueva.'
  });
  await db
    .prepare('update recipes set review=? where id=?')
    .bind(review, await ownRecipe(db, site.id, row.fp, row.id))
    .run();
  await logc(db, site.id, row.fp, row.event, 'receta nueva por revisar', 'dejó de leer: ' + rep.missing.join(', '));
}

// Recetas activas que ya no leen un dato obligatorio (avisos de /report): tras tres sesiones se pide otra a la IA, si falla la
// mayoría de los intentos de sus dos últimos días con uso (un carrito vacío de vez en cuando no es una receta rota), como mucho una vez por
// semana y elemento. La activa sigue igual; la nueva queda como alternativa y la decide una persona.
export async function repair(env, site, beat) {
  const db = env.DB,
    cfg = site.config,
    pre = 'report:' + site.id + ':',
    now = Date.now();
  const rows = await broken(db, site.id, pre, now);
  if (!rows.length) return;
  const cg = await chatgptReady(env),
    cat = catalogFor(cfg);
  if (!cg && !env.LLM_KEY) return;
  for (const row of rows) {
    await beat();
    await repairOne({ env, db, site, cfg, cat, cg, now }, row);
  }
}
