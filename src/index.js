import { classify } from './ai.js';
import * as chatgpt from './chatgpt.js';
import { match, flag, anyPath } from './pages.js';
import { ensureSchema } from './schema.js';
import { catalogFor, validateCustom, STD_EVENTS, STD_PARAMS, ITEM_FIELDS } from './catalog.js';

const DEF = {
  // Plantilla de salida del sitio (BLUEPRINT 10.3). Cambia las claves por las de tu estándar.
  template: {
    standard:  { event: 'atm_event',     event_name: '{{event}}', event_data: '{{params}}' },
    custom:    { event: 'atm_event',     event_name: '{{event}}', event_data: '{{params}}' },
    ecommerce: { event: 'atm_ecommerce', event_name: '{{event}}', ecommerce: '{{ecommerce}}' }
  },
  clear_after: ['event_data', 'ecommerce'],
  prefix: '', suffix: '', case: 'snake', names: {}, source: 'argoz',
  pages: [],     // reglas por página: [{pattern, priority, watch, ignore}]
  origins: [],   // orígenes permitidos para /collect; vacío = cualquiera
  auto_approve: false, auto_threshold: 0.9, saturation_samples: 30, max_event_names: 150
};
const FP = /^[a-z0-9]{1,16}$/;   // huellas generadas por argoz.js (hash en base 36)
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...H, ...h } });

async function getSite(env, id) {
  const r = await env.DB.prepare('select * from sites where id=?').bind(id).first();
  if (!r) { await env.DB.prepare('insert into sites(id,name,config) values(?,?,?)').bind(id, id, JSON.stringify(DEF)).run(); return { id, config: DEF }; }
  return { id, config: { ...DEF, ...JSON.parse(r.config) } };
}
const saveCfg = (env, id, cfg) => env.DB.prepare('update sites set config=? where id=?').bind(JSON.stringify(cfg), id).run();

function outName(cfg, e) {
  if (cfg.names && cfg.names[e]) return cfg.names[e];
  let n = e;
  if (cfg.case === 'camel') n = n.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
  else if (cfg.case === 'kebab') n = n.replace(/_/g, '-');
  return (cfg.prefix || '') + n + (cfg.suffix || '');
}

// preview=1 (modo debug del script): incluye también las propuestas no sensibles, marcadas para simular sin hacer push.
async function recipesPayload(env, site, preview = false) {
  const key = 'r:' + site.id, hit = !preview && await env.CACHE.get(key);
  if (hit) return hit;
  const cfg = site.config;
  const rows = (await env.DB.prepare(`select e.fp,e.count,e.status,e.kind ekind,json_extract(e.ctx,'$.path') path,r.event,r.kind,r.params,r.confirm from elements e join recipes r on r.id=e.recipe_id where e.site=? and (e.status in ('approved','healed')${preview ? " or (e.status='proposed' and r.sensitive=0)" : ''})`).bind(site.id).all()).results;
  const recipes = {}, saturated = [];
  for (const r of rows) {
    recipes[r.fp] = { event: r.event, out: outName(cfg, r.event), kind: r.kind, params: JSON.parse(r.params), ...(r.confirm ? { confirm: JSON.parse(r.confirm) } : {}), ...(r.status === 'proposed' ? { preview: 1 } : {}), path: r.path, ...(['route', 'list', 'scroll', 'video', 'change'].includes(r.ekind) ? {} : { act: 1 }) };
    if (r.status !== 'proposed' && r.count >= cfg.saturation_samples) saturated.push(r.fp);
  }
  // Tipo de página de cada ruta conocida (parámetro section): huella de ruta → home, listado, producto…
  const sections = Object.fromEntries((await env.DB.prepare("select fp, section from elements where site=? and kind='route' and section is not null").bind(site.id).all()).results.map(r => [r.fp, r.section]));
  const body = JSON.stringify({ recipes, saturated, config: { template: cfg.template, clear_after: cfg.clear_after, source: cfg.source, templates: cfg.templates || [], consent: cfg.consent_strict ? 'strict' : undefined, dedupe_site: cfg.dedupe_site === false ? false : undefined, ignore: (cfg.pages || []).filter(r => r.ignore).map(r => r.pattern), sections } });
  if (!preview) await env.CACHE.put(key, body, { expirationTtl: 3600 });   // 1 h: se borra al cambiar algo; ahorra escrituras de KV (plan gratis: 1.000/día)
  return body;
}

