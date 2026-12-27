// Clasificación por lotes: cada elemento pendiente hereda una receta ya decidida (auto-reparación) o recibe una propuesta de la IA.
import { flag, anyPath, readJson, trace } from './pages.js';
import { pickAI } from './aikey.js';
import { catalogFor, SECTIONS } from './catalog.js';
import { askAI, mock } from './llm.js';
import { SENS, normParams, problems, finalParams, incomplete } from './recipe.js';
import { jaccard, tok, heir } from './similarity.js';
import { loadExamples, similarExamples } from './examples.js';
import { learnTemplates } from './templates.js';
import { repair } from './repair.js';
import { LANDED, confirmFor, dedupe } from './conversion.js';
import { saveKeys, saveCurrency, logc, ownRecipe } from './store.js';

// Lo que usa src/index.js sale de aquí, esté donde esté definido.
export { SENS, saveKeys, ownRecipe };
export { ask } from './llm.js';

// Una sola pasada a la vez por sitio (cron y botón Clasificar). El bloqueo caduca solo si el proceso muere y se renueva en cada elemento.
const LIMIT = 'límite de nombres de evento: ';
const LOCK_MS = 5 * 60e3;
export async function classify(env, site, limit = 10) {
  const db = env.DB,
    k = 'lock:classify:' + site.id,
    id = crypto.randomUUID(),
    val = () => Date.now() + LOCK_MS + '|' + id;
  const got = await db
    .prepare(
      `
    insert into ai_state(k,v) values(?,?)
    on conflict(k) do update set v=excluded.v where cast(ai_state.v as integer)<?`
    )
    .bind(k, val(), Date.now())
    .run();
  if (!got.meta.changes) return 0;
  const beat = () =>
    db
      .prepare('update ai_state set v=? where k=? and v like ?')
      .bind(val(), k, '%|' + id)
      .run();
  try {
    const n = await pass(env, site, limit, beat);
    await repair(env, site, beat).catch(e => trace('reparar', site.id, e));
    return n;
  } finally {
    await db
      .prepare('delete from ai_state where k=? and v like ?')
      .bind(k, '%|' + id)
      .run();
  }
}

// ---- La pasada ----
// Qué pasó con un elemento: resuelto (cuenta), sin resolver (sigue pending o lo decidió otra persona) o hay que parar la pasada.
const DONE = 'done',
  SKIP = 'skip',
  STOP = 'stop';

const setError = (db, m) => db.prepare("insert or replace into ai_state(k,v) values('error',?)").bind(m).run();
const paths = row => readJson(row.paths, []);
// Al llegar a max_event_names solo se reutilizan los nombres en uso.
const full = run => run.names.length >= (run.cfg.max_event_names ?? 150);

// Elementos pendientes de la pasada: los más vistos, con las páginas prioritarias primero.
async function pendingRows(db, siteId, pg, limit) {
  return (
    await db.prepare("select * from elements where site=? and status='pending' order by count desc limit 60").bind(siteId).all()
  ).results
    .filter(r => readJson(r.ctx)) // un contexto dañado no bloquea la cola
    .filter(r => !paths(r).length || !paths(r).every(x => flag(pg, x, 'ignore'))) // páginas ignoradas no se clasifican
    .sort((a, b) => anyPath(pg, paths(b), 'priority') - anyPath(pg, paths(a), 'priority')) // páginas prioritarias primero
    .slice(0, limit);
}

// Referencias para la similitud. Las páginas también se comparan con páginas propuestas o ignoradas de la misma plantilla,
// para no llamar a la IA una vez por cada producto o artículo.
async function references(db, siteId) {
  return (
    await db
      .prepare(
        `
    select fp,ctx,recipe_id,status,kind,section,misses,present_ever from elements
    where site=? and ((status in ('approved','healed') and recipe_id is not null)
      or (kind='route' and (status='ignored' or (status='proposed' and recipe_id is not null))))`
      )
      .bind(siteId)
      .all()
  ).results
    .filter(r => readJson(r.ctx))
    .map(r => ({ ...r, t: tok(JSON.parse(r.ctx)) }));
}

// Nombres de evento en uso.
async function eventNames(db, siteId) {
  return (
    await db
      .prepare(
        `
    select distinct r.event from recipes r join elements e on e.recipe_id=r.id
    where e.site=? and e.status in ('approved','healed','proposed')`
      )
      .bind(siteId)
      .all()
  ).results.map(r => r.event);
}

