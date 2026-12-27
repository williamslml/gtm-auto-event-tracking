// Señales del script: /collect guarda lo que el script ve en el sitio y /report avisa de una receta que ya no lee un dato.
import { flag, match, readJson, trace } from './pages.js';
import { readBody } from './body.js';
import { FP, H, ORIGIN, isObj, arr } from './http.js';
import { getSite } from './sites.js';
import { allowed, full, reserve } from './limit.js';

// Contexto y resultado tal como los espera el resto del código: lo que llega con otro tipo se quita (el elemento se conserva).
const MAX_BODY = 500000,
  MAX_CTX = 64000,
  MAX_ITEMS = 1000; // el script corta cada envío a 60 KB, donde no caben tantos: solo frena un abuso
const TEXTS = [
  'role',
  'type',
  'text',
  'title',
  'heading',
  'href',
  'fields',
  'formId',
  'og',
  'from',
  'step',
  'currency',
  'choice',
  'media',
  'host',
  'zone',
  'example'
];
// Listas de textos con su aspecto ({ t, fs, fw… }): solo valores simples. Un objeto con su propio toString rompería a quien lo lea.
const simple = o => Object.fromEntries(Object.entries(o).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)));
const entries = list =>
  arr(list)
    .filter(isObj)
    .map(simple)
    .filter(o => Object.values(o).some(v => typeof v === 'string'));
function cleanCtx(c) {
  if (!isObj(c) || typeof c.tag !== 'string' || !/^[\w-]{1,40}$/.test(c.tag) || typeof c.path !== 'string') return null;
  const o = { ...c };
  for (const k of TEXTS) if (o[k] != null && typeof o[k] !== 'string') delete o[k];
  for (const k of ['types', 'data']) if (o[k] != null) o[k] = arr(o[k]).filter(x => typeof x === 'string');
  for (const k of ['view', 'neighbors', 'query']) if (o[k] != null) o[k] = entries(o[k]);
  // Cuántos elementos iguales hay (botones gemelos o tarjetas de un listado) y qué opciones muestran.
  for (const k of ['group', 'cmp'])
    if (o[k] != null) {
      if (!isObj(o[k]) || !Number.isFinite(o[k].count)) delete o[k];
      else
        o[k] = { count: o[k].count, ...(Array.isArray(o[k].options) ? { options: o[k].options.filter(x => typeof x === 'string') } : {}) };
    }
  if (o.item != null) {
    if (isObj(o.item) && Array.isArray(o.item.texts)) o.item = { ...o.item, texts: entries(o.item.texts) };
    else delete o.item;
  }
  if (o.rows != null) {
    if (isObj(o.rows) && Array.isArray(o.rows.sample)) o.rows = { ...o.rows, sample: o.rows.sample.filter(Array.isArray).map(entries) };
    else delete o.rows;
  }
  for (const k of ['stores', 'rows', 'neighbors']) if (JSON.stringify(o).length > MAX_CTX) delete o[k]; // demasiado grande: primero sobra lo accesorio
  return JSON.stringify(o).length > MAX_CTX ? null : o;
}
function cleanOutcome(x) {
  if (!isObj(x) || !Object.keys(x).length) return null;
  const o = { ...x };
  if (o.url != null && typeof o.url !== 'string') delete o.url;
  if (o.added != null) o.added = arr(o.added).filter(isObj);
  if (o.net != null) o.net = arr(o.net).filter(n => isObj(n) && typeof n.m === 'string' && typeof n.p === 'string');
  if (o.landed != null && !(isObj(o.landed) && typeof o.landed.path === 'string')) delete o.landed;
  const s = JSON.stringify(o);
  return s === '{}' || s.length > MAX_CTX ? null : s;
}
const count = v => (Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), 10000) : 0);
// Si un lote falla, se guarda sentencia a sentencia: una mala no arrastra a las demás.
// Devuelve cuántas filas escribió, contando los índices, como las cuenta Cloudflare.
async function save(db, st, site) {
  let rows = 0;
  const add = r => (rows += r?.meta?.rows_written || 0);
  for (let i = 0; i < st.length; i += 50) {
    const part = st.slice(i, i + 50);
    try {
      (await db.batch(part)).forEach(add);
    } catch (e) {
      trace('collect', site, e);
      for (const x of part) add(await x.run().catch(() => null));
    }
  }
  return rows;
}

