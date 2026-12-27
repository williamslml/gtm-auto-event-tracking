// Clave de un proveedor de IA puesta en el dashboard: se guarda cifrada, con su modelo, y se elige si va antes o después de ChatGPT.
import type { Catalog } from '../catalog/catalog.ts';
import { getState, putState } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { open, seal } from '../platform/seal.ts';
import { isText, shape, type Json } from '../shared/guards.ts';
import { ready as chatgptReady } from './chatgpt.ts';
import { systemPrompt } from './prompt.ts';
import { PROVIDERS, askProvider, customUrl, listModels, ownerOf, providerOf, type KeyAccess, type Model } from './providers.ts';

const isAccess = shape({ provider: isText, url: isText, key: isText });

// La clave guardada y su modelo, o null. Una clave que ya no se puede descifrar cuenta como que no hay.
async function load(env: Env): Promise<{ access: KeyAccess; model: string | null } | null> {
  const saved = await getState(env, 'ai:key');
  if (!saved) return null;
  try {
    const access = await open(env, saved);
    return isAccess(access) && providerOf(access.provider) ? { access, model: await getState(env, 'ai:model') } : null;
  } catch {
    return null;
  }
}

// Comprueba la clave pidiendo la lista de modelos y la guarda. Devuelve los modelos para elegir.
// Si por su comienzo es de otro proveedor conocido, se usa ese: así nunca se envía al que no es.
export async function saveKey(env: Env, { provider: chosen, key, url }: Json): Promise<Model[]> {
  const provider = (chosen !== 'custom' && isText(key) && ownerOf(key)) || chosen,
    p = providerOf(provider);
  if (!p || !isText(provider)) throw new Error('Proveedor desconocido');
  if (!isText(key) || !/^[\x21-\x7e]{8,500}$/.test(key)) throw new Error('Pegue la clave completa, sin espacios');
  const at = p.url || customUrl(url);
  if (!at) throw new Error('Use una dirección https con un dominio público, por ejemplo https://ia.ejemplo.com/v1');
  const access = { provider, key, url: at },
    models = await listModels(access),
    model = models.find(m => m.id === p.model)?.id;
  await putState(env, 'ai:key', await seal(env, access)).run();
  await (model ? putState(env, 'ai:model', model) : env.DB.prepare("delete from ai_state where k='ai:model'")).run();
  return models;
}
export async function setModel(env: Env, model: unknown): Promise<void> {
  if (!isText(model) || !/^[\x21-\x7e]{1,200}$/.test(model)) throw new Error('Escriba el nombre del modelo');
  if (!(await load(env))) throw new Error('Guarde antes la clave');
  await putState(env, 'ai:model', model).run();
}
export async function setFirst(env: Env, first: unknown): Promise<void> {
  if (first !== 'chatgpt' && first !== 'key') throw new Error('Opción inválida');
  await putState(env, 'ai:first', first).run();
}
export const removeKey = (env: Env): Promise<unknown> =>
  env.DB.prepare("delete from ai_state where k in ('ai:key','ai:model','ai:first')").run();
export async function models(env: Env): Promise<Model[]> {
  const own = await load(env);
  return own ? listModels(own.access) : [];
}

// Clasifica un botón de ejemplo con la clave guardada, aunque ChatGPT vaya primero. Es una petición real: se cobra en esa cuenta.
const SAMPLE = 'Solicitar presupuesto';
export async function testKey(env: Env, cat: Catalog): Promise<{ text: string; event: string }> {
  const own = await load(env);
  if (!own?.model) throw new Error('Guarde antes la clave y el modelo');
  const { event } = await askProvider(own.access, own.model, systemPrompt(cat), { element: { tag: 'button', text: SAMPLE, path: '/' } });
  if (!isText(event)) throw new Error('El modelo no devolvió un evento');
  return { text: SAMPLE, event };
}

// Qué IA responde ahora: ChatGPT, la clave del dashboard, la del Worker (LLM_KEY) o ninguna. Si la primera no está lista, va la otra.
export type AI = { by: 'chatgpt' } | { by: 'env' } | { by: 'key'; access: KeyAccess; model: string };
export async function pickAI(env: Env): Promise<AI | null> {
  const own = await load(env),
    key: AI | null = own?.model ? { by: 'key', access: own.access, model: own.model } : null;
  if (key && (await getState(env, 'ai:first')) === 'key') return key;
  if (await chatgptReady(env)) return { by: 'chatgpt' };
  return key || (env.LLM_KEY ? { by: 'env' } : null);
}

// Para el dashboard: nunca lleva la clave.
export async function aiStatus(env: Env) {
  const own = await load(env),
    now = await pickAI(env);
  return {
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, name: p.name })),
    provider: own?.access.provider || null,
    name: own ? providerOf(own.access.provider)?.name || null : null,
    host: own ? new URL(own.access.url).hostname : null,
    model: own?.model || null,
    first: (await getState(env, 'ai:first')) || 'chatgpt',
    active: now?.by || null,
    lost: !own && !!(await getState(env, 'ai:key')) // la clave de cifrado cambió: hay que guardarla otra vez
  };
}
