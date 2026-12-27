// Clasificación por lotes: cada elemento pendiente hereda una receta ya decidida (auto-reparación) o recibe una propuesta de la IA.
import { catalogFor } from '../catalog/catalog.ts';
import { SECTIONS } from '../catalog/standard.ts';
import { many, one } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { trace } from '../platform/trace.ts';
import { finalParams, incomplete } from '../recipes/finalize.ts';
import { SENS } from '../recipes/params.ts';
import { isText, messageOf, orNull, shape } from '../shared/guards.ts';
import { bust, logChange, saveCurrency, type Site } from '../sites/data.ts';
import { BadAnswer, type Answer } from './answer.ts';
import { confirmFor, dedupe, wrote } from './conversion.ts';
import { decided, pending, type Decided, type Element } from './element.ts';
import { loadExamples, similarExamples } from './examples.ts';
import { LIMIT, around, propose, sameOutput, setError, type Alternative, type Run } from './propose.ts';
import { repair } from './repair.ts';
import { heir, jaccard } from './similarity.ts';
import { learnTemplates } from './templates.ts';

// Una sola pasada a la vez por sitio (cron y botón Clasificar). El bloqueo caduca solo si el proceso muere y se renueva en cada elemento.
const LOCK_MS = 5 * 60e3;
export async function classify(env: Env, site: Site, limit = 10): Promise<number> {
  const db = env.DB,
    k = 'lock:classify:' + site.id,
    id = crypto.randomUUID(),
    val = (): string => Date.now() + LOCK_MS + '|' + id;
  const got = await db
    .prepare(
      `
    insert into ai_state(k,v) values(?,?)
    on conflict(k) do update set v=excluded.v where cast(ai_state.v as integer)<?`
    )
    .bind(k, val(), Date.now())
    .run();
  if (!got.meta.changes) return 0;
  const beat = (): Promise<unknown> =>
    db
      .prepare('update ai_state set v=? where k=? and v like ?')
      .bind(val(), k, '%|' + id)
      .run();
  try {
    const n = await pass(env, site, limit, beat);
    await repair(env, site, beat).catch((e: unknown) => trace('reparar', site.id, e));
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
type Result = 'done' | 'skip' | 'stop';

async function eventNames(db: D1Database, siteId: string): Promise<string[]> {
  const inUse = db
    .prepare(
      `
    select distinct r.event from recipes r join elements e on e.recipe_id=r.id
    where e.site=? and e.status in ('approved','healed','proposed')`
    )
    .bind(siteId);
  return (await many(inUse, shape({ event: isText }))).map(r => r.event);
}

async function pass(env: Env, site: Site, limit: number, beat: () => Promise<unknown>): Promise<number> {
  const cfg = site.config,
    db = env.DB,
    now = Date.now();
  await learnTemplates(env, site).catch((e: unknown) => trace('plantillas', site.id, e));
  const elements = await pending(db, site.id, cfg.pages, limit);
  if (!elements.length) return 0;
  const run: Run = {
    env,
    db,
    site,
    cfg,
    now,
    decided: await decided(db, site.id),
    names: await eventNames(db, site.id),
    cat: catalogFor(cfg)
  };
  let n = 0;
  for (const el of elements)
    try {
      await beat();
      const result = await classifyOne(run, el);
      if (result === 'stop') break;
      if (result === 'done') n++;
    } catch (e) {
      trace('clasificar', site.id, e);
    } // un elemento que falla sigue pending y no detiene a los demás
  if (run.bad) await setError(db, run.bad);
  if (n) await bust(env, site.id);
  return n;
}

async function classifyOne(run: Run, el: Element): Promise<Result> {
  const { db, site, cfg, cat } = run,
    { ctx } = el;
  // 1) Auto-reparación por similitud
  const { best, score } = closest(run.decided, el);
  if (best && score >= 0.75) return inherit(run, el, best, score);
  // 2) Clasificación con IA
  // Moneda del sitio: la de su JSON-LD/meta si existe; si no, la primera que se fijó. Una sola para todo el sitio.
  if (!cfg.currency && ctx.currency && /^[A-Z]{3}$/.test(ctx.currency)) await setCurrency(run, ctx.currency);
  let found;
  const context = await around(run, el); // si falla aquí no es la IA: el elemento espera y la cola avanza
  const examples = similarExamples(await examplesFor(run), ctx, el.out ? [el.out] : [], site.id, el.fp);
  try {
    found = await propose(run, el, context, examples);
  } catch (e) {
    if (e instanceof BadAnswer) {
      run.bad = e.message;
      return 'skip';
    } // respuesta inservible: ese elemento sigue pending y la cola avanza
    await setError(db, messageOf(e));
    return 'stop'; // fallo del proveedor: se reintenta en la siguiente pasada; lo que falta sigue pending
  }
  if (!found) return 'stop'; // sin proveedor de IA
  let { answer } = found;
  const said = isText(answer.section) && SECTIONS.includes(answer.section) ? answer.section : ctx.path === '/' ? 'home' : 'otra';
  const section = el.isRoute ? said : null; // tipo de página para section
  if (section) await db.prepare('update elements set section=? where site=? and fp=?').bind(section, site.id, el.fp).run();
  if (!cat.events[answer.event]) answer = answer.event === 'ignore' ? answer : { event: 'ignore' }; // cualquier vía (incl. modo de prueba): solo catálogo
  if (answer.event === 'ignore') return discard(run, el, answer, section);
  return saveProposal(run, el, { answer, alternative: found.alternative, examples: examples.length, section });
}

async function setCurrency(run: Run, code: string): Promise<void> {
  run.cfg.currency = code;
  await saveCurrency(run.db, run.site.id, code);
}

// Ejemplos: recetas que una persona aprobó A MANO, para elementos que se parecen a este.
// Si un proyecto cambia de cliente durante la pasada, se vuelven a cargar: lo que dejó de ser del mismo cliente no se enseña.
const isClient = shape({ client: orNull(isText), peers: orNull(isText) });
async function examplesFor(run: Run) {
  const now = await one(
    run.db
      .prepare(
        'select s.client_id client, (select group_concat(id) from (select id from sites where client_id=s.client_id order by id)) peers from sites s where s.id=?'
      )
      .bind(run.site.id),
    isClient
  );
  if (!now) throw new Error('sitio desconocido');
  if (!run.examples || run.examples.of !== now.peers)
    run.examples = { of: now.peers, list: await loadExamples(run.db, run.site.id, now.client) };
  return run.examples.list;
}

// ---- 1) Auto-reparación por similitud ----
// El elemento ya decidido que más se parece a este (del mismo tipo: página o acción) y del que puede heredar.
function closest(list: Decided[], el: Element): { best: Decided | null; score: number } {
  let best: Decided | null = null,
    score = 0;
  for (const a of list) {
    if ((a.kind === 'route') !== el.isRoute || !heir(a.words, el.words, el.ctx)) continue;
    const s = jaccard(el.words, a.words);
    if (s > score) {
      score = s;
      best = a;
    }
  }
  return { best, score };
}

async function inherit(run: Run, el: Element, best: Decided, score: number): Promise<Result> {
  const { db, site, now } = run;
  // Misma plantilla de página → mismo tipo de página (section).
  if (best.status === 'ignored') {
    await db
      .prepare("update elements set status='ignored',alias_of=?,section=coalesce(?,section) where site=? and fp=? and status='pending'")
      .bind(best.fp, best.section || null, site.id, el.fp)
      .run();
    return 'done';
  }
  // Misma receta → lo que llega a GA4 no cambia: si el original estaba activo, el reencontrado queda activo solo (recuperación).
  const st = ['approved', 'healed'].includes(best.status) ? 'healed' : 'proposed';
  const upd = await db
    .prepare("update elements set recipe_id=?,alias_of=?,status=?,section=coalesce(?,section) where site=? and fp=? and status='pending'")
    .bind(best.recipe, best.fp, st, best.section || null, site.id, el.fp)
    .run();
  if (!upd.meta.changes) return 'skip'; // alguien decidió sobre este elemento mientras tanto: el original no se toca
  if (st === 'healed') {
    const detail = 'se volvió a encontrar el elemento (similitud ' + Math.round(score * 100) + ' %)';
    await logChange(db, site.id, { fp: el.fp, event: null, action: 'reparado', detail });
    if (best.gone)
      await db.prepare("update elements set status='merged', alias_of=? where site=? and fp=?").bind(el.fp, site.id, best.fp).run();
  }
  await db.prepare('insert into heal_log(site,old_fp,new_fp,score,at) values(?,?,?,?,?)').bind(site.id, best.fp, el.fp, score, now).run();
  return 'done';
}

// ---- 2) Guardar lo que propone la IA ----
async function discard(run: Run, el: Element, answer: Answer, section: string | null): Promise<Result> {
  const { db, site } = run;
  await db.prepare("update elements set status='ignored' where site=? and fp=? and status='pending'").bind(site.id, el.fp).run();
  if (isText(answer.reason) && answer.reason.startsWith(LIMIT))
    await logChange(db, site.id, { fp: el.fp, event: null, action: 'descartado: límite de nombres', detail: answer.reason });
  remember(run, el, 'ignored', null, section);
  return 'done';
}
// Una página decidida en esta pasada también sirve de referencia para las que faltan.
function remember(run: Run, el: Element, status: string, recipe: number | null, section: string | null): void {
  if (el.isRoute) run.decided.push({ fp: el.fp, status, kind: 'route', section, recipe, words: el.words });
}

interface Draft {
  answer: Answer;
  alternative: Alternative | null;
  examples: number;
  section: string | null;
}
async function saveProposal(run: Run, el: Element, { answer, alternative, examples, section }: Draft): Promise<Result> {
  const { db, site, cfg, cat, names, now } = run;
  // Solo lo que el catálogo permite para ese evento (parámetros, valores, campos GA4 de items).
  const ev = answer.event,
    def = cat.events[ev],
    clean = finalParams(ev, answer.params, el.ctx, el.out ? [el.out] : [], cfg.currency, cat);
  if (!def || !clean) return 'skip';
  if (!cfg.currency && clean.currency?.source === 'const' && isText(clean.currency.value) && /^[A-Z]{3}$/.test(clean.currency.value))
    await setCurrency(run, clean.currency.value);
  const params = JSON.stringify(clean),
    sensitive = SENS.test(params),
    confidence = Number(answer.confidence) || 0;
  // Conversión: la define el catálogo (purchase, generate_lead, sign_up y las conversiones propias), no la IA.
  // De todos los resultados vistos vale el que tuvo una petición de escritura con 2xx (el éxito, o un "200 con error" que el texto distingue).
  const conversion = def.conversion === true,
    confirm = confirmFor(conversion, el.isRoute, el.outs.find(wrote) || el.out, answer.success_text);
  const plural = examples > 1 ? 's' : '';
  const why = String(answer.reason || '') + (examples ? ` (con ${examples} ejemplo${plural} aprobado${plural} de otros sitios)` : '');
  // Incompleto: falta un obligatorio GA4 que la memoria del embudo no puede completar.
  const missing = incomplete(ev, def, clean),
    sure = !alternative && !sensitive && !missing;
  // Variantes: ¿ya existe este evento con los mismos parámetros (mismas claves)?
  const mains = sure ? await sameOutput(db, site.id, ev, el.isRoute, clean) : [],
    same = mains.find(m => m.params === params);
  if (same) {
    // igual al que ya tenemos: no se crea nada, el elemento queda como una ubicación más del evento existente
    await db
      .prepare("update elements set recipe_id=?,status=? where site=? and fp=? and status='pending'")
      .bind(same.id, same.active ? 'approved' : 'proposed', site.id, el.fp)
      .run();
    await logChange(db, site.id, { fp: el.fp, event: ev, action: 'ubicación nueva', detail: 'misma receta que el evento existente' });
    return 'done';
  }
  const feeds = mains.some(m => m.active); // misma salida a GA4, otra forma de leer: alimenta al activo
  const saved = await db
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
      confidence,
      why || null,
      sensitive ? 1 : 0,
      'ai',
      now,
      confirm && JSON.stringify(confirm),
      alternative && JSON.stringify(alternative)
    )
    .run();
  const rid = saved.meta.last_row_id;
  // Nunca se aprueban solos: con duda, datos sensibles, conversiones (compras, leads…) ni incompletos.
  const auto = feeds || (!!cfg.auto_approve && confidence >= cfg.auto_threshold && sure && !conversion);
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
    .bind(rid, status, site.id, el.fp)
    .run();
  if (!upd.meta.changes) {
    await db.prepare('delete from recipes where id=?').bind(rid).run();
    return 'skip';
  }
  if (auto || missing) {
    const action = feeds ? 'variante activada' : auto ? 'aprobado automáticamente' : 'descartado: incompleto';
    const detail = feeds ? 'mismos parámetros que el evento activo, leídos de otra forma' : undefined;
    await logChange(db, site.id, { fp: el.fp, event: ev, action, detail });
  }
  remember(run, el, status, rid, section);
  await dedupe(db, site.id, el, ev, rid, cat);
  if (!names.includes(ev)) names.push(ev);
  return 'done';
}