async function pass(env, site, limit, beat) {
  const cfg = site.config,
    db = env.DB,
    now = Date.now();
  await learnTemplates(env, site, cfg).catch(e => trace('plantillas', site.id, e));
  const rows = await pendingRows(db, site.id, cfg.pages || [], limit);
  if (!rows.length) return 0;
  const appr = await references(db, site.id);
  const names = await eventNames(db, site.id);
  // Estado de la pasada. cat: catálogo efectivo (GA4 estándar + propio del sitio). ai: la IA que responde (se averigua al primer uso).
  // examples: recetas aprobadas a mano (se cargan al primer uso). bad: última respuesta inservible de la IA.
  const run = { env, db, site, cfg, now, appr, names, cat: catalogFor(cfg), ai: undefined, examples: null, bad: null };
  let n = 0;
  for (const row of rows)
    try {
      await beat();
      const result = await classifyRow(run, row);
      if (result === STOP) break;
      if (result === DONE) n++;
    } catch (e) {
      trace('clasificar', site.id, e);
    } // un elemento que falla sigue pending y no detiene a los demás
  if (run.bad) await setError(db, run.bad);
  if (n) await env.CACHE.delete('r:' + site.id);
  return n;
}

async function classifyRow(run, row) {
  const { db, site, cfg, cat } = run;
  const ctx = JSON.parse(row.ctx),
    out = readJson(row.outcome),
    t = tok(ctx);
  const el = { row, ctx, out, t, isRoute: ctx.tag === 'route' };
  // 1) Auto-reparación por similitud
  const { best, score } = closest(run.appr, el);
  if (best && score >= 0.75) return inherit(run, el, best, score);
  // 2) Clasificación con IA
  // Moneda del sitio: la de su JSON-LD/meta si existe; si no, la primera que se fijó. Una sola para todo el sitio.
  if (!cfg.currency && /^[A-Z]{3}$/.test(ctx.currency || '')) await setCurrency(run, ctx.currency);
  // Contexto del sitio: eventos que ya existen (con sus parámetros, para poder leerlos de la memoria del embudo)
  // y relación acción ↔ página: qué acciones llevan a esta página, o a qué página lleva esta acción y cómo quedó clasificada.
  const known = await knownEvents(db, site.id);
  const relation = await relationOf(db, site.id, el);
  // Ejemplos: recetas que una persona aprobó A MANO en cualquier sitio, para elementos que se parecen a este.
  // Si un proyecto cambia de cliente durante la pasada, se vuelven a cargar: lo que dejó de ser del mismo cliente no se enseña.
  const now = await db
    .prepare(
      'select s.client_id client, (select group_concat(id) from (select id from sites where client_id=s.client_id order by id)) peers from sites s where s.id=?'
    )
    .bind(site.id)
    .first();
  if (!run.examples || run.peers !== now.peers) {
    site.client = now.client;
    run.peers = now.peers;
    run.examples = await loadExamples(db, site);
  }
  const exs = similarExamples(run.examples, ctx, out, site.id, row.fp);
  let answer;
  try {
    answer = await propose(run, el, { known, relation, exs });
  } catch (e) {
    if (e.bad) {
      run.bad = String(e.message);
      return SKIP;
    } // respuesta inservible: ese elemento sigue pending y la cola avanza
    await setError(db, String(e.message));
    return STOP; // fallo del proveedor: se reintenta en la siguiente pasada; lo que falta sigue pending
  }
  if (!answer) return STOP; // sin proveedor de IA
  let r = answer.r;
  const sec = el.isRoute ? (SECTIONS.includes(r?.section) ? r.section : ctx.path === '/' ? 'home' : 'otra') : null; // tipo de página para section
  if (sec) await db.prepare('update elements set section=? where site=? and fp=?').bind(sec, site.id, row.fp).run();
  if (!r || (r.event !== 'ignore' && !cat.events[r.event])) r = { event: 'ignore' }; // cualquier vía (incl. modo de prueba): solo catálogo
  if (r.event === 'ignore') return discard(run, el, r, sec);
  return saveProposal(run, el, { r, alt: answer.alt, exs, sec });
}

const setCurrency = (run, code) => {
  run.cfg.currency = code;
  return saveCurrency(run.db, run.site.id, code);
};