async function collect(req, env) {
  try {
    const d = JSON.parse(await req.text()), s = await getSite(env, d.site || 'demo'), db = env.DB,
      org = req.headers.get('origin'); if (s.config.origins?.length && org && !s.config.origins.includes(org)) return new Response(null, { status: 204, headers: H });
    const  now = Date.now(), day = new Date().toISOString().slice(0, 10), st = [];
    // Dominios desde los que llegan señales (varios dominios / idiomas). Los marcados como de prueba no clasifican ni cuentan.
    if (org && /^https?:\/\/[\w.-]+(:\d+)?$/.test(org)) {
      // Se cuenta cuántas señales llegan de cada dominio: el principal es el que más envía (una cabecera Origin falsa no basta).
      const om = JSON.parse((await db.prepare('select v from ai_state where k=?').bind('origins:' + s.id).first())?.v || '{}'), prev = typeof om[org] === 'object' ? om[org] : { n: 0 };
      om[org] = { t: now, n: (prev.n || 0) + 1 };
      st.push(db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind('origins:' + s.id, JSON.stringify(Object.fromEntries(Object.entries(om).sort((a, b) => ((b[1].n || 0) - (a[1].n || 0))).slice(0, 10)))));
      const glob = x => new RegExp('^' + x.split('*').map(y => y.replace(/[.+?^${}()|[\]\\]/g, c => '\\' + c)).join('.*') + '$', 'i');
      if ((s.config.test_origins || []).some(x => { try { return glob(x).test(org); } catch (e) { return false; } })) { await db.batch(st); return new Response(null, { status: 204, headers: H }); }
    }
    // Eventos que el sitio ya envía por su cuenta (solo nombres), para avisar de duplicados.
    if (Array.isArray(d.dl) && d.dl.length) {
      // Cada evento del sitio: nombre + estructura (nombres de parámetros, nunca valores). Compatible con la lista antigua de nombres.
      const norm = x => typeof x === 'string' ? { n: x, k: null } : x && typeof x.n === 'string' ? { n: x.n.slice(0, 60), k: Array.isArray(x.k) ? x.k.filter(y => typeof y === 'string' && /^[\w.]{1,40}$/.test(y)).slice(0, 30).sort() : null } : null;
      const cur = JSON.parse((await db.prepare('select v from ai_state where k=?').bind('dl:' + s.id).first())?.v || '[]').map(norm).filter(Boolean);
      const sig = x => x.n + '|' + (x.k ? x.k.join(',') : '?'), seen = new Set(cur.map(sig)), all = cur.slice();
      for (const x of d.dl.map(norm).filter(x => x && !/^gtm\./.test(x.n))) if (!seen.has(sig(x))) { seen.add(sig(x)); all.push(x); }
      if (all.length !== cur.length) st.push(db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind('dl:' + s.id, JSON.stringify(all.slice(-100))));
    }
    for (const it of d.items || []) {
      if (!FP.test(it.fp)) continue;                                        // huella con formato inválido: se descarta
      if (it.ctx && flag(s.config.pages, it.ctx.path, 'ignore')) continue;   // página ignorada
      const o = it.outcome && Object.keys(it.outcome).length ? JSON.stringify(it.outcome) : null;
      if (it.ctx) st.push(db.prepare("insert into elements(site,fp,kind,ctx,outcome,outcomes,count,paths,status,first_seen,last_seen) values(?,?,?,?,?,case when ? is null then null else json_array(json(?)) end,1,?,'pending',?,?) on conflict(site,fp) do update set count=count+1,last_seen=?,outcome=coalesce(?,outcome),outcomes=case when ? is null then outcomes when outcomes is null then json_array(json(?)) when instr(outcomes,?)>0 or json_array_length(outcomes)>=4 then outcomes else json_insert(outcomes,'$[#]',json(?)) end,ctx=excluded.ctx,paths=case when instr(paths,?)>0 then paths else json_insert(paths,'$[#]',?) end")
        .bind(s.id, it.fp, it.ctx.tag, JSON.stringify(it.ctx), o, o, o, JSON.stringify([it.ctx.path]), now, now, now, o, o, o, o, o, JSON.stringify(it.ctx.path), it.ctx.path));
      else if (o) st.push(db.prepare("update elements set outcome=?,outcomes=case when ? is null then outcomes when outcomes is null then json_array(json(?)) when instr(outcomes,?)>0 or json_array_length(outcomes)>=4 then outcomes else json_insert(outcomes,'$[#]',json(?)) end where site=? and fp=?").bind(o, o, o, o, o, s.id, it.fp));   // varios resultados distintos (éxito y fallo)
    }
    for (const fp of new Set([...Object.keys(d.fires || {}), ...Object.keys(d.unresolved || {})])) if (FP.test(fp))
      st.push(db.prepare('insert into stats(site,fp,day,fires,unresolved) values(?,?,?,?,?) on conflict(site,fp,day) do update set fires=fires+?,unresolved=unresolved+?')
        .bind(s.id, fp, day, (d.fires || {})[fp] || 0, (d.unresolved || {})[fp] || 0, (d.fires || {})[fp] || 0, (d.unresolved || {})[fp] || 0));
    for (const x of (d.steps || []).slice(0, 100)) if (FP.test(x.fp)) st.push(db.prepare('insert into steps(site,sid,fp,i,t) values(?,?,?,?,?)').bind(s.id, d.sid || 'x', x.fp, x.n, now));
    if (org && /^https?:\/\/[\w.-]+(:\d+)?$/.test(org)) st.push(db.prepare('insert or replace into ai_state(k,v) values(?,?)').bind('seen:' + s.id, JSON.stringify({ t: now, origin: org })));
    // Valores distintos vistos por parámetro (para documentar valores posibles; máx. 20 por parámetro, se renuevan).
    const vfps = Object.keys(d.vals || {}).filter(fp => FP.test(fp)).slice(0, 30);
    if (vfps.length) {
      const cur = Object.fromEntries((await db.prepare(`select fp, vals from elements where site=? and fp in (${vfps.map(() => '?').join(',')})`).bind(s.id, ...vfps).all()).results.map(r => [r.fp, JSON.parse(r.vals || '{}')]));
      for (const fp of vfps) {
        const v = cur[fp] || {}; for (const [k, arr] of Object.entries(d.vals[fp] || {})) { if (!/^[\w.]{1,40}$/.test(k) || !Array.isArray(arr)) continue; v[k] = [...new Set([...arr.map(x => String(x).slice(0, 60)), ...(v[k] || [])])].slice(0, 20); }
        st.push(db.prepare('update elements set vals=? where site=? and fp=?').bind(JSON.stringify(v), s.id, fp));
      }
    }
    // Presencia en la página de los elementos de eventos activos (salud, punto 3).
    for (const pr of (d.pres || []).slice(0, 10)) {
      for (const fp of (pr.seen || []).filter(x => FP.test(x)).slice(0, 200)) st.push(db.prepare('update elements set last_present=?, misses=0, present_ever=1 where site=? and fp=?').bind(now, s.id, fp));
      for (const fp of (pr.miss || []).filter(x => FP.test(x)).slice(0, 200)) st.push(db.prepare('update elements set misses=coalesce(misses,0)+1 where site=? and fp=?').bind(s.id, fp));
    }
    if (d.inv) st.push(db.prepare("insert or replace into ai_state(k,v) values(?,?)").bind('inv:' + s.id, JSON.stringify(d.inv)));
    for (let i = 0; i < st.length; i += 50) await db.batch(st.slice(i, i + 50));
  } catch (e) { /* siempre 204 */ }
  return new Response(null, { status: 204, headers: H });
}

