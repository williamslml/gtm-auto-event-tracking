// Proveedores de IA con clave propia. Un proveedor nuevo es una fila de la tabla: dirección, formato y si admite el modo JSON.
import { publicUrl } from '../platform/http.ts';
import { arr, isObj, isText, obj, readJson, type Json } from '../shared/guards.ts';
import { AI_MS, BadAnswer, modelJson } from './answer.ts';

export interface Provider {
  name: string;
  url?: string;
  format?: 'anthropic';
  json?: boolean;
  check?: string;
  model?: string;
  prefix?: string;
}
// model: el recomendado, económico y suficiente para clasificar; se elige solo si la cuenta lo ofrece. prefix: así empiezan sus claves, solo si su documentación lo dice.
// check: ruta que valida la clave, si la lista de modelos es pública. json: su documentación admite response_format json_object. Sin él basta el prompt, que ya pide solo JSON.
const CUSTOM: Provider = { name: 'Otro compatible con OpenAI', json: true };
export const PROVIDERS: Record<string, Provider> = {
  anthropic: {
    name: 'Claude (Anthropic)',
    url: 'https://api.anthropic.com/v1',
    format: 'anthropic',
    model: 'claude-opus-5-6',
    prefix: 'sk-ant-'
  },
  openai: { name: 'OpenAI', url: 'https://api.openai.com/v1', json: true, model: 'gpt-6-luna' },
  gemini: { name: 'Gemini (Google)', url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite' },
  openrouter: {
    name: 'OpenRouter',
    url: 'https://openrouter.ai/api/v1',
    json: true,
    check: '/key',
    model: 'openai/gpt-6-luna',
    prefix: 'sk-or-v1-'
  },
  mistral: { name: 'Mistral', url: 'https://api.mistral.ai/v1', json: true, model: 'mistral-small-latest' },
  deepseek: { name: 'DeepSeek', url: 'https://api.deepseek.com', json: true, model: 'deepseek-flash' },
  groq: { name: 'Groq', url: 'https://api.groq.com/openai/v1', json: true, model: 'openai/gpt-oss-20b' },
  xai: { name: 'Grok (xAI)', url: 'https://api.grok.com/v1', model: 'grok-4.3' },
  custom: CUSTOM
};
export const providerOf = (id: unknown): Provider | null => (isText(id) && Object.hasOwn(PROVIDERS, id) && PROVIDERS[id]) || null;

// De quién es una clave, por cómo empieza; null si no se distingue.
export const ownerOf = (key: string): string | null =>
  Object.entries(PROVIDERS).find(([, p]) => p.prefix && key.startsWith(p.prefix))?.[0] || null;

// Dirección base de un servicio propio (Ollama, LM Studio, una pasarela…), sin la barra final.
export const customUrl = (x: unknown): string | null => (publicUrl(x) ? x.replace(/\/+$/, '') : null);

// Una clave guardada, con la dirección a la que va.
export interface KeyAccess {
  provider: string;
  url: string;
  key: string;
}
const headers = (p: Provider, key: string): Record<string, string> =>
  p.format === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2026-10-21' } : { authorization: 'Bearer ' + key };
// Nunca se sigue una redirección: llevaría la clave a otro sitio.
const call = (url: string, p: Provider, key: string, ms: number, body?: unknown): Promise<Response> =>
  fetch(url, {
    method: body ? 'POST' : 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(ms),
    headers: { ...headers(p, key), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

const joined = (content: unknown): unknown =>
  Array.isArray(content)
    ? content
        .filter(isObj)
        .filter(b => b.type === 'text')
        .map(b => b.text)
        .join('')
    : content;

type Ask = { ai: KeyAccess; model: string; p: Provider; system: string; user: unknown };
// API de mensajes de Claude. El prompt del sistema se repite en cada elemento: con cache_control se cobra entero una sola vez.
async function askAnthropic({ ai, model, p, system, user }: Ask): Promise<Json> {
  const r = await call(ai.url + '/messages', p, ai.key, AI_MS, {
    model,
    max_tokens: 16000,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify(user) }]
  });
  if (!r.ok) throw new Error(`LLM ${r.status} (${p.name})`);
  const j = obj(await r.json());
  if (j.stop_reason === 'refusal') throw new BadAnswer('El modelo no quiso responder');
  if (j.stop_reason === 'max_tokens') throw new BadAnswer('Respuesta incompleta');
  return modelJson(joined(j.content));
}

// Chat completions, el formato que comparten los demás.
export const chatBody = (model: string, json: boolean, system: string, user: unknown): Json => ({
  model,
  ...(json ? { response_format: { type: 'json_object' } } : {}),
  messages: [
    { role: 'system', content: system },
    { role: 'user', content: JSON.stringify(user) }
  ]
});
// La primera respuesta en ese formato. Un cuerpo cortado es un fallo del proveedor, no de lo que respondió el modelo.
export const firstChoice = async (r: Response): Promise<Json> => obj(arr(obj(await r.json()).choices)[0]);
async function askOpenAI({ ai, model, p, system, user }: Ask): Promise<Json> {
  const send = (json: boolean): Promise<Response> =>
    call(ai.url + '/chat/completions', p, ai.key, AI_MS, chatBody(model, json, system, user));
  let r = await send(!!p.json);
  if (r.status === 400 && p.json) r = await send(false); // hay modelos sin modo JSON
  if (!r.ok) throw new Error(`LLM ${r.status} (${p.name})`);
  const { finish_reason, message } = await firstChoice(r);
  if (finish_reason === 'length') throw new BadAnswer('Respuesta incompleta');
  // Algunos modelos escriben antes su razonamiento.
  return modelJson(String(joined(obj(message).content) || '').replace(/<think>[\s\S]*?<\/think>/g, ''));
}

export function askProvider(ai: KeyAccess, model: string, system: string, user: unknown): Promise<Json> {
  const p = providerOf(ai.provider) || CUSTOM;
  return (p.format === 'anthropic' ? askAnthropic : askOpenAI)({ ai, model, p, system, user });
}

// Modelos de texto de la cuenta. Sirve también para comprobar la clave.
export interface Model {
  id: string;
  name: string;
}
const NOT_TEXT = /embed|whisper|tts|audio|image|moderation|ocr|rerank|guard|dall-e|realtime|transcri|sora|veo|imagen|lyria/i;
export async function listModels({ provider, url, key }: KeyAccess): Promise<Model[]> {
  const p = providerOf(provider) || CUSTOM;
  let r: Response | undefined;
  try {
    if (p.check) r = await call(url + p.check, p, key, 20e3);
    if (!r || r.ok) r = await call(url + '/models' + (p.format === 'anthropic' ? '?limit=1000' : ''), p, key, 20e3);
  } catch {
    throw new Error('No se pudo conectar con ' + p.name);
  }
  if ([400, 401, 403].includes(r.status)) throw new Error(p.name + ' no acepta esta clave. Cópiela otra vez, entera.');
  if (r.status === 404 && provider === 'custom') return []; // no todos los servicios propios listan sus modelos
  if (!r.ok) throw new Error(`${p.name} respondió ${r.status}`);
  const j = readJson(await r.text().catch(() => ''));
  return (Array.isArray(j) ? j : arr(isObj(j) && j.data))
    .filter(isObj)
    .map(m => ({ id: String(m.id || '').replace(/^models\//, ''), name: String(m.display_name || m.name || '') }))
    .filter(m => m.id && !NOT_TEXT.test(m.id))
    .slice(0, 1000);
}
