// Proveedores de IA con clave propia. Un proveedor nuevo es una fila de la tabla: dirección, formato y si admite el modo JSON.
import { publicUrl } from './http.js';
import { modelJson, AI_MS } from './chatgpt.js';

// model: el recomendado, económico y suficiente para clasificar; se elige solo si la cuenta lo ofrece. prefix: así empiezan sus claves, solo si su documentación lo dice.
// check: ruta que valida la clave, si la lista de modelos es pública. json: su documentación admite response_format json_object. Sin él basta el prompt, que ya pide solo JSON.
export const PROVIDERS = {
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
  custom: { name: 'Otro compatible con OpenAI', json: true }
};

// De quién es una clave, por cómo empieza; null si no se distingue.
export const ownerOf = key => Object.keys(PROVIDERS).find(id => PROVIDERS[id].prefix && key.startsWith(PROVIDERS[id].prefix)) || null;

// Dirección base de un servicio propio (Ollama, LM Studio, una pasarela…), sin la barra final.
export const customUrl = x => (publicUrl(x) ? x.replace(/\/+$/, '') : null);

const headers = (p, key) =>
  p.format === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2026-10-21' } : { authorization: 'Bearer ' + key };
// Nunca se sigue una redirección: llevaría la clave a otro sitio.
const call = (url, p, key, ms, body) =>
  fetch(url, {
    method: body ? 'POST' : 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(ms),
    headers: { ...headers(p, key), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body)
  });

const joined = content =>
  Array.isArray(content)
    ? content
        .filter(b => b.type === 'text')
        .map(b => b.text)
        .join('')
    : content;
const bad = message => Object.assign(new Error(message), { bad: true }); // falla ese elemento, no el proveedor

// API de mensajes de Claude. El prompt del sistema se repite en cada elemento: con cache_control se cobra entero una sola vez.
async function askAnthropic({ url, key, model }, p, system, user) {
  const r = await call(url + '/messages', p, key, AI_MS, {
    model,
    max_tokens: 16000,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify(user) }]
  });
  if (!r.ok) throw new Error(`LLM ${r.status} (${p.name})`);
  const j = await r.json();
  if (j.stop_reason === 'refusal') throw bad('El modelo no quiso responder');
  if (j.stop_reason === 'max_tokens') throw bad('Respuesta incompleta');
  return modelJson(joined(j.content));
}

// Chat completions, el formato que comparten los demás.
async function askOpenAI({ url, key, model }, p, system, user) {
  const send = json =>
    call(url + '/chat/completions', p, key, AI_MS, {
      model,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(user) }
      ]
    });
  let r = await send(p.json);
  if (r.status === 400 && p.json) r = await send(false); // hay modelos sin modo JSON
  if (!r.ok) throw new Error(`LLM ${r.status} (${p.name})`);
  const choice = (await r.json()).choices?.[0];
  if (choice?.finish_reason === 'length') throw bad('Respuesta incompleta');
  // Algunos modelos escriben antes su razonamiento.
  return modelJson(String(joined(choice?.message?.content) || '').replace(/<think>[\s\S]*?<\/think>/g, ''));
}

// ai: { provider, url, key, model }
export const askProvider = (ai, system, user) => {
  const p = PROVIDERS[ai.provider];
  return (p.format === 'anthropic' ? askAnthropic : askOpenAI)(ai, p, system, user);
};

// Modelos de texto de la cuenta. Sirve también para comprobar la clave.
const NOT_TEXT = /embed|whisper|tts|audio|image|moderation|ocr|rerank|guard|dall-e|realtime|transcri|sora|veo|imagen|lyria/i;
export async function listModels({ provider, url, key }) {
  const p = PROVIDERS[provider];
  let r;
  try {
    if (p.check) r = await call(url + p.check, p, key, 20e3);
    if (!r || r.ok) r = await call(url + '/models' + (p.format === 'anthropic' ? '?limit=1000' : ''), p, key, 20e3);
  } catch {
    throw new Error('No se pudo conectar con ' + p.name);
  }
  if ([400, 401, 403].includes(r.status)) throw new Error(p.name + ' no acepta esta clave. Cópiala otra vez, entera.');
  if (r.status === 404 && provider === 'custom') return []; // no todos los servicios propios listan sus modelos
  if (!r.ok) throw new Error(`${p.name} respondió ${r.status}`);
  const j = await r.json().catch(() => ({}));
  return (Array.isArray(j) ? j : j.data || [])
    .map(m => ({ id: String(m.id || '').replace(/^models\//, ''), name: m.display_name || m.name || '' }))
    .filter(m => m.id && !NOT_TEXT.test(m.id))
    .slice(0, 1000);
}
