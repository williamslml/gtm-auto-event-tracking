// GET /recipes: las recetas activas de un sitio, como las lee argoz.js. Es pública y se guarda una hora en la caché.
import { many } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { H } from '../platform/http.ts';
import { isNumber, isObj, isText, orNull, readJson, shape, isUnknown } from '../shared/guards.ts';
import { outName, policy } from '../sites/config.ts';
import { blankSite, getSite, recipesKey, type Site } from '../sites/data.ts';

const isRow = shape({
  fp: isText,
  count: isNumber,
  status: isText,
  ekind: isText,
  path: isUnknown,
  event: isText,
  kind: isUnknown,
  params: isUnknown,
  confirm: orNull(isText)
});
const isSection = shape({ fp: isText, section: isText });
const WITHOUT_ACTION = ['route', 'list', 'scroll', 'video', 'change'];

// preview (modo debug del script): incluye también las propuestas no sensibles, marcadas para simular sin hacer push.
async function build(env: Env, site: Site, preview: boolean): Promise<string> {
  const cfg = site.config;
  const rows = await many(
    env.DB.prepare(
      `select e.fp,e.count,e.status,e.kind ekind,json_extract(e.ctx,'$.path') path,r.event,r.kind,r.params,
        r.confirm from elements e join recipes r on r.id=e.recipe_id
        where e.site=? and (e.status in ('approved','healed')${preview ? " or (e.status='proposed' and r.sensitive=0)" : ''})`
    ).bind(site.id),
    isRow
  );
  const recipes: Record<string, unknown> = {},
    saturated: string[] = [];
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
      ...(WITHOUT_ACTION.includes(r.ekind) ? {} : { act: 1 })
    };
    if (r.status !== 'proposed' && r.count >= cfg.saturation_samples) saturated.push(r.fp);
  }
  // Tipo de página de cada ruta conocida (parámetro section): huella de ruta → home, listado, producto…
  const sections = await many(
    env.DB.prepare("select fp, section from elements where site=? and kind='route' and section is not null").bind(site.id),
    isSection
  );
  return JSON.stringify({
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
      ignore: cfg.pages.filter(r => r.ignore).map(r => r.pattern),
      sections: Object.fromEntries(sections.map(r => [r.fp, r.section]))
    }
  });
}
async function cached(env: Env, site: Site): Promise<string> {
  const key = recipesKey(site.id),
    hit = await env.CACHE.get(key);
  if (hit) return hit;
  const body = await build(env, site, false);
  await env.CACHE.put(key, body, { expirationTtl: 3600 }); // 1 h: se borra al cambiar algo; ahorra escrituras de KV (plan gratis: 1.000/día)
  return body;
}

// Un sitio que aún no existe recibe la configuración por defecto, sin crearlo ni gastar escrituras de KV.
export async function recipes(env: Env, query: URLSearchParams): Promise<Response> {
  const known = await getSite(env, query.get('site') || 'demo', false),
    preview = !known || query.get('preview') === '1';
  return new Response(preview ? await build(env, known || blankSite(''), true) : await cached(env, known), {
    headers: { 'content-type': 'application/json', 'cache-control': preview ? 'no-store' : 'public, max-age=30', ...H }
  });
}
