// Clave de un proveedor de IA puesta en el dashboard: se guarda cifrada, con su modelo, y se elige si va antes o después de ChatGPT.
import { PROVIDERS, customUrl, listModels, ownerOf, askProvider } from './providers.js';
import { systemPrompt } from './prompt.js';
import { ready as chatgptReady } from './chatgpt.js';
import { seal, open } from './seal.js';

const get = async (env, k) => (await env.DB.prepare('select v from ai_state where k=?').bind(k).first())?.v ?? null;
const put = (env, k, v) => env.DB.prepare('insert or replace into ai_state(k,v) values(?,?)').bind(k, v).run();

// { provider, url, key, model } o null. Una clave que ya no se puede descifrar cuenta como que no hay.
async function load(env) {
  const saved = await get(env, 'ai:key');
  if (!saved) return null;
  try {
    const ai = await open(env, saved);
    return Object.hasOwn(PROVIDERS, ai.provider) ? { ...ai, model: await get(env, 'ai:model') } : null;
  } catch {
    return null;
  }
}

// Comprueba la clave pidiendo la lista de modelos y la guarda. Devuelve los modelos para elegir.
// Si por su comienzo es de otro proveedor conocido, se usa ese: así nunca se envía al que no es.
export async function saveKey(env, { provider, key, url }) {
  if (provider !== 'custom' && typeof key === 'string') provider = ownerOf(key) || provider;
  const p = typeof provider === 'string' && Object.hasOwn(PROVIDERS, provider) && PROVIDERS[provider];
  if (!p) throw new Error('Proveedor desconocido');
  if (typeof key !== 'string' || !/^[\x21-\x7e]{8,500}$/.test(key)) throw new Error('Pega la clave completa, sin espacios');
  const ai = { provider, key, url: p.url || customUrl(url) };
  if (!ai.url) throw new Error('Usa una dirección https con un dominio público, por ejemplo https://ia.ejemplo.com/v1');
  const models = await listModels(ai);
  const model = models.some(m => m.id === p.model) ? p.model : null;
  await put(env, 'ai:key', await seal(env, ai));
  await (model ? put(env, 'ai:model', model) : env.DB.prepare("delete from ai_state where k='ai:model'").run());
  return models;
}
export async function setModel(env, model) {
  if (typeof model !== 'string' || !/^[\x21-\x7e]{1,200}$/.test(model)) throw new Error('Escribe el nombre del modelo');
  if (!(await load(env))) throw new Error('Guarda antes la clave');
  await put(env, 'ai:model', model);
}
export async function setFirst(env, first) {
  if (!['chatgpt', 'key'].includes(first)) throw new Error('Opción inválida');
  await put(env, 'ai:first', first);
}
export const removeKey = env => env.DB.prepare("delete from ai_state where k in ('ai:key','ai:model','ai:first')").run();
export async function models(env) {
  const ai = await load(env);
  return ai ? listModels(ai) : [];
}

// Clasifica un botón de ejemplo con la clave guardada, aunque ChatGPT vaya primero. Es una petición real: se cobra en esa cuenta.
const SAMPLE = 'Solicitar presupuesto';
export async function testKey(env, cat) {
  const ai = await load(env);
  if (!ai?.model) throw new Error('Guarda antes la clave y el modelo');
  const { event } = (await askProvider(ai, systemPrompt(cat), { element: { tag: 'button', text: SAMPLE, path: '/' } })) || {};
  if (typeof event !== 'string') throw new Error('El modelo no devolvió un evento');
  return { text: SAMPLE, event };
}

// Qué IA responde ahora: { chatgpt: true }, { provider, … }, { env: true } (LLM_KEY) o null. Si la primera no está lista, va la otra.
export async function pickAI(env) {
  const own = await load(env),
    key = own?.model ? own : null;
  if (key && (await get(env, 'ai:first')) === 'key') return key;
  if (await chatgptReady(env)) return { chatgpt: true };
  return key || (env.LLM_KEY ? { env: true } : null);
}

// Para el dashboard: nunca lleva la clave.
export async function aiStatus(env) {
  const own = await load(env),
    now = await pickAI(env);
  return {
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, name: p.name })),
    provider: own?.provider || null,
    name: own ? PROVIDERS[own.provider].name : null,
    host: own ? new URL(own.url).hostname : null,
    model: own?.model || null,
    first: (await get(env, 'ai:first')) || 'chatgpt',
    active: !now ? null : now.chatgpt ? 'chatgpt' : now.env ? 'env' : 'key',
    lost: !own && !!(await get(env, 'ai:key')) // la clave de cifrado cambió: hay que guardarla otra vez
  };
}