// Dominio marcado como de pruebas en el dashboard.
const isTest = (cfg, org) => arr(cfg.test_origins).some(x => match(String(x).toLowerCase(), org.toLowerCase()));

export async function collect(req, env) {
  try {
    const text = await readBody(req, MAX_BODY);
    const d = JSON.parse(text);
    if (!isObj(d)) throw new Error('paquete sin formato');
    if (arr(d.items).length > MAX_ITEMS) trace('collect', String(d.site), d.items.length - MAX_ITEMS + ' elementos de más');
    const items = arr(d.items)
      .slice(0, MAX_ITEMS)
      .map(it =>
        isObj(it) && FP.test(it.fp) && (it.ctx == null || cleanCtx(it.ctx))
          ? { fp: it.fp, ctx: it.ctx == null ? null : cleanCtx(it.ctx), o: cleanOutcome(it.outcome) }
          : null
      );
    // Cuánto escribiría este envío. Lo que pasa del límite se descarta: el script repite lo importante en la visita siguiente.
    // Presencia de los elementos de eventos activos: cada uno cuenta una vez por envío, aunque venga repetido.
    const present = key => [
      ...new Set(
        arr(d.pres)
          .filter(isObj)
          .slice(0, 10)
          .flatMap(p => arr(p[key]).slice(0, 200))
          .filter(x => FP.test(x))
      )
    ];
    const seen = present('seen'),
      miss = present('miss');
    const keys = [d.fires, d.unresolved, d.covered, d.vals].map(x => Object.keys(isObj(x) ? x : {}));
    const weight = [d.items, d.steps, seen, miss, ...keys].reduce((n, x) => n + Math.min(arr(x).length, MAX_ITEMS), 1);
    if (!(await allowed(env, req, 'collect', weight))) throw new Error('demasiadas señales por minuto desde la misma conexión');
    if (await full(env)) throw new Error('límite diario de señales alcanzado (DAILY_ROWS)');
    const good = items.filter(Boolean),
      fires = isObj(d.fires) ? d.fires : {},
      unresolved = isObj(d.unresolved) ? d.unresolved : {},
      covered = isObj(d.covered) ? d.covered : {},
      vals = isObj(d.vals) ? d.vals : {};
    const s = await getSite(
        env,
        d.site || 'demo',
        good.some(it => it.ctx)
      ),
      db = env.DB;
    if (!s) throw new Error('sitio desconocido');
    if (good.length < items.length) trace('collect', s.id, items.length - good.length + ' elementos mal formados');
    const org = req.headers.get('origin');
    if (s.config.origins?.length && org && !s.config.origins.includes(org)) return new Response(null, { status: 204, headers: H });
    const now = Date.now(),
      day = new Date().toISOString().slice(0, 10),
      st = [];
    // Dominios desde los que llegan señales (varios dominios / idiomas). Los marcados como de prueba no clasifican ni cuentan.
    if (org && ORIGIN.test(org)) {
      // Se cuenta cuántas señales llegan de cada dominio: el principal es el que más envía (una cabecera Origin falsa no basta).
      const om = readJson(
          (
            await db
              .prepare('select v from ai_state where k=?')
              .bind('origins:' + s.id)
              .first()
          )?.v,
          {}
        ),
        prev = typeof om[org] === 'object' ? om[org] : { n: 0 };
      om[org] = { t: now, n: (prev.n || 0) + 1 };
      st.push(
        db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind(
          'origins:' + s.id,
          JSON.stringify(
            Object.fromEntries(
              Object.entries(om)
                .sort((a, b) => (b[1].n || 0) - (a[1].n || 0))
                .slice(0, 10)
            )
          )
        )
      );
      if (isTest(s.config, org)) {
        await reserve(env, st.length, () => save(db, st, s.id));
        return new Response(null, { status: 204, headers: H });
      }
    }
    // Eventos que el sitio ya envía por su cuenta (solo nombres), para avisar de duplicados.
    if (Array.isArray(d.dl) && d.dl.length) {
      // Cada evento del sitio: nombre + estructura (nombres de parámetros, nunca valores). Compatible con la lista antigua de nombres.
      const norm = x =>
        typeof x === 'string'
          ? { n: x, k: null }
          : x && typeof x.n === 'string'
            ? {
                n: x.n.slice(0, 60),
                k: Array.isArray(x.k)
                  ? x.k
                      .filter(y => typeof y === 'string' && /^[\w.]{1,40}$/.test(y))
                      .slice(0, 30)
                      .sort()
                  : null
              }
            : null;
      const cur = readJson(
        (
          await db
            .prepare('select v from ai_state where k=?')
            .bind('dl:' + s.id)
            .first()
        )?.v,
        []
      )
        .map(norm)
        .filter(Boolean);
      const sig = x => x.n + '|' + (x.k ? x.k.join(',') : '?'),
        seen = new Set(cur.map(sig)),
        all = cur.slice();
      for (const x of d.dl.map(norm).filter(x => x && !/^gtm\./.test(x.n)))
        if (!seen.has(sig(x))) {
          seen.add(sig(x));
          all.push(x);
        }
      if (all.length !== cur.length)
        st.push(db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind('dl:' + s.id, JSON.stringify(all.slice(-100))));
    }
    for (const { fp, ctx, o } of good) {
      if (ctx && flag(s.config.pages, ctx.path, 'ignore')) continue; // página ignorada
      if (ctx)
        st.push(
          db
            .prepare(
              `insert into elements(site,fp,kind,ctx,outcome,outcomes,count,paths,status,first_seen,last_seen)
                values(?,?,?,?,?,case when ? is null then null else json_array(json(?)) end,1,?,'pending',?,?)
                on conflict(site,fp) do update set count=count+1,last_seen=?,
                outcome=coalesce(?,outcome),
                outcomes=case when ? is null then outcomes when outcomes is null then json_array(json(?)) when instr(outcomes,?)>0 or json_array_length(outcomes)>=4 then outcomes else json_insert(outcomes,'$[#]',json(?)) end,
                ctx=excluded.ctx,
                paths=case when instr(paths,?)>0 then paths else json_insert(paths,'$[#]',?) end`
            )
            .bind(
              s.id,
              fp,
              ctx.tag,
              JSON.stringify(ctx),
              o,
              o,
              o,
              JSON.stringify([ctx.path]),
              now,
              now,
              now,
              o,
              o,
              o,
              o,
              o,
              JSON.stringify(ctx.path),
              ctx.path
            )
        );
      else if (o)
        st.push(
          db
            .prepare(
              `update elements set outcome=?,
                outcomes=case when ? is null then outcomes when outcomes is null then json_array(json(?)) when instr(outcomes,?)>0 or json_array_length(outcomes)>=4 then outcomes else json_insert(outcomes,'$[#]',json(?)) end
                where site=? and fp=?`
            )
            .bind(o, o, o, o, o, s.id, fp)
        ); // varios resultados distintos (éxito y fallo)
    }
    for (const fp of new Set([...Object.keys(fires), ...Object.keys(unresolved), ...Object.keys(covered)].slice(0, MAX_ITEMS))) {
      const f = count(fires[fp]),
        u = count(unresolved[fp]),
        c = count(covered[fp]);
      if (!FP.test(fp) || !(f + u + c)) continue;
      st.push(
        db
          .prepare(
            `insert into stats(site,fp,day,fires,unresolved,covered)
              values(?,?,?,?,?,?) on conflict(site,fp,day) do update
              set fires=fires+?,unresolved=unresolved+?,covered=coalesce(covered,0)+?`
          )
          .bind(s.id, fp, day, f, u, c, f, u, c)
      );
    }
    const sid = typeof d.sid === 'string' ? d.sid.slice(0, 40) : 'x';
    for (const x of arr(d.steps).slice(0, 100))
      if (isObj(x) && FP.test(x.fp) && Number.isInteger(x.n))
        st.push(db.prepare('insert into steps(site,sid,fp,i,t) values(?,?,?,?,?)').bind(s.id, sid, x.fp, x.n, now));
    if (org && ORIGIN.test(org))
      st.push(db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind('seen:' + s.id, JSON.stringify({ t: now, origin: org })));
    // Valores distintos vistos por parámetro (para documentar valores posibles; máx. 20 por parámetro, se renuevan).
    const vfps = Object.keys(vals)
      .filter(fp => FP.test(fp))
      .slice(0, 30);
    if (vfps.length) {
      const cur = Object.fromEntries(
        (
          await db
            .prepare(`select fp, vals from elements where site=? and fp in (${vfps.map(() => '?').join(',')})`)
            .bind(s.id, ...vfps)
            .all()
        ).results.map(r => [r.fp, readJson(r.vals, {})])
      );
      for (const fp of vfps) {
        const v = cur[fp] || {};
        for (const [k, arr] of Object.entries(vals[fp] || {})) {
          if (!/^[\w.]{1,40}$/.test(k) || !Array.isArray(arr)) continue;
          v[k] = [...new Set([...arr.map(x => String(x).slice(0, 60)), ...(v[k] || [])])].slice(0, 20);
        }
        st.push(db.prepare('update elements set vals=? where site=? and fp=?').bind(JSON.stringify(v), s.id, fp));
      }
    }
    // Presencia en la página de los elementos de eventos activos (salud, punto 3).
    for (const fp of seen)
      st.push(db.prepare('update elements set last_present=?, misses=0, present_ever=1 where site=? and fp=?').bind(now, s.id, fp));
    for (const fp of miss) st.push(db.prepare('update elements set misses=coalesce(misses,0)+1 where site=? and fp=?').bind(s.id, fp));
    if (isObj(d.inv)) st.push(db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind('inv:' + s.id, JSON.stringify(d.inv)));
    await reserve(env, st.length, () => save(db, st, s.id));
  } catch (e) {
    trace('collect', null, e);
  } // siempre 204
  return new Response(null, { status: 204, headers: H });
}

