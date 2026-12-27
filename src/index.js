// Worker de Argoz: reparte cada petición a su módulo y ejecuta las tareas programadas.
import { classify } from './ai.js';
import * as chatgpt from './chatgpt.js';
import { readJson, trace } from './pages.js';
import { ensureSchema } from './schema.js';
import { H, J, isObj } from './http.js';
import { DEF, getSite, outName, policy } from './sites.js';
import { collect, report } from './collect.js';
import { captureIn } from './capture.js';
import { api } from './api.js';
import { purge } from './auth.js';
import { notify } from './alerts.js';

// preview=1 (modo debug del script): incluye también las propuestas no sensibles, marcadas para simular sin hacer push.
async function recipesPayload(env, site, preview = false) {
  const key = 'r:' + site.id,
    hit = !preview && (await env.CACHE.get(key));
  if (hit) return hit;
  const cfg = site.config;
  const rows = (
    await env.DB.prepare(
      `select e.fp,e.count,e.status,e.kind ekind,json_extract(e.ctx,'$.path') path,r.event,r.kind,r.params,
        r.confirm from elements e join recipes r on r.id=e.recipe_id
        where e.site=? and (e.status in ('approved','healed')${preview ? " or (e.status='proposed' and r.sensitive=0)" : ''})`
    )
      .bind(site.id)
      .all()
  ).results;
  const recipes = {},
    saturated = [];
  for (const r of rows) {
    const params = readJson(r.params),
      confirm = r.confirm ? readJson(r.confirm) : null;
    if (!isObj(params) || (r.confirm && !isObj(confirm))) continue; // una receta dañada no deja sin recetas al sitio (ni se envía sin su confirmación)
    recipes[r.fp] = {
      event: r.event,
      out: outName(cfg, r.event),
      kind: r.kind,
      params,
      ...(confirm ? { confirm } : {}),
      ...(r.status === 'proposed' ? { preview: 1 } : {}),
      path: r.path,
      ...(['route', 'list', 'scroll', 'video', 'change'].includes(r.ekind) ? {} : { act: 1 })
    };
    if (r.status !== 'proposed' && r.count >= cfg.saturation_samples) saturated.push(r.fp);
  }
  // Tipo de página de cada ruta conocida (parámetro section): huella de ruta → home, listado, producto…
  const sections = Object.fromEntries(
    (
      await env.DB.prepare("select fp, section from elements where site=? and kind='route' and section is not null").bind(site.id).all()
    ).results.map(r => [r.fp, r.section])
  );
  const body = JSON.stringify({
    recipes,
    saturated,
    config: {
      template: cfg.template,
      clear_after: cfg.clear_after,
      source: cfg.source,
      templates: cfg.templates || [],
      consent: cfg.consent_strict ? 'strict' : undefined,
      dedupe_site: policy(cfg) === 'replace' ? false : undefined,
      duplicate_policy: policy(cfg) === 'adopt' ? 'adopt' : undefined,
      allowed_frame_origins: cfg.allowed_frame_origins?.length ? cfg.allowed_frame_origins : undefined,
      ignore: (cfg.pages || []).filter(r => r.ignore).map(r => r.pattern),
      sections
    }
  });
  if (!preview) await env.CACHE.put(key, body, { expirationTtl: 3600 }); // 1 h: se borra al cambiar algo; ahorra escrituras de KV (plan gratis: 1.000/día)
  return body;
}

async function handle(req, env, url) {
  await ensureSchema(env.DB);
  if (url.pathname === '/collect') return collect(req, env);
  if (url.pathname === '/report' && req.method === 'POST') return report(req, env);
  if (url.pathname === '/capture' && req.method === 'POST') return captureIn(req, env);
  if (url.pathname === '/recipes') {
    // Pública: un sitio que aún no existe recibe la configuración por defecto, sin crearlo ni gastar escrituras de KV.
    const known = await getSite(env, url.searchParams.get('site') || 'demo', false),
      site = known || { id: '', config: structuredClone(DEF) };
    const preview = !known || url.searchParams.get('preview') === '1';
    return new Response(await recipesPayload(env, site, preview), {
      headers: { 'content-type': 'application/json', 'cache-control': preview ? 'no-store' : 'public, max-age=30', ...H }
    });
  }
  if (url.pathname.startsWith('/api/')) return api(req, env, url);
  if (url.pathname === '/' || url.pathname === '/index.html')
    // demo: solo en local (wrangler dev)
    return ['localhost', '127.0.0.1'].includes(url.hostname) ? env.ASSETS.fetch(req) : Response.redirect(url.origin + '/dashboard', 302);
  return new Response('not found', { status: 404 });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
    try {
      return await handle(req, env, url);
    } catch (e) {
      trace(url.pathname, null, e);
      return ['/collect', '/report'].includes(url.pathname)
        ? new Response(null, { status: 204, headers: H })
        : J({ error: 'error interno' }, 500);
    }
  },
  async scheduled(event, env) {
    await ensureSchema(env.DB);
    if (event.cron === '0 3 * * *') {
      // purga
      await env.DB.batch([
        ...purge(env),
        env.DB.prepare("delete from ai_state where substr(k,1,5)='rows:' and k<?").bind('rows:' + new Date().toISOString().slice(0, 10)),
        env.DB.prepare('delete from steps where t<?').bind(Date.now() - 30 * 864e5),
        env.DB.prepare('delete from stats where day<?').bind(new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)), // solo lo necesario para la salud
        env.DB.prepare("delete from ai_state where substr(k,1,7)='report:' and json_extract(v,'$.t')<?").bind(Date.now() - 30 * 864e5),
        env.DB.prepare('delete from changes where t<?').bind(Date.now() - 365 * 864e5),
        env.DB.prepare("delete from elements where status in ('rejected','ignored') and last_seen<?").bind(Date.now() - 90 * 864e5)
      ]);
      return;
    }
    await chatgpt.keepAlive(env); // renueva la sesión de ChatGPT aunque no haya nada que clasificar
    for (const s of (await env.DB.prepare('select id from sites').all()).results) {
      // Un sitio que falla no detiene a los demás, y un fallo de la IA no impide avisar de una caída.
      for (const [at, task] of [
        ['webhook', notify],
        ['cron', classify]
      ])
        try {
          await task(env, await getSite(env, s.id));
        } catch (e) {
          trace(at, s.id, e);
        }
    }
  }
};
