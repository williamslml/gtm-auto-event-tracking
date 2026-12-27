// API del dashboard: todo lo que hay bajo /api/. Exige la clave de administración (salvo /api/ping).
import { classify, saveKeys, ownRecipe, SENS } from './ai.js';
import * as chatgpt from './chatgpt.js';
import { match, anyPath, readJson } from './pages.js';
import { catalogFor, validateCustom, STD_EVENTS, STD_PARAMS, ITEM_FIELDS } from './catalog.js';
import { FP, ORIGIN, J, isObj, arr, same } from './http.js';
import { getSite, outName } from './sites.js';
import { capToken } from './capture.js';
import { siteHealth } from './health.js';
import * as aikey from './aikey.js';
import { METHODS, permits } from './routes.js';
import { ASSIGNED, auth, hasOwner, identify, isLocal, sameOrigin, sees } from './auth.js';
import { team } from './team.js';
import { full } from './limit.js';
import { validHook, saveHook, removeHook, hookStatus, testHook } from './alerts.js';

// Qué se acepta en cada clave de la configuración. Lo que no está aquí se ignora.
const strs = x => Array.isArray(x) && x.every(y => typeof y === 'string'),
  bool = x => typeof x === 'boolean',
  text = x => typeof x === 'string' && x.length <= 40,
  whole = x => Number.isInteger(x) && x >= 0;
const CONFIG = {
  template: t => isObj(t) && isObj(t.custom) && Object.values(t).every(isObj),
  clear_after: strs,
  prefix: text,
  suffix: text,
  case: x => ['snake', 'camel', 'kebab'].includes(x),
  names: x => isObj(x) && Object.values(x).every(y => typeof y === 'string'),
  source: x => x === null || text(x),
  pages: x => Array.isArray(x) && x.every(r => isObj(r) && typeof r.pattern === 'string'),
  origins: strs,
  test_origins: strs,
  templates: strs,
  auto_approve: bool,
  dedupe_site: bool,
  consent_strict: bool,
  double_check: bool,
  auto_threshold: x => Number.isFinite(x) && x >= 0 && x <= 1,
  saturation_samples: whole,
  max_event_names: whole,
  duplicate_policy: x => ['skip', 'adopt', 'replace'].includes(x),
  allowed_frame_origins: x => strs(x) && x.length <= 20 && x.every(o => ORIGIN.test(o)),
  currency: x => x === null || /^[A-Z]{3}$/.test(x),
  catalog: x => !validateCustom(x).length
};

// Un navegador siempre dice de dónde viene la petición; una herramienta de consola no envía nada.
const fromElsewhere = (req, url) =>
  !['same-origin', 'none', null].includes(req.headers.get('sec-fetch-site')) || ![url.origin, null].includes(req.headers.get('origin'));