// Aviso del script: una receta activa ya no lee un dato obligatorio. Se guarda uno por elemento, con las sesiones que lo vieron y su
// contexto actual. Es pública: nunca cambia la receta, solo hace que la IA proponga otra (src/repair.js).
export async function report(req, env) {
  try {
    if (!(await allowed(env, req, 'report', 20)) || (await full(env))) throw new Error('demasiados avisos');
    const text = await readBody(req, MAX_BODY);
    const d = JSON.parse(text),
      missing = isObj(d)
        ? arr(d.missing)
            .filter(x => typeof x === 'string' && /^\w{1,40}$/.test(x))
            .slice(0, 10)
        : [];
    if (!isObj(d) || !FP.test(d.fp) || !missing.length) throw new Error('aviso sin formato');
    const s = await getSite(env, d.site, false),
      org = req.headers.get('origin');
    if (!s) throw new Error('sitio desconocido');
    if (org && ((s.config.origins?.length && !s.config.origins.includes(org)) || isTest(s.config, org)))
      return new Response(null, { status: 204, headers: H });
    const ctx = cleanCtx(d.ctx),
      sid = String(d.sid || 'x').slice(0, 40),
      v = JSON.stringify({ n: 1, sid, t: Date.now(), missing, ctx });
    await env.DB.prepare(
      `insert into ai_state(k,v) select ?,? from elements where site=? and fp=? and status in ('approved','healed') and recipe_id is not null
      on conflict(k) do update set v=json_set(excluded.v,'$.n',json_extract(ai_state.v,'$.n')+(json_extract(ai_state.v,'$.sid')<>json_extract(excluded.v,'$.sid')),'$.asked',json_extract(ai_state.v,'$.asked'),'$.tried',json_extract(ai_state.v,'$.tried'),'$.ctx',json(coalesce(json_extract(excluded.v,'$.ctx'),json_extract(ai_state.v,'$.ctx'),'null')))`
    )
      .bind('report:' + s.id + ':' + d.fp, v, s.id, d.fp)
      .run();
  } catch (e) {
    trace('report', null, e);
  } // siempre 204
  return new Response(null, { status: 204, headers: H });
}
