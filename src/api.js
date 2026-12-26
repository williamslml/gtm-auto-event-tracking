// API del dashboard: todo lo que hay bajo /api/. Exige la clave de administración (salvo /api/ping).
import { classify, saveKeys, ownRecipe, SENS } from './ai.js';
import * as chatgpt from './chatgpt.js';
import { match, anyPath, readJson } from './pages.js';
import { catalogFor, validateCustom, STD_EVENTS, STD_PARAMS, ITEM_FIELDS } from './catalog.js';
import { FP, ORIGIN, J, isObj, arr, same } from './http.js';
import { getSite, outName } from './sites.js';
import { capToken } from './capture.js';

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

// Método de cada ruta de la API: las que cambian datos no se ejecutan con GET. Las de /api/chatgpt/ lo comprueban aparte.
const READ = ['GET'],
  WRITE = ['POST'],
  EDIT = ['GET', 'PUT'];
const METHODS = {
  sites: READ,
  elements: READ,
  changes: READ,
  flows: READ,
  alerts: READ,
  health_events: READ,
  activity: READ,
  health: READ,
  captoken: READ,
  captures: READ,
  capture: READ,
  status: WRITE,
  approve_all: WRITE,
  review: WRITE,
  rename: WRITE,
  classify: WRITE,
  catalog: EDIT,
  config: EDIT,
  pages: EDIT
};

export async function api(req, env, url) {
  if (url.pathname === '/api/ping') return J({ ok: 1 });
  // Cerrada por defecto: sin ADMIN_TOKEN solo se permite en local (wrangler dev).
  if (!env.ADMIN_TOKEN) {
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return J({ error: 'ADMIN_TOKEN no configurado' }, 503);
  } else if (!(await same(req.headers.get('x-admin-token'), env.ADMIN_TOKEN))) return J({ error: 'unauthorized' }, 401);
  const p = url.pathname,
    q = url.searchParams,
    siteId = q.get('site') || 'demo',
    db = env.DB;
  const method = req.method === 'HEAD' ? 'GET' : req.method,
    allow = Object.hasOwn(METHODS, p.slice(5)) && METHODS[p.slice(5)];
  if (allow && !allow.includes(method)) return J({ error: 'método no permitido' }, 405, { allow: allow.join(', ') });
  const site = await getSite(env, siteId);
  if (!site) return J({ error: 'sitio inválido' }, 400);
  const raw = req.method === 'GET' ? null : await req.json().catch(() => null),
    body = isObj(raw) ? raw : {};
  if (req.method === 'PUT' && !isObj(raw)) return J({ error: 'cuerpo inválido' }, 400); // un cuerpo ilegible nunca vacía la configuración
  const bust = () => env.CACHE.delete('r:' + siteId);
  // Historial del plan de medición: qué se aprobó, descartó o cambió.
  const logc = (fp, action, detail) =>
    db
      .prepare(
        `insert into changes(site,t,fp,event,action,detail)
          values(?,?,?,(select r.event from elements e join recipes r on r.id=e.recipe_id where e.site=? and e.fp=?),?,?)`
      )
      .bind(siteId, Date.now(), fp, siteId, fp, action, detail || null)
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
              'select s.id, count(e.fp) elements from sites s left join elements e on e.site=s.id group by s.id order by elements desc, s.id'
            )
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
    changes: async () =>
      J(
        (await db.prepare('select t,fp,event,action,detail from changes where site=? order by t desc limit 50').bind(siteId).all()).results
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
      // salud por evento activo: proporciones de los últimos intentos, no volumen
      const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
      const st = Object.fromEntries(
        (
          await db
            .prepare('select fp, sum(fires+coalesce(covered,0)) f, sum(unresolved) u from stats where site=? and day>=? group by fp')
            .bind(siteId, since)
            .all()
        ).results.map(r => [r.fp, r])
      );
      const els = (
        await db
          .prepare(
            `select e.fp, e.kind, e.last_present, e.misses, e.present_ever, e.alias_of, json_extract(e.ctx,'$.path') path,
               r.event, r.params from elements e
              left join recipes r on r.id=e.recipe_id
              where e.site=? and e.status in ('approved','healed')`
          )
          .bind(siteId)
          .all()
      ).results;
      const out = {},
        gk = e => e.event + '|' + Object.keys(readJson(e.params, {})).sort().join(',');
      // Test A/B o personalización: otra ubicación del mismo evento (mismo nombre y parámetros) en la misma página sigue presente.
      const replaced = e =>
        els.some(
          x => x !== e && gk(x) === gk(e) && x.path === e.path && x.last_present && (!e.last_present || x.last_present > e.last_present)
        );
      for (const e of els) {
        const s2 = st[e.fp] || { f: 0, u: 0 },
          tries = s2.f + s2.u;
        if (e.present_ever && e.misses >= 3 && replaced(e))
          out[e.fp] = { state: 'ok', reason: 'Otra variante del mismo evento ocupa su lugar (test A/B o rediseño)' };
        else if (e.present_ever && e.misses >= 3)
          out[e.fp] = {
            state: 'caido',
            reason:
              'El elemento ya no aparece en la página' +
              (e.last_present ? ' desde ' + new Date(e.last_present).toISOString().slice(0, 10) : '')
          };
        else if (tries >= 5 && s2.u / tries > 0.5)
          out[e.fp] = { state: 'problemas', reason: `${s2.u} de ${tries} intentos no se enviaron: falta un dato obligatorio` };
        else
          out[e.fp] = {
            state: 'ok',
            reason: e.alias_of ? 'Reparado: se volvió a encontrar el elemento' : tries ? 'Se envía correctamente' : 'Sin intentos recientes'
          };
      }
      // Rediseño: muchos eventos dejan de aparecer a la vez → un solo aviso.
      const down = Object.values(out).filter(h => h.state === 'caido').length;
      if (down >= 5 && down / Math.max(1, els.length) >= 0.5) out.__site = { redesign: true, down };
      return J(out);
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
      return J({ t: await capToken(env, siteId, q.get('fp')) });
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
      const cg = await chatgpt.status(env).catch(() => ({}));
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
        error: (await db.prepare("select v from ai_state where k='error'").first())?.v || null,
        ai: cg.connected
          ? 'chatgpt' + (cg.email ? ' (' + cg.email + ')' : '')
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
