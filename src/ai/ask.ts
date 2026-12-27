// Pregunta a la IA elegida: ChatGPT, un proveedor con clave puesta en el dashboard o la clave del Worker (LLM_KEY).
import type { Catalog } from '../catalog/catalog.ts';
import type { Env } from '../platform/env.ts';
import { isObj, type Json } from '../shared/guards.ts';
import { AI_MS, modelJson } from './answer.ts';
import { askChatGPT } from './chatgpt.ts';
import type { AI } from './key.ts';
import { systemPrompt } from './prompt.ts';
import { askProvider, chatBody, firstChoice } from './providers.ts';

// API con la clave del Worker (LLM_KEY): responde un JSON con la clasificación.
export async function ask(env: Pick<Env, 'LLM_KEY' | 'LLM_URL' | 'LLM_MODEL'>, system: string, user: unknown): Promise<Json> {
  const r = await fetch(env.LLM_URL || 'https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(AI_MS),
    headers: { 'content-type': 'application/json', 'authorization': 'Bearer ' + env.LLM_KEY },
    body: JSON.stringify(chatBody(env.LLM_MODEL || 'gpt-4o-mini', true, system, user))
  });
  if (!r.ok) throw new Error('LLM ' + r.status);
  const { message } = await firstChoice(r);
  if (!isObj(message)) throw new Error('LLM sin respuesta');
  return modelJson(message.content);
}

export function askAI(env: Env, ai: AI, cat: Catalog, input: unknown): Promise<Json> {
  const system = systemPrompt(cat);
  if (ai.by === 'chatgpt') return askChatGPT(env, system, input);
  return ai.by === 'env' ? ask(env, system, input) : askProvider(ai.access, ai.model, system, input);
}