// Permiso de captura: firma HMAC de sitio + huella + vencimiento (1 h). Lo pide el dashboard y viaja en el enlace "Ver en el sitio".
async function capKey(env) { return crypto.subtle.importKey('raw', new TextEncoder().encode('cap|' + (env.ADMIN_TOKEN || 'local')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); }
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function capToken(env, site, fp, exp = Date.now() + 3600e3) { return exp.toString(36) + '.' + b64u(await crypto.subtle.sign('HMAC', await capKey(env), new TextEncoder().encode(site + '|' + fp + '|' + exp))).slice(0, 32); }
async function capOk(env, site, fp, t) { const [e] = String(t || '').split('.'), exp = parseInt(e, 36); return exp > Date.now() && (await capToken(env, site, fp, exp)) === t; }
// Recibe la captura tomada desde el navegador de quien revisa (solo con permiso válido). Imagen JPEG, máx. ~600 KB.
async function captureIn(req, env) {
  try {
    const d = JSON.parse(await req.text());
    if (!FP.test(d.fp || '') || !/^[\w-]{1,64}$/.test(d.site || '') || !(await capOk(env, d.site, d.fp, d.t))) return new Response('forbidden', { status: 403, headers: H });
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(d.img || ''); if (!m || m[1].length > 820000) return new Response('bad image', { status: 400, headers: H });
    const bin = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
    await env.CACHE.put('cap:' + d.site + ':' + d.fp, bin, { metadata: { t: Date.now() } });
    return new Response(null, { status: 204, headers: H });
  } catch (e) { return new Response('error', { status: 400, headers: H }); }
}

async function api(req, env, url) {
  if (url.pathname !== '/api/ping') {
    // Cerrada por defecto: sin ADMIN_TOKEN solo se permite en local (wrangler dev).
    if (!env.ADMIN_TOKEN) { if (!['localhost', '127.0.0.1'].includes(url.hostname)) return J({ error: 'ADMIN_TOKEN no configurado' }, 503); }
    else if (req.headers.get('x-admin-token') !== env.ADMIN_TOKEN) return J({ error: 'unauthorized' }, 401);
  }
  const p = url.pathname, q = url.searchParams, siteId = q.get('site') || 'demo', site = await getSite(env, siteId), db = env.DB;
  const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
  const bust = () => env.CACHE.delete('r:' + siteId);
  if (p === '/api/ping') return J({ ok: 1 });
  // Catálogo de eventos y parámetros: estándar GA4 (fijo) + propio del sitio (editable). La IA solo usa lo que está aquí.
  if (p === '/api/catalog') {
    if (req.method === 'PUT') {
      const errs = validateCustom(body);
      if (errs.length) return J({ error: errs.join(' · ') }, 400);
      const cfg = site.config; cfg.catalog = { events: body.events || {}, params: body.params || {}, disabled: body.disabled || [] };
      await saveCfg(env, siteId, cfg); await bust(); return J({ ok: 1 });
    }
    return J({ standard: { events: STD_EVENTS, params: STD_PARAMS, item_fields: ITEM_FIELDS }, custom: site.config.catalog || { events: {}, params: {}, disabled: [] }, effective: catalogFor(site.config) });
  }
  if (p === '/api/sites') return J((await db.prepare('select s.id, count(e.fp) elements from sites s left join elements e on e.site=s.id group by s.id order by elements desc, s.id').all()).results);
  if (p === '/api/elements') return J((await db.prepare('select e.fp,e.kind,e.ctx,e.outcome,e.count,e.status,e.alias_of,e.section,e.vals,e.last_present,e.misses,e.present_ever,r.id rid,r.event,r.kind rkind,r.params,r.confidence,r.reason,r.sensitive,r.confirm,r.review,r.approved_how from elements e left join recipes r on r.id=e.recipe_id where e.site=? and e.status!=? order by e.count desc').bind(siteId, 'merged').all()).results
    .map(r => ({ ...r, ctx: JSON.parse(r.ctx), outcome: r.outcome && JSON.parse(r.outcome), params: r.params && JSON.parse(r.params), confirm: r.confirm && JSON.parse(r.confirm), review: r.review && JSON.parse(r.review), vals: r.vals && JSON.parse(r.vals), out: r.event && outName(site.config, r.event) })));
  const logc = (fp, action, detail) => db.prepare("insert into changes(site,t,fp,event,action,detail) values(?,?,?,(select r.event from elements e join recipes r on r.id=e.recipe_id where e.site=? and e.fp=?),?,?)").bind(siteId, Date.now(), fp, siteId, fp, action, detail || null).run().catch(() => {});
  if (p === '/api/changes') return J((await db.prepare('select t,fp,event,action,detail from changes where site=? order by t desc limit 50').bind(siteId).all()).results);
  if (p === '/api/status') {
    if (!['approved', 'rejected', 'ignored', 'pending'].includes(body.status) || !FP.test(body.fp)) return J({ error: 'estado o huella inválidos' }, 400);
    await db.prepare('update elements set status=? where site=? and fp=?').bind(body.status, siteId, body.fp).run();
    // Aprobar una por una = curaduría humana: esa receta pasa a enseñar a otros sitios. Aprobar también resuelve la duda de la doble pasada.
    if (body.status === 'approved') await db.prepare("update recipes set approved_how='manual', review=null where id=(select recipe_id from elements where site=? and fp=?)").bind(siteId, body.fp).run();
    await logc(body.fp, { approved: 'aprobado', rejected: 'descartado', ignored: 'descartado', pending: 'restaurado' }[body.status]);
    await bust(); return J({ ok: 1 });
  }
  if (p === '/api/approve_all') {
    // Aprobación masiva: no incluye recetas sensibles ni las que la IA no resolvió igual en dos pasadas (review). No enseña a otros sitios.
    const ids = "select id from recipes where site=? and sensitive=0 and review is null";
    await db.batch([
      db.prepare(`update recipes set approved_how=coalesce(approved_how,'bulk') where id in (select recipe_id from elements where site=? and status='proposed') and id in (${ids})`).bind(siteId, siteId),
      db.prepare(`update elements set status='approved' where site=? and status='proposed' and recipe_id in (${ids})`).bind(siteId, siteId)]);
    await logc('-', 'aprobado en bloque');
    await bust(); return J({ ok: 1 });
  }
  if (p === '/api/review') {   // elegir la alternativa de la doble pasada (o quedarse con la actual)
    const el = await db.prepare('select recipe_id from elements where site=? and fp=?').bind(siteId, body.fp).first();
    if (!el?.recipe_id || !FP.test(body.fp || '')) return J({ error: 'huella inválida' }, 400);
    const r = await db.prepare('select review from recipes where id=?').bind(el.recipe_id).first();
    if (body.use === 'alternative' && r?.review) { const a = JSON.parse(r.review); await db.prepare('update recipes set event=?, params=?, review=null where id=?').bind(a.event, JSON.stringify(a.params || {}), el.recipe_id).run(); }
    else await db.prepare('update recipes set review=null where id=?').bind(el.recipe_id).run();
    await logc(body.fp, 'duda resuelta', body.use === 'alternative' ? 'alternativa' : 'actual');
    await bust(); return J({ ok: 1 });
  }
  if (p === '/api/rename') { // nombre de salida; el nombre interno no cambia
    const cfg = site.config, out = String(body.out || '').trim();
    if (out.length > 40 || (out && !/^[A-Za-z][\w]*$/.test(out))) return J({ error: 'GA4: el nombre debe tener hasta 40 caracteres, empezar con una letra y usar solo letras, números y _' }, 400);
    if (!out) delete cfg.names[body.event];
    else {
      const taken = (await db.prepare('select distinct event from recipes where site=?').bind(siteId).all()).results.some(r => r.event !== body.event && outName(cfg, r.event) === out);
      if (taken) return J({ error: 'colisión: ya existe un evento con ese nombre de salida' }, 409);
      cfg.names[body.event] = out;
    }
    await saveCfg(env, siteId, cfg); await bust(); return J({ ok: 1 });
  }
  if (p === '/api/config') {
    if (req.method === 'PUT') { await saveCfg(env, siteId, { ...DEF, ...body }); await bust(); return J({ ok: 1 }); }
    return J(site.config);
  }
  if (p === '/api/classify') return J({ classified: await classify(env, site) });
  if (p === '/api/flows') return J((await db.prepare(`select coalesce(r1.event,json_extract(e1.ctx,'$.text'),json_extract(e1.ctx,'$.path')) a, coalesce(r2.event,json_extract(e2.ctx,'$.text'),json_extract(e2.ctx,'$.path')) b, count(*) n
    from steps s1 join steps s2 on s1.site=s2.site and s1.sid=s2.sid and s2.i=s1.i+1
    left join elements e1 on e1.site=s1.site and e1.fp=s1.fp left join recipes r1 on r1.id=e1.recipe_id
    left join elements e2 on e2.site=s2.site and e2.fp=s2.fp left join recipes r2 on r2.id=e2.recipe_id
    where s1.site=? group by 1,2 order by n desc limit 30`).bind(siteId).all()).results);
  if (p === '/api/pages') {
    if (req.method === 'PUT') {
      const cfg = site.config; cfg.pages = (body.rules || []).filter(r => r.pattern).map(r => ({ pattern: String(r.pattern).slice(0, 200), priority: !!r.priority, watch: !!r.watch, ignore: !!r.ignore }));
      await saveCfg(env, siteId, cfg); await bust(); return J({ ok: 1 });
    }
    const cnt = {}; (await db.prepare('select paths from elements where site=?').bind(siteId).all()).results.forEach(r => JSON.parse(r.paths || '[]').forEach(x => cnt[x] = (cnt[x] || 0) + 1));
    const rules = site.config.pages || [];
    return J({ rules, paths: Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([path, elements]) => ({ path, elements, by: rules.filter(r => r.pattern !== path && match(r.pattern, path)).map(r => r.pattern) })) });
  }
  if (p === '/api/alerts') { // vigila solo eventos en páginas marcadas "watch": ayer < 20 % de la media de los 7 días previos
    const rules = site.config.pages || [], day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), out = [];
    const els = (await db.prepare("select e.fp,e.paths,r.event from elements e join recipes r on r.id=e.recipe_id where e.site=? and e.status in ('approved','healed')").bind(siteId).all()).results
      .filter(e => anyPath(rules, JSON.parse(e.paths || '[]'), 'watch'));
    const st = (await db.prepare('select fp,day,fires,unresolved from stats where site=? and day>=? and day<=?').bind(siteId, day(8), day(1)).all()).results;
    for (const e of els) {
      const rows = st.filter(s => s.fp === e.fp), y = rows.find(s => s.day === day(1)), prev = rows.filter(s => s.day < day(1)), avg = prev.reduce((a, s) => a + s.fires, 0) / 7;
      if (avg >= 3 && (y ? y.fires : 0) < avg * 0.2) out.push({ kind: 'caida', event: e.event, out: outName(site.config, e.event), yesterday: y ? y.fires : 0, avg: +avg.toFixed(1) });
      if (y && y.fires + y.unresolved >= 3 && y.unresolved / (y.fires + y.unresolved) > 0.5) out.push({ kind: 'sin_resolver', event: e.event, out: outName(site.config, e.event), unresolved: y.unresolved, fires: y.fires });
    }
    return J(out);
  }
  if (p === '/api/health_events') {   // salud por evento activo: proporciones de los últimos intentos, no volumen
    const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
    const st = Object.fromEntries((await db.prepare('select fp, sum(fires) f, sum(unresolved) u from stats where site=? and day>=? group by fp').bind(siteId, since).all()).results.map(r => [r.fp, r]));
    const els = (await db.prepare("select e.fp, e.kind, e.last_present, e.misses, e.present_ever, e.alias_of, json_extract(e.ctx,'$.path') path, r.event, r.params from elements e left join recipes r on r.id=e.recipe_id where e.site=? and e.status in ('approved','healed')").bind(siteId).all()).results;
    const out = {}, gk = e => e.event + '|' + Object.keys(JSON.parse(e.params || '{}')).sort().join(',');
    // Test A/B o personalización: otra ubicación del mismo evento (mismo nombre y parámetros) en la misma página sigue presente.
    const replaced = e => els.some(x => x !== e && gk(x) === gk(e) && x.path === e.path && x.last_present && (!e.last_present || x.last_present > e.last_present));
    for (const e of els) {
      const s2 = st[e.fp] || { f: 0, u: 0 }, tries = s2.f + s2.u;
      if (e.present_ever && e.misses >= 3 && replaced(e)) out[e.fp] = { state: 'ok', reason: 'Otra variante del mismo evento ocupa su lugar (test A/B o rediseño)' };
      else if (e.present_ever && e.misses >= 3) out[e.fp] = { state: 'caido', reason: 'El elemento ya no aparece en la página' + (e.last_present ? ' desde ' + new Date(e.last_present).toISOString().slice(0, 10) : '') };
      else if (tries >= 5 && s2.u / tries > 0.5) out[e.fp] = { state: 'problemas', reason: `${s2.u} de ${tries} intentos no se enviaron: falta un dato obligatorio` };
      else out[e.fp] = { state: 'ok', reason: e.alias_of ? 'Reparado: se volvió a encontrar el elemento' : tries ? 'Se envía correctamente' : 'Sin intentos recientes' };
    }
    // Rediseño: muchos eventos dejan de aparecer a la vez → un solo aviso.
    const down = Object.values(out).filter(h => h.state === 'caido').length;
    if (down >= 5 && down / Math.max(1, els.length) >= 0.5) out.__site = { redesign: true, down };
    return J(out);
  }
  if (p === '/api/activity') {   // envíos y datos sin resolver por día (últimos 7 días, hoy incluido)
    const days = [6, 5, 4, 3, 2, 1, 0].map(n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10));
    const rows = (await db.prepare('select fp,day,fires,unresolved from stats where site=? and day>=?').bind(siteId, days[0]).all()).results;
    const by = {}; for (const r of rows) { const x = by[r.fp] || (by[r.fp] = { fires: days.map(() => 0), unresolved: 0 }); const k = days.indexOf(r.day); if (k >= 0) x.fires[k] += r.fires; x.unresolved += r.unresolved; }
    return J({ days, by });
  }
  if (p === '/api/captoken') { if (!FP.test(q.get('fp') || '')) return J({ error: 'huella inválida' }, 400); return J({ t: await capToken(env, siteId, q.get('fp')) }); }
  if (p === '/api/captures') { const l = await env.CACHE.list({ prefix: 'cap:' + siteId + ':' }); return J(l.keys.map(k => k.name.split(':').pop())); }
  if (p === '/api/capture') { const v = await env.CACHE.get('cap:' + siteId + ':' + q.get('fp'), 'arrayBuffer'); return v ? new Response(v, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } }) : J({ error: 'sin captura' }, 404); }
  if (p === '/api/health') {
    const c = (await db.prepare('select status,count(*) n from elements where site=? group by status').bind(siteId).all()).results;
    const cg = await chatgpt.status(env).catch(() => ({}));
    const seen = JSON.parse((await db.prepare('select v from ai_state where k=?').bind('seen:' + siteId).first())?.v || 'null');
    const last = (await db.prepare('select max(last_seen) t from elements where site=?').bind(siteId).first())?.t || null;
    let install = { last: Math.max(last || 0, seen?.t || 0) || null, origin: seen?.origin || null };
    const origins = Object.entries(JSON.parse((await db.prepare('select v from ai_state where k=?').bind('origins:' + siteId).first())?.v || '{}')).map(([o, v]) => ({ origin: o, last: typeof v === 'object' ? v.t : v, n: typeof v === 'object' ? v.n : 1 }));
    // Dominio para "Ver en el sitio": el que más señales envía y no es de pruebas.
    const main = origins.filter(o => !(site.config.test_origins || []).includes(o.origin)).sort((a, b) => b.n - a.n)[0];
    if (main) install.origin = main.origin;
    const site_events = JSON.parse((await db.prepare('select v from ai_state where k=?').bind('dl:' + siteId).first())?.v || '[]').map(x => typeof x === 'string' ? { n: x, k: null } : x);
    return J({ install, origins, site_events, elements: c, error: (await db.prepare("select v from ai_state where k='error'").first())?.v || null,
      ai: cg.connected ? 'chatgpt' + (cg.email ? ' (' + cg.email + ')' : '') : env.LLM_KEY ? 'llm' : env.AI_MOCK ? 'mock (solo pruebas)' : 'sin proveedor' });
  }
  // Conexión con ChatGPT (BLUEPRINT 6.6)
  if (p.startsWith('/api/chatgpt/')) {
    try {
      if (p === '/api/chatgpt/status') return J(await chatgpt.status(env));
      if (req.method !== 'POST') return J({ error: 'método no permitido' }, 405);
      if (p === '/api/chatgpt/start') return J({ url: await chatgpt.start(env) });
      if (p === '/api/chatgpt/finish') return J(await chatgpt.finish(env, body.url));
      if (p === '/api/chatgpt/model') { await chatgpt.setModel(env, body.model); return J(await chatgpt.status(env)); }
      if (p === '/api/chatgpt/models') return J(await chatgpt.refreshModels(env));
      if (p === '/api/chatgpt/disconnect') return J(await chatgpt.disconnect(env));
    } catch (e) { return J({ error: e.message }, 400); }
  }
  return J({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
    await ensureSchema(env.DB);
    if (url.pathname === '/collect') return collect(req, env);
    if (url.pathname === '/capture' && req.method === 'POST') return captureIn(req, env);
    if (url.pathname === '/recipes') {
      const site = await getSite(env, url.searchParams.get('site') || 'demo');
      const preview = url.searchParams.get('preview') === '1';
      return new Response(await recipesPayload(env, site, preview), { headers: { 'content-type': 'application/json', 'cache-control': preview ? 'no-store' : 'public, max-age=30', ...H } });
    }
    if (url.pathname.startsWith('/api/')) return api(req, env, url);
    if (url.pathname === '/' || url.pathname === '/index.html')   // demo: solo en local (wrangler dev)
      return ['localhost', '127.0.0.1'].includes(url.hostname) ? env.ASSETS.fetch(req) : Response.redirect(url.origin + '/dashboard', 302);
    return new Response('not found', { status: 404 });
  },
  async scheduled(event, env) {
    await ensureSchema(env.DB);
    if (event.cron === '0 3 * * *') { // purga
      await env.DB.batch([env.DB.prepare('delete from steps where t<?').bind(Date.now() - 30 * 864e5),
        env.DB.prepare('delete from stats where day<?').bind(new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)),   // solo lo necesario para la salud
        env.DB.prepare('delete from changes where t<?').bind(Date.now() - 365 * 864e5),
        env.DB.prepare("delete from elements where status in ('rejected','ignored') and last_seen<?").bind(Date.now() - 90 * 864e5)]);
      return;
    }
    await chatgpt.keepAlive(env);   // renueva la sesión de ChatGPT aunque no haya nada que clasificar
    for (const s of (await env.DB.prepare('select id from sites').all()).results) await classify(env, await getSite(env, s.id));
  }
};