// ---- 1) Auto-reparación por similitud ----
// El elemento ya decidido que más se parece a este (del mismo tipo: página o acción) y del que puede heredar.
function closest(appr, { t, ctx, isRoute }) {
  let best = null,
    score = 0;
  for (const a of appr) {
    if ((a.kind === 'route') !== isRoute || !heir(a, t, ctx)) continue;
    const s = jaccard(t, a.t);
    if (s > score) {
      score = s;
      best = a;
    }
  }
  return { best, score };
}

async function inherit(run, { row }, best, score) {
  const { db, site, now } = run;
  // Misma plantilla de página → mismo tipo de página (section).
  if (best.status === 'ignored') {
    await db
      .prepare("update elements set status='ignored',alias_of=?,section=coalesce(?,section) where site=? and fp=? and status='pending'")
      .bind(best.fp, best.section || null, site.id, row.fp)
      .run();
    return DONE;
  }
  // Misma receta → lo que llega a GA4 no cambia: si el original estaba activo, el reencontrado queda activo solo (recuperación).
  const st = ['approved', 'healed'].includes(best.status) ? 'healed' : 'proposed';
  const upd = await db
    .prepare("update elements set recipe_id=?,alias_of=?,status=?,section=coalesce(?,section) where site=? and fp=? and status='pending'")
    .bind(best.recipe_id, best.fp, st, best.section || null, site.id, row.fp)
    .run();
  if (!upd.meta.changes) return SKIP; // alguien decidió sobre este elemento mientras tanto: el original no se toca
  if (st === 'healed')
    await logc(db, site.id, row.fp, null, 'reparado', 'se volvió a encontrar el elemento (similitud ' + Math.round(score * 100) + ' %)');
  if (st === 'healed' && best.present_ever && best.misses >= 3)
    await db.prepare("update elements set status='merged', alias_of=? where site=? and fp=?").bind(row.fp, site.id, best.fp).run();
  await db.prepare('insert into heal_log(site,old_fp,new_fp,score,at) values(?,?,?,?,?)').bind(site.id, best.fp, row.fp, score, now).run();
  return DONE;
}

// ---- 2) Clasificación con IA ----
// Eventos que el sitio ya tiene, con los nombres de sus parámetros y si alguno está activo.
async function knownEvents(db, siteId) {
  return (
    await db
      .prepare(
        `
    select r.event, r.params, max(case when e.status in ('approved','healed') then 1 else 0 end) ok
    from recipes r join elements e on e.recipe_id=r.id
    where r.site=? and e.status in ('approved','healed','proposed') group by r.event limit 40`
      )
      .bind(siteId)
      .all()
  ).results.map(k => ({ event: k.event, params: Object.keys(JSON.parse(k.params || '{}')), approved: !!k.ok }));
}

// Relación acción ↔ página: las acciones que llevan a esta página, o la página a la que lleva esta acción y cómo quedó clasificada.
async function relationOf(db, siteId, { ctx, out, isRoute }) {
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
  const target = out?.landed?.path || out?.url;
  if (!target) return undefined;
  const page = await db
    .prepare(
      `
    select e.status, r.event from elements e left join recipes r on r.id=e.recipe_id
    where e.site=? and json_extract(e.ctx,'$.tag')='route' and json_extract(e.ctx,'$.path')=?`
    )
    .bind(siteId, target)
    .first();
  return { leads_to_page: { path: target, ...(page || { status: 'not classified yet' }) } };
}

// Fuera del catálogo = ignorar (la IA no puede inventar eventos).
function inCatalog(run, x) {
  if (x.event !== 'ignore' && !run.cat.events[x.event]) return { ...x, event: 'ignore', reason: 'fuera del catálogo: ' + x.event };
  if (x.event !== 'ignore' && full(run) && !run.names.includes(x.event)) return { ...x, event: 'ignore', reason: LIMIT + x.event };
  return x;
}

async function callAI(run, input) {
  const a = await askAI(run.env, run.ai, run.cat, input);
  if (!a || typeof a.event !== 'string' || !a.event) throw Object.assign(new Error('La IA respondió sin evento'), { bad: true });
  return inCatalog(run, a);
}

