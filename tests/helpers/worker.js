// Arranca el Worker real (src/index.js) en local, con D1 y KV en memoria. Las llamadas a la IA nunca salen: las responde `ai`.
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Los módulos reales, sin empaquetar: el primero es la entrada.
const MODULES = [
  'src/index.js',
  'src/ai.js',
  'src/chatgpt.js',
  'src/pages.js',
  'src/schema.js',
  'src/catalog.js',
  'src/body.js',
  'src/http.js',
  'src/sites.js',
  'src/collect.js',
  'src/capture.js',
  'src/api.js',
  'src/prompt.js',
  'src/llm.js',
  'src/recipe.js',
  'src/similarity.js',
  'src/examples.js',
  'src/templates.js',
  'src/repair.js',
  'src/conversion.js',
  'src/store.js',
  'src/seal.js',
  'src/health.js',
  'src/alerts.js',
  'src/providers.js',
  'src/aikey.js',
  'schema.sql'
].map(f => ({ type: f.endsWith('.sql') ? 'Text' : 'ESModule', path: join(root, f), contents: readFileSync(join(root, f), 'utf8') }));
export const TOKEN = 'clave-de-prueba';
export const SITE = 'https://tienda.test';

// Huella de una página, con la función real del Worker: h36('route|/ruta').
export { h36 } from '../../src/templates.js';

export const llm = o => Response.json({ choices: [{ message: { content: typeof o === 'string' ? o : JSON.stringify(o) } }] });

// ai(input, n, req): lo que responde el proveedor. Un objeto es la respuesta del modelo; un Response se devuelve tal cual.
// hook(mensaje, dirección): lo que responde el servicio de avisos (por defecto, 200). Los mensajes quedan en w.hooks.
// net(url, petición, cuerpo): lo que responde un proveedor de IA con clave propia. Las peticiones quedan en w.net.
export async function worker({ ai, hook, net, bindings = {}, setup } = {}) {
  const calls = [],
    hooks = [],
    seen = [];
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: MODULES,
      modulesRoot: root,
      compatibilityDate: '2026-12-01',
      d1Databases: ['DB'],
      kvNamespaces: ['CACHE'],
      bindings: { ADMIN_TOKEN: TOKEN, ...(ai ? { LLM_KEY: 'x', LLM_URL: 'https://ia.test/v1' } : {}), ...bindings },
      serviceBindings: { ASSETS: () => new Response('demo') },
      async outboundService(req) {
        const text = await req.text(),
          b = text ? JSON.parse(text) : null;
        if (net && !req.url.startsWith('https://ia.test/')) {
          seen.push({ url: req.url, headers: Object.fromEntries(req.headers), body: b });
          return net(req.url, b);
        }
        if (/^https:\/\/(hooks\.|discord\.)/.test(req.url)) {
          hooks.push({ url: req.url, ...b });
          return (hook && (await hook(b, req.url))) || new Response('ok');
        }
        const input = JSON.parse(b.messages[1].content);
        calls.push({ input, system: b.messages[0].content });
        const r = await ai(input, calls.length, req);
        return r instanceof Response ? r : llm(r);
      },
      handleRuntimeStdio(out, err) {
        out.resume();
        err.resume();
      }
    })
  );
  await mf.ready;
  const db = await mf.getD1Database('DB'),
    kv = await mf.getKVNamespace('CACHE');
  if (setup) await setup(db, kv);
  const w = {
    mf,
    db,
    kv,
    calls,
    hooks,
    net: seen,
    fetch: (path, init) => mf.dispatchFetch('http://localhost' + path, init),
    async api(path, { method = 'GET', body, token = TOKEN, site = 'demo' } = {}) {
      const r = await w.fetch('/api/' + path + (path.includes('?') ? '&' : '?') + 'site=' + encodeURIComponent(site), {
        method,
        headers: token ? { 'x-admin-token': token } : {},
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    collect: (p, headers = {}) =>
      w.fetch('/collect', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', ...headers },
        body: typeof p === 'string' ? p : JSON.stringify({ site: 'demo', sid: 's1', ...p })
      }),
    recipes: async (site = 'demo', extra = '') => (await w.fetch('/recipes?site=' + site + extra)).json(),
    cron: async (cron = '*/10 * * * *') => (await mf.getWorker()).scheduled({ cron }),
    all: async (sql, ...b) =>
      (
        await db
          .prepare(sql)
          .bind(...b)
          .all()
      ).results,
    one: async (sql, ...b) =>
      db
        .prepare(sql)
        .bind(...b)
        .first(),
    el: async (fp, site = 'demo') => db.prepare('select * from elements where site=? and fp=?').bind(site, fp).first(),
    // Elemento con receta ya aprobada, sin pasar por la IA.
    async approved(fp, ctx, recipe, { status = 'approved', site = 'demo', ...cols } = {}) {
      await w.collect({ site, items: [{ fp, ctx }] });
      const { meta } = await db
        .prepare('insert into recipes(site,event,kind,params,sensitive,confirm,confidence) values(?,?,?,?,?,?,1)')
        .bind(
          site,
          recipe.event,
          recipe.kind || 'custom',
          JSON.stringify(recipe.params || {}),
          recipe.sensitive || 0,
          recipe.confirm ? JSON.stringify(recipe.confirm) : null
        )
        .run();
      const c = { status, recipe_id: meta.last_row_id, ...cols };
      await db
        .prepare(
          `update elements set ${Object.keys(c)
            .map(k => k + '=?')
            .join(',')} where site=? and fp=?`
        )
        .bind(...Object.values(c), site, fp)
        .run();
      return meta.last_row_id;
    },
    stop: () => mf.dispose()
  };
  return w;
}

export const button = (text, extra = {}) => ({ tag: 'button', role: '', type: 'button', text, path: '/', ...extra });
export const route = (path, extra = {}) => ({
  tag: 'route',
  role: '',
  type: '',
  text: '',
  path,
  title: path,
  heading: '',
  types: [],
  og: '',
  ...extra
});
