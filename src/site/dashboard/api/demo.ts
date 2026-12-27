// Modo demo (?demo=1): responde a las llamadas de la API con datos de ejemplo (public/demo-data.json), en memoria. Sirve para trabajar la
// interfaz sin servidor ni sesión: nada se guarda. Los datos se generan con `npm run demo:snapshot` a partir de los sitios de prueba.
import { arr, isObj, isText, obj, optText, readJson, texts, type Json } from '../../../shared/guards.ts';

interface DemoSite {
  elements: Json[];
  config: Json;
  catalog: unknown;
  pages: Json;
  hook: string | null;
}
interface Demo {
  sites: Map<string, DemoSite>;
  chatgpt: unknown;
  ai: Json;
}
const PROVIDERS: Record<string, string> = {
  anthropic: 'Claude (Anthropic)',
  openai: 'OpenAI',
  gemini: 'Gemini (Google)',
  openrouter: 'OpenRouter',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  groq: 'Groq',
  xai: 'Grok (xAI)',
  custom: 'Otro compatible con OpenAI'
};
const MODELS = [{ id: 'modelo-de-ejemplo', name: 'Modelo de ejemplo' }];
const NO_AI: Json = { provider: null, model: null, first: 'chatgpt' };

// Para ver la pestaña Activos, la mitad de los eventos completos y sin duda se muestran ya aprobados.
const LATER = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/;
function approveHalf(elements: Json[], catalog: unknown): void {
  const events = obj(obj(obj(catalog).effective).events);
  let n = 0;
  for (const e of elements) {
    const event = optText(e.event) || '',
      params = obj(e.params),
      complete = texts(obj(events[event]).req).every(p => params[p] || (LATER.test(event) && p !== 'transaction_id'));
    if (event && e.status === 'proposed' && !e.review && !e.sensitive && complete && n++ % 2 === 1) e.status = 'approved';
  }
}
async function load(): Promise<Demo> {
  const data = obj(await (await fetch('/demo-data.json', { cache: 'no-store' })).json()),
    sites = Object.entries(obj(data.sites)).map(([id, x]): [string, DemoSite] => {
      const { elements, config, catalog, pages } = obj(x),
        list = arr(elements).filter(isObj);
      approveHalf(list, data.catalog);
      return [
        id,
        {
          elements: list,
          config: { test_origins: ['https://staging.example-shop.dev'], ...obj(config) }, // el segundo dominio es el de pruebas
          catalog: catalog || data.catalog,
          pages: { rules: [], paths: [], ...obj(pages) },
          hook: null
        }
      ];
    });
  return { sites: new Map(sites), chatgpt: data.chatgpt, ai: NO_AI };
}
let loading: Promise<Demo> | undefined;

const answer = (body: unknown, status = 200): Response => Response.json(body, { status });
const saved = (): Response => answer({ ok: 1 });
const isActive = (e: Json): boolean => e.status === 'approved' || e.status === 'healed';

export async function demoFetch(address: string, init: RequestInit = {}): Promise<Response> {
  const demo = await (loading ??= load()),
    { pathname, searchParams } = new URL(address, location.href),
    path = pathname.replace('/api/', ''),
    write = init.method === 'PUT' || init.method === 'POST',
    body = obj(readJson(init.body));
  if (path === 'sites') return answer([...demo.sites].map(([id, s]) => ({ id, elements: s.elements.length })));
  if (path === 'chatgpt/status') return answer(demo.chatgpt);
  if (path.startsWith('chatgpt/')) return answer({ error: 'Modo demo: la conexión con ChatGPT no está disponible.' }, 400);
  if (path === 'ai_models') return answer(MODELS);
  if (path === 'ai') return ai(demo, init.method, body);
  const site = demo.sites.get(searchParams.get('site') || '');
  return (site && ofSite(site, path, write, body)) || answer({ error: 'Modo demo: ruta no simulada ' + pathname }, 404);
}