// Respuesta para el elemento: de la IA (con su alternativa si hay duda) o del modo de prueba. Sin proveedor, null.
async function propose(run, { row, ctx, out }, { known, relation, exs }) {
  const { env, db, cfg, names } = run;
  const outs = readJson(row.outcomes, out ? [out] : []);
  const input = {
    element: ctx,
    outcome_after_action: out,
    outcomes_seen: outs.length > 1 ? outs : undefined,
    relation,
    site_events: known,
    approved_examples: exs.length ? exs : undefined,
    paths: paths(row),
    site: { currency: cfg.currency || null, frame_origins: cfg.allowed_frame_origins, only_events: full(run) ? names : undefined }
  };
  if (run.ai === undefined) run.ai = await pickAI(env);
  let r,
    alt = null;
  if (run.ai) ({ r, alt } = await askTwice(run, { ctx, out }, input, known));
  else if (env.AI_MOCK) r = mock(ctx, out);
  else {
    await setError(db, 'Sin proveedor de IA: conecta ChatGPT o guarda una clave en Ajustes');
    return null;
  }
  await db.prepare("delete from ai_state where k='error'").run();
  return { r, alt };
}

// Doble pasada en paralelo: si las dos respuestas no coinciden, la propuesta queda marcada para revisión manual.
async function askTwice(run, { ctx, out }, input, known) {
  const { cfg, cat } = run;
  const second = cfg.double_check === false ? null : callAI(run, input).catch(() => null);
  let r = await callAI(run, input);
  // Validación con un reintento: si la receta tiene problemas, se le devuelven a la IA para que la corrija.
  const errs = r && r.event !== 'ignore' ? problems(r, ctx, out, { known, cat }) : [];
  if (errs.length) {
    const r2 = await callAI(run, { ...input, previous_answer: r, problems: errs }).catch(() => null);
    if (r2 && r2.event) r = r2;
  }
  const b = second && (await second);
  return b && b.event && disagree(r, b) ? doubt(run, { ctx, out }, r, b) : { r, alt: null };
}

// ¿Dos pasadas dicen cosas distintas? Evento o parámetros muy diferentes.
function disagree(a, b) {
  if (a.event !== b.event) return true;
  // La conversión la fija el catálogo, no la IA: no cuenta como desacuerdo.
  const keys = x => new Set(Object.keys(normParams(x.params)).filter(k => k !== 'currency'));
  const ka = keys(a),
    kb = keys(b);
  return ka.size || kb.size ? jaccard(ka, kb) < 0.5 : false;
}

// Las dos pasadas no coinciden: qué se propone y qué queda como alternativa a la vista de quien revisa.
function doubt(run, { ctx, out }, r, b) {
  // Si la primera ignoró y la segunda propone algo, se propone (para no perder un evento) y se muestra la duda.
  if (r.event === 'ignore') return { r: b, alt: { event: 'ignore', reason: r.reason || null } };
  const clean = x => (x.event === 'ignore' ? {} : finalParams(x.event, x.params, ctx, out, run.cfg.currency, run.cat));
  const alt = { event: b.event, params: clean(b), conversion: run.cat.events[b.event]?.conversion === true, reason: b.reason || null };
  // Tras limpiar, si la alternativa queda igual a la propuesta no hay duda real que mostrar.
  const same = alt.event === r.event && JSON.stringify(alt.params) === JSON.stringify(clean(r));
  return { r, alt: same ? null : alt };
}

// ---- Guardar el resultado ----
async function discard(run, { row, t, isRoute }, r, sec) {
  const { db, site } = run;
  await db.prepare("update elements set status='ignored' where site=? and fp=? and status='pending'").bind(site.id, row.fp).run();
  if (r.reason?.startsWith?.(LIMIT)) await logc(db, site.id, row.fp, null, 'descartado: límite de nombres', r.reason);
  if (isRoute) run.appr.push({ fp: row.fp, status: 'ignored', kind: 'route', t, section: sec });
  return DONE;
}

// De todos los resultados vistos, el que tuvo una petición de escritura con 2xx (el éxito, o un "200 con error" que el texto distingue).
const wrote = o => (o?.net || []).some(n => n.s >= 200 && n.s < 300 && ['POST', 'PUT', 'PATCH', '?'].includes(n.m));

// Recetas del sitio con este evento y los mismos parámetros (mismas claves), del mismo tipo (página o acción). on1: alguna está activa.
async function sameOutput(db, siteId, ev, isRoute, clean) {
  const keys = JSON.stringify(Object.keys(clean).sort());
  return (
    await db
      .prepare(
        `
    select r.id, r.params, max(case when e.status in ('approved','healed') then 1 else 0 end) on1
    from recipes r join elements e on e.recipe_id=r.id
    where r.site=? and r.event=? and e.status in ('approved','healed','proposed') and (e.kind='route')=? group by r.id`
      )
      .bind(siteId, ev, isRoute ? 1 : 0)
      .all()
  ).results.filter(m => JSON.stringify(Object.keys(JSON.parse(m.params || '{}')).sort()) === keys);
}