export async function api(req, env, url) {
  if (url.pathname === '/api/ping') return J({ ok: 1 });
  if (url.pathname.startsWith('/api/auth/')) return auth(req, env, url);
  if (url.pathname === '/api/team' || url.pathname.startsWith('/api/team/')) return team(req, env, url);
  // Cerrada por defecto: sin ADMIN_TOKEN solo se permite en local (wrangler dev).
  if (!env.ADMIN_TOKEN && !isLocal(url)) return J({ error: 'ADMIN_TOKEN no configurado' }, 503);
  const siteId = url.searchParams.get('site') || 'demo',
    name = url.pathname.slice(5),
    method = req.method === 'HEAD' ? 'GET' : req.method;
  // Quién la pide y si puede: su papel permite esta ruta y tiene asignado este sitio. Un sitio ajeno y uno que no existe responden igual.
  // Sin propietario todavía (me es null) quien tiene la clave lo puede todo.
  let me = null;
  const refuse = async () => {
    me = await identify(req, env, url);
    if (!me) return J({ error: 'unauthorized' }, 401);
    if (!permits(me.role, name, method) || (name !== 'sites' && !(await sees(env, me, siteId)))) return J({ error: 'sin permiso' }, 403);
  };
  const owned = await hasOwner(env);
  if (owned) {
    // Con propietario solo vale una sesión: la clave de la instalación deja de dar acceso.
    const no = await refuse();
    if (no) return no;
    if (!['GET', 'HEAD'].includes(req.method) && !sameOrigin(req, url)) return J({ error: 'origen no permitido' }, 403);
  } else if (env.ADMIN_TOKEN && !(await same(req.headers.get('x-admin-token'), env.ADMIN_TOKEN))) return J({ error: 'unauthorized' }, 401);
  // En local y sin clave no hace falta entrar, pero otra página abierta en el mismo navegador no puede usar la API.
  else if (!env.ADMIN_TOKEN && fromElsewhere(req, url)) return J({ error: 'origen no permitido' }, 403);
  const p = url.pathname,
    q = url.searchParams,
    db = env.DB;
  const boss = !me || me.role === 'owner',
    allow = Object.hasOwn(METHODS, p.slice(5)) && METHODS[p.slice(5)];
  if (allow && !allow.includes(method)) return J({ error: 'método no permitido' }, 405, { allow: allow.join(', ') });
  // Solo el propietario crea un sitio al abrirlo.
  const site = name === 'sites' && !boss ? {} : await getSite(env, siteId, boss);
  if (!site) return J({ error: 'sitio inválido' }, 400);
  const raw = req.method === 'GET' ? null : await req.json().catch(() => null),
    body = isObj(raw) ? raw : {};
  // El cuerpo puede tardar en llegar: se vuelve a comprobar todo antes de cambiar nada.
  if (owned && req.method !== 'GET') {
    const no = await refuse();
    if (no) return no;
  }
  if (req.method === 'PUT' && !isObj(raw)) return J({ error: 'cuerpo inválido' }, 400); // un cuerpo ilegible nunca vacía la configuración
  const bust = () => env.CACHE.delete('r:' + siteId);
  // Historial del plan de medición: qué se aprobó, descartó o cambió.
  const logc = (fp, action, detail) =>
    db
      .prepare(
        `insert into changes(site,t,fp,event,action,detail,user_id)
          values(?,?,?,(select r.event from elements e join recipes r on r.id=e.recipe_id where e.site=? and e.fp=?),?,?,?)`
      )
      .bind(siteId, Date.now(), fp, siteId, fp, action, detail || null, me?.id ?? null)
      .run()
      .catch(() => {});
  // Una función por ruta. Comparten lo ya comprobado arriba: el sitio, el cuerpo y la base.
  const routes = {
    // Catálogo de eventos y parámetros: estándar GA4 (fijo) + propio del sitio (editable). La IA solo usa lo que está aquí.
    catalog: async () => {
      if (req.method === 'PUT') {
        const errs = validateCustom(body);
        if (errs.length) return J({ error: errs.join(' · ') }, 400);
        await saveKeys(db, siteId, { catalog: { events: body.events || {}, params: body.params || {}, disabled: body.disabled || [] } });
        await bust();
        return J({ ok: 1 });
      }
      return J({
        standard: { events: STD_EVENTS, params: STD_PARAMS, item_fields: ITEM_FIELDS },
        custom: site.config.catalog || { events: {}, params: {}, disabled: [] },
        effective: catalogFor(site.config)
      });
    },
    sites: async () =>
      J(
        (
          await db
            .prepare(
              `select s.id, s.name, c.name client, count(e.fp) elements from sites s left join clients c on c.id=s.client_id
                left join elements e on e.site=s.id ${boss ? '' : 'where ' + ASSIGNED} group by s.id order by elements desc, s.id`
            )
            .bind(...(boss ? [] : [me.id]))
            .all()
        ).results
      ),
    elements: async () =>
      J(
        (
          await db
            .prepare(
              `select e.fp,e.kind,e.ctx,e.outcome,e.count,e.status,e.alias_of,e.section,e.vals,e.last_present,e.misses,
                e.present_ever,r.id rid,r.event,r.kind rkind,r.params,r.confidence,r.reason,r.sensitive,r.confirm,
                r.review,r.approved_how from elements e
                left join recipes r on r.id=e.recipe_id
                where e.site=? and e.status!=? order by e.count desc`
            )
            .bind(siteId, 'merged')
            .all()
        ).results.map(r => ({
          ...r,
          ctx: readJson(r.ctx, {}),
          outcome: readJson(r.outcome),
          params: readJson(r.params),
          confirm: readJson(r.confirm),
          review: readJson(r.review),
          vals: readJson(r.vals),
          out: r.event && outName(site.config, r.event)
        }))
      ),
    // Quien no es propietario no ve el nombre de quien ya no tiene acceso a este sitio, por ejemplo tras cambiarlo de cliente.
    changes: async () =>
      J(
        (
          await db
            .prepare(
              `select c.t,c.fp,c.event,c.action,c.detail,u.name "by" from changes c join sites s on s.id=c.site left join users u on u.id=c.user_id
                ${boss ? '' : `and (u.role='owner' or exists(select 1 from access a where a.user_id=u.id and a.scope in ('c:'||s.client_id,'s:'||s.id)))`}
                where c.site=? order by c.t desc limit 50`
            )
            .bind(siteId)
            .all()
        ).results
      ),
    status: async () => {
      if (!['approved', 'rejected', 'ignored', 'pending'].includes(body.status) || !FP.test(body.fp))
        return J({ error: 'estado o huella inválidos' }, 400);
      await db.prepare('update elements set status=? where site=? and fp=?').bind(body.status, siteId, body.fp).run();
      // Aprobar una por una = curaduría humana: esa receta pasa a enseñar a otros sitios. Aprobar también resuelve la duda de la doble pasada.
      if (body.status === 'approved')
        await db
          .prepare("update recipes set approved_how='manual', review=null where id=(select recipe_id from elements where site=? and fp=?)")
          .bind(siteId, body.fp)
          .run();
      await logc(body.fp, { approved: 'aprobado', rejected: 'descartado', ignored: 'descartado', pending: 'restaurado' }[body.status]);
      await bust();
      return J({ ok: 1 });
    },
    approve_all: async () => {
      // Aprobación masiva: no incluye recetas sensibles ni las que la IA no resolvió igual en dos pasadas (review). No enseña a otros sitios.
      const ids = 'select id from recipes where site=? and sensitive=0 and review is null';
      await db.batch([
        db
          .prepare(
            `update recipes set approved_how=coalesce(approved_how,'bulk')
              where id in (select recipe_id from elements where site=? and status='proposed') and id in (${ids})`
          )
          .bind(siteId, siteId),
        db
          .prepare(`update elements set status='approved' where site=? and status='proposed' and recipe_id in (${ids})`)
          .bind(siteId, siteId)
      ]);
      await logc('-', 'aprobado en bloque');
      await bust();
      return J({ ok: 1 });
    },
    review: async () => {
      // elegir la alternativa de la doble pasada (o quedarse con la actual)
      const el =
        FP.test(body.fp || '') &&
        (await db.prepare('select recipe_id, status from elements where site=? and fp=?').bind(siteId, body.fp).first());
      if (!el?.recipe_id) return J({ error: 'huella inválida' }, 400);
      const r = await db.prepare('select review from recipes where id=?').bind(el.recipe_id).first();
      const a = readJson(r?.review);
      if (body.use === 'alternative' && isObj(a)) {
        const ps = JSON.stringify(a.params || {}),
          id = ['approved', 'healed'].includes(el.status) ? await ownRecipe(db, siteId, body.fp, el.recipe_id) : el.recipe_id;
        await db
          .prepare('update recipes set event=?, params=?, sensitive=?, review=null where id=?')
          .bind(a.event, ps, SENS.test(ps) ? 1 : 0, id)
          .run();
      } else await db.prepare('update recipes set review=null where id=?').bind(el.recipe_id).run();
      await logc(body.fp, 'duda resuelta', body.use === 'alternative' ? 'alternativa' : 'actual');
      await bust();
      return J({ ok: 1 });
    },
    rename: async () => {
      // nombre de salida; el nombre interno no cambia
      const cfg = site.config,
        out = String(body.out || '').trim();
      if (typeof body.event !== 'string' || !body.event) return J({ error: 'evento inválido' }, 400);
      if (out.length > 40 || (out && !/^[A-Za-z][\w]*$/.test(out)))
        return J({ error: 'GA4: el nombre debe tener hasta 40 caracteres, empezar con una letra y usar solo letras, números y _' }, 400);
      if (!out) delete cfg.names[body.event];
      else {
        const taken = (await db.prepare('select distinct event from recipes where site=?').bind(siteId).all()).results.some(
          r => r.event !== body.event && outName(cfg, r.event) === out
        );
        if (taken) return J({ error: 'colisión: ya existe un evento con ese nombre de salida' }, 409);
        cfg.names[body.event] = out;
      }
      await saveKeys(db, siteId, { names: cfg.names });
      await bust();
      return J({ ok: 1 });
    },
    config: async () => {
      if (req.method === 'PUT') {
        // solo cambia las claves que llegan
        const keys = Object.keys(body).filter(k => Object.hasOwn(CONFIG, k)),
          wrong = keys.filter(k => !CONFIG[k](body[k]));
        if (wrong.length) return J({ error: 'configuración inválida: ' + wrong.join(', ') }, 400);
        await saveKeys(db, siteId, Object.fromEntries(keys.map(k => [k, body[k]])));
        await bust();
        return J({ ok: 1 });
      }
      return J(site.config);
    },
    classify: async () => J({ classified: await classify(env, site) }),
    flows: async () =>
      J(
        (
          await db
            .prepare(
              `select coalesce(r1.event,json_extract(e1.ctx,'$.text'),json_extract(e1.ctx,'$.path')) a, coalesce(r2.event,json_extract(e2.ctx,'$.text'),json_extract(e2.ctx,'$.path')) b, count(*) n
      from steps s1 join steps s2 on s1.site=s2.site and s1.sid=s2.sid and s2.i=s1.i+1
      left join elements e1 on e1.site=s1.site and e1.fp=s1.fp left join recipes r1 on r1.id=e1.recipe_id
      left join elements e2 on e2.site=s2.site and e2.fp=s2.fp left join recipes r2 on r2.id=e2.recipe_id
      where s1.site=? group by 1,2 order by n desc limit 30`
            )
            .bind(siteId)
            .all()
        ).results
      ),
    pages: async () => {
      if (req.method === 'PUT') {
        if (!Array.isArray(body.rules)) return J({ error: 'reglas inválidas' }, 400);
        const pages = body.rules
          .filter(r => r?.pattern)
          .map(r => ({ pattern: String(r.pattern).slice(0, 200), priority: !!r.priority, watch: !!r.watch, ignore: !!r.ignore }));
        await saveKeys(db, siteId, { pages });
        await bust();
        return J({ ok: 1 });
      }
      const cnt = {};
      (await db.prepare('select paths from elements where site=?').bind(siteId).all()).results.forEach(r =>
        readJson(r.paths, []).forEach(x => (cnt[x] = (cnt[x] || 0) + 1))
      );
      const rules = site.config.pages || [];
      return J({
        rules,
        paths: Object.entries(cnt)
          .sort((a, b) => b[1] - a[1])
          .map(([path, elements]) => ({
            path,
            elements,
            by: rules.filter(r => r.pattern !== path && match(r.pattern, path)).map(r => r.pattern)
          }))
      });
    },
    alerts: async () => {
      // vigila solo eventos en páginas marcadas "watch": ayer < 20 % de la media de los 7 días previos
      const rules = site.config.pages || [],
        day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10),
        out = [];
      const els = (
        await db
          .prepare(
            "select e.fp,e.paths,r.event from elements e join recipes r on r.id=e.recipe_id where e.site=? and e.status in ('approved','healed')"
          )
          .bind(siteId)
          .all()
      ).results.filter(e => anyPath(rules, arr(readJson(e.paths)), 'watch'));
      const st = (
        await db
          .prepare('select fp,day,fires+coalesce(covered,0) fires,unresolved from stats where site=? and day>=? and day<=?')
          .bind(siteId, day(8), day(1))
          .all()
      ).results;
      for (const e of els) {
        const rows = st.filter(s => s.fp === e.fp),
          y = rows.find(s => s.day === day(1)),
          prev = rows.filter(s => s.day < day(1)),
          avg = prev.reduce((a, s) => a + s.fires, 0) / 7;
        if (avg >= 3 && (y ? y.fires : 0) < avg * 0.2)
          out.push({ kind: 'caida', event: e.event, out: outName(site.config, e.event), yesterday: y ? y.fires : 0, avg: +avg.toFixed(1) });
        if (y && y.fires + y.unresolved >= 3 && y.unresolved / (y.fires + y.unresolved) > 0.5)
          out.push({ kind: 'sin_resolver', event: e.event, out: outName(site.config, e.event), unresolved: y.unresolved, fires: y.fires });
      }
      return J(out);
    },
    health_events: async () => {
      const { byFp, redesign } = await siteHealth(db, siteId);
      return J(redesign ? { ...byFp, __site: { redesign: true, down: redesign } } : byFp);
    },
    // IA con clave propia. PUT acepta una cosa cada vez: { provider, key, url } guarda la clave, { model } elige el modelo,
    // { first } dice cuál va primero y { provider: null } quita la clave. POST prueba la clave guardada con un botón de ejemplo.
    ai: async () => {
      if (method === 'POST')
        try {
          return J(await aikey.testKey(env, catalogFor(site.config)));
        } catch (e) {
          return J({ error: e.message }, 502);
        }
      if (method !== 'PUT') return J(await aikey.aiStatus(env));
      try {
        let models;
        if (body.provider === null) await aikey.removeKey(env);
        else if (body.provider !== undefined) models = await aikey.saveKey(env, body);
        else if (body.model !== undefined) await aikey.setModel(env, body.model);
        else await aikey.setFirst(env, body.first);
        return J({ ...(await aikey.aiStatus(env)), ...(models ? { models } : {}) });
      } catch (e) {
        return J({ error: e.message }, 400);
      }
    },
    ai_models: async () => {
      try {
        return J(await aikey.models(env));
      } catch (e) {
        return J({ error: e.message }, 502);
      }
    },
    // Webhook de avisos: GET dice a qué servicio avisa, PUT guarda la dirección (vacía la quita) y POST envía un mensaje de prueba.
    webhook: async () => {
      if (method === 'PUT') {
        if (body.url !== '' && !validHook(body.url)) return J({ error: 'Usa una dirección https de Slack, Discord u otro servicio' }, 400);
        await (body.url ? saveHook(env, siteId, body.url, url.origin, me?.id) : removeHook(env, siteId));
      }
      if (method === 'POST')
        try {
          if (!(await testHook(env, siteId))) return J({ error: 'Guarda antes la dirección' }, 400);
        } catch (e) {
          return J({ error: 'No se pudo enviar: ' + e.message }, 502);
        }
      return J(await hookStatus(env, siteId));
    },
    activity: async () => {
      // envíos y datos sin resolver por día (últimos 7 días, hoy incluido)
      const days = [6, 5, 4, 3, 2, 1, 0].map(n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10));
      const rows = (await db.prepare('select fp,day,fires,unresolved from stats where site=? and day>=?').bind(siteId, days[0]).all())
        .results;
      const by = {};
      for (const r of rows) {
        const x = by[r.fp] || (by[r.fp] = { fires: days.map(() => 0), unresolved: 0 });
        const k = days.indexOf(r.day);
        if (k >= 0) x.fires[k] += r.fires;
        x.unresolved += r.unresolved;
      }
      return J({ days, by });
    },
    captoken: async () => {
      if (!FP.test(q.get('fp') || '')) return J({ error: 'huella inválida' }, 400);
      return J({ t: await capToken(env, siteId, q.get('fp'), me?.id) });
    },
    captures: async () => {
      const l = await env.CACHE.list({ prefix: 'cap:' + siteId + ':' });
      return J(l.keys.map(k => k.name.split(':').pop()));
    },
    capture: async () => {
      const v = await env.CACHE.get('cap:' + siteId + ':' + q.get('fp'), 'arrayBuffer');
      return v
        ? new Response(v, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } })
        : J({ error: 'sin captura' }, 404);
    },
    health: async () => {
      const c = (await db.prepare('select status,count(*) n from elements where site=? group by status').bind(siteId).all()).results;
      const cg = await chatgpt.status(env).catch(() => ({})),
        own = await aikey.aiStatus(env);
      const seen = readJson(
        (
          await db
            .prepare('select v from ai_state where k=?')
            .bind('seen:' + siteId)
            .first()
        )?.v
      );
      const last = (await db.prepare('select max(last_seen) t from elements where site=?').bind(siteId).first())?.t || null;
      let install = { last: Math.max(last || 0, seen?.t || 0) || null, origin: seen?.origin || null };
      const origins = Object.entries(
        readJson(
          (
            await db
              .prepare('select v from ai_state where k=?')
              .bind('origins:' + siteId)
              .first()
          )?.v,
          {}
        )
      ).map(([o, v]) => ({ origin: o, last: typeof v === 'object' ? v.t : v, n: typeof v === 'object' ? v.n : 1 }));
      // Dominio para "Ver en el sitio": el que más señales envía y no es de pruebas.
      const main = origins.filter(o => !(site.config.test_origins || []).includes(o.origin)).sort((a, b) => b.n - a.n)[0];
      if (main) install.origin = main.origin;
      const site_events = arr(
        readJson(
          (
            await db
              .prepare('select v from ai_state where k=?')
              .bind('dl:' + siteId)
              .first()
          )?.v
        )
      ).map(x => (typeof x === 'string' ? { n: x, k: null } : x));
      return J({
        install,
        origins,
        site_events,
        elements: c,
        ...((await full(env)) ? { full: true } : {}),
        // El detalle de la IA (cuenta, modelo y errores) es de toda la instalación: solo lo ve el propietario.
        error: (boss && (await db.prepare("select v from ai_state where k='error'").first())?.v) || null,
        ai: !boss
          ? cg.connected || own.active || env.LLM_KEY || env.AI_MOCK
            ? 'conectada'
            : 'sin proveedor'
          : cg.connected
            ? 'chatgpt' + (cg.email ? ' (' + cg.email + ')' : '')
            : own.active === 'key'
              ? `${own.name} (${own.model})`
              : env.LLM_KEY
                ? 'llm'
                : env.AI_MOCK
                  ? 'mock (solo pruebas)'
                  : 'sin proveedor'
      });
    }
    // Conexión con ChatGPT (docs/specs/argoz/spec.md, 6.6)
  };
  if (p.startsWith('/api/chatgpt/')) {
    try {
      if (p === '/api/chatgpt/status') return J(await chatgpt.status(env));
      if (req.method !== 'POST') return J({ error: 'método no permitido' }, 405);
      if (p === '/api/chatgpt/start') return J({ url: await chatgpt.start(env) });
      if (p === '/api/chatgpt/finish') return J(await chatgpt.finish(env, body.url));
      if (p === '/api/chatgpt/model') {
        await chatgpt.setModel(env, body.model);
        return J(await chatgpt.status(env));
      }
      if (p === '/api/chatgpt/models') return J(await chatgpt.refreshModels(env));
      if (p === '/api/chatgpt/disconnect') return J(await chatgpt.disconnect(env));
    } catch (e) {
      return J({ error: e.message }, 400);
    }
  }
  const route = Object.hasOwn(routes, p.slice(5)) && routes[p.slice(5)];
  return route ? route() : J({ error: 'not found' }, 404);
}