function ai(demo: Demo, method: string | undefined, body: Json): Response {
  if (method === 'POST') return answer({ text: 'Solicitar presupuesto', event: 'generate_lead' });
  if (method === 'PUT')
    demo.ai = body.provider === null ? NO_AI : { ...demo.ai, ...body, key: undefined, ...(body.provider ? { model: MODELS[0]?.id } : {}) };
  const { provider, model, first } = demo.ai;
  return answer({
    provider,
    model,
    first,
    name: isText(provider) ? PROVIDERS[provider] : null,
    host: provider ? 'ia.ejemplo.com' : null,
    active: model && first === 'key' ? 'key' : 'chatgpt',
    lost: false,
    providers: Object.entries(PROVIDERS).map(([id, name]) => ({ id, name })),
    models: body.provider ? MODELS : undefined
  });
}

function ofSite(s: DemoSite, path: string, write: boolean, body: Json): Response | null {
  const now = Date.now(),
    named = s.elements.filter(e => e.event),
    found = s.elements.find(e => e.fp === body.fp);
  switch (path) {
    case 'elements': {
      const { names, prefix, suffix } = s.config,
        nameOf = (event: string): string => optText(obj(names)[event]) || (optText(prefix) || '') + event + (optText(suffix) || '');
      return answer(s.elements.map(e => ({ ...e, out: isText(e.event) && e.event ? nameOf(e.event) : e.event })));
    }
    case 'health':
      return answer({
        install: { last: now - 2 * 6e4, origin: 'https://www.ejemplo.com' },
        origins: [
          { origin: 'https://www.ejemplo.com', last: now - 2 * 6e4 },
          { origin: 'https://staging.example-shop.dev', last: now - 864e5 }
        ],
        // purchase sale como Duplicado y view_item como Similar
        site_events: [
          { n: 'purchase', k: ['currency', 'items', 'transaction_id', 'value'] },
          { n: 'view_item', k: ['item_id'] }
        ],
        error: null
      });
    // Salud inventada, pero siempre la misma, para ver todos los estados.
    case 'health_events':
      return answer(
        Object.fromEntries(
          s.elements
            .filter(isActive)
            .map((e, k) => [
              e.fp,
              k === 1
                ? { state: 'problemas', reason: '6 de 9 intentos no se enviaron: falta un dato obligatorio' }
                : k === 3
                  ? { state: 'caido', reason: 'El elemento ya no aparece en la página desde hace 3 días' }
                  : { state: 'ok', reason: 'Se envía correctamente' }
            ])
        )
      );
    case 'config':
      if (!write) return answer(s.config);
      s.config = { ...s.config, ...body };
      return saved();
    case 'catalog':
      return answer(s.catalog);
    case 'pages':
      if (!write) return answer(s.pages);
      s.pages = { ...s.pages, rules: arr(body.rules) };
      return saved();
    case 'webhook':
      if (isText(body.url)) s.hook = body.url ? new URL(body.url).hostname : null;
      return answer({ host: s.hook, error: null });
    case 'captures':
      return answer([]);
    case 'captoken':
      return answer({ t: 'demo' });
    case 'changes':
      return answer(
        named
          .filter(e => e.status !== 'pending')
          .slice(0, 12)
          .map((e, k) => ({
            t: now - k * 5.3e6,
            event: e.event,
            action:
              e.status === 'approved' ? (k % 3 ? 'aprobado' : 'variante activada') : e.status === 'proposed' ? 'propuesto' : 'descartado',
            detail: k % 3 ? null : 'mismos parámetros que el evento activo'
          }))
      );
    case 'status':
      if (!found) return null;
      found.status = body.status === 'pending' ? 'proposed' : body.status; // sin IA, restaurar lo deja pendiente
      if (body.status === 'approved') found.review = null;
      return saved();
    case 'review': {
      if (!found) return null;
      const review = obj(found.review);
      if (body.use === 'alternative' && review.event) Object.assign(found, { event: review.event, params: obj(review.params) });
      found.review = null;
      return saved();
    }
    default:
      return null;
  }
}