async function saveProposal(run, { row, ctx, out, t, isRoute }, { r, alt, exs, sec }) {
  const { db, site, cfg, cat, names, now } = run;
  // Solo lo que el catálogo permite para ese evento (parámetros, valores, campos GA4 de items).
  const ev = r.event,
    def = cat.events[ev];
  const clean = finalParams(ev, r.params, ctx, out, cfg.currency, cat);
  if (!cfg.currency && clean.currency?.source === 'const' && /^[A-Z]{3}$/.test(clean.currency.value))
    await setCurrency(run, clean.currency.value);
  const params = JSON.stringify(clean),
    sens = SENS.test(params) ? 1 : 0,
    conf = +r.confidence || 0;
  // Conversión: la define el catálogo (purchase, generate_lead, sign_up y las conversiones propias), no la IA.
  r.conversion = def.conversion === true;
  const outsAll = readJson(row.outcomes, [out]);
  const confirm = confirmFor(r.conversion === true, isRoute, outsAll.find(wrote) || out, r.success_text);
  const plural = exs.length > 1 ? 's' : '';
  const why = (r.reason || '') + (exs.length ? ` (con ${exs.length} ejemplo${plural} aprobado${plural} de otros sitios)` : '');
  // Incompleto: falta un obligatorio GA4 que la memoria del embudo no puede completar.
  const missing = incomplete(ev, def, clean);
  // Variantes: ¿ya existe este evento con los mismos parámetros (mismas claves)?
  const mains = await sameOutput(db, site.id, ev, isRoute, clean);
  const same = !alt && !sens && !missing && mains.find(m => m.params === params);
  if (same) {
    // igual al que ya tenemos: no se crea nada, el elemento queda como una ubicación más del evento existente
    await db
      .prepare("update elements set recipe_id=?,status=? where site=? and fp=? and status='pending'")
      .bind(same.id, same.on1 ? 'approved' : 'proposed', site.id, row.fp)
      .run();
    await logc(db, site.id, row.fp, ev, 'ubicación nueva', 'misma receta que el evento existente');
    return DONE;
  }
  const feeds = !alt && !sens && !missing && mains.some(m => m.on1); // misma salida a GA4, otra forma de leer: alimenta al activo
  const rid = (
    await db
      .prepare(
        `
    insert into recipes(site,event,kind,params,confidence,reason,sensitive,created_by,updated_at,confirm,review)
    values(?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        site.id,
        ev,
        def.kind,
        params,
        conf,
        why || null,
        sens,
        'ai',
        now,
        confirm && JSON.stringify(confirm),
        alt && JSON.stringify(alt)
      )
      .run()
  ).meta.last_row_id;
  // Nunca se aprueban solos: con duda, datos sensibles, conversiones (compras, leads…) ni incompletos.
  const auto = feeds || (cfg.auto_approve && conf >= cfg.auto_threshold && !sens && !alt && !r.conversion && !missing);
  if (auto)
    await db
      .prepare('update recipes set approved_how=? where id=?')
      .bind(feeds ? 'variant' : 'auto', rid)
      .run();
  // Incompleto tras el reintento: no se propone, queda descartado (se puede restaurar).
  const status = auto ? 'approved' : missing ? 'ignored' : 'proposed';
  // Si mientras la IA respondía alguien decidió sobre este elemento, manda esa decisión.
  const upd = await db
    .prepare("update elements set recipe_id=?,status=? where site=? and fp=? and status='pending'")
    .bind(rid, status, site.id, row.fp)
    .run();
  if (!upd.meta.changes) {
    await db.prepare('delete from recipes where id=?').bind(rid).run();
    return SKIP;
  }
  if (feeds || auto || missing) {
    const action = feeds ? 'variante activada' : auto ? 'aprobado automáticamente' : 'descartado: incompleto';
    await logc(db, site.id, row.fp, ev, action, feeds ? 'mismos parámetros que el evento activo, leídos de otra forma' : null);
  }
  if (isRoute) run.appr.push({ fp: row.fp, recipe_id: rid, status, kind: 'route', t, section: sec });
  await dedupe(db, site.id, isRoute, ctx, out, ev, rid, cat);
  if (!names.includes(ev)) names.push(ev);
  return DONE;
}
