// "Sign in with ChatGPT": OAuth con PKCE, tokens cifrados en D1, renovación y llamadas a la Responses API.
// Docs: https://developers.openai.com/siwc/token-sharing-open-source
// OpenAI exige volver a http://127.0.0.1 (loopback). Como el Worker no puede escuchar ahí, el dashboard pide
// pegar la dirección a la que volvió el navegador (la página no carga, pero la URL trae el código).
import { chunks } from '../platform/body.ts';
import { delState, getState, putState } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { b64u, fromB64u, open, random, seal } from '../platform/seal.ts';
import { arr, isNumber, isObj, isText, messageOf, obj, optText, readJson, shape, type Json } from '../shared/guards.ts';
import { AI_MS, bodyOf, modelJson } from './answer.ts';

const AUTH = 'https://auth.openai.com/api/accounts/authorize';
const TOKEN = 'https://auth.openai.com/api/accounts/oauth/token';
const REVOKE = 'https://auth.openai.com/api/accounts/oauth/revoke';
const API = 'https://api.openai.com/v1';
const REDIRECT = 'http://127.0.0.1:1455/auth/callback';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const limit = (ms = 20e3): AbortSignal => AbortSignal.timeout(ms);
// Errores de renovación definitivos: hay que volver a conectar.
const DEAD = [
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused'
];

// Lo que devuelve OpenAI al entrar, tal como se guarda (cifrado: src/platform/seal.ts).
const isTokens = shape({
  access_token: isText,
  refresh_token: (x: unknown): x is string | undefined => x === undefined || isText(x),
  id_token: (x: unknown): x is string | undefined => x === undefined || isText(x),
  scope: isText,
  exp: isNumber
});
interface Tokens {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  scope: string;
  plan?: unknown;
  exp: number;
  email?: unknown;
  refreshed?: unknown;
}
async function loadTok(env: Env): Promise<Tokens | null> {
  const s = await getState(env, 'cg:tokens'),
    t = s ? await open(env, s) : null;
  return isTokens(t) ? t : null;
}
const saveTok = async (env: Env, t: Tokens): Promise<unknown> => putState(env, 'cg:tokens', await seal(env, t)).run();
const setError = (env: Env, message: string): Promise<unknown> => putState(env, 'cg:error', message).run();
// Datos del ID token. Llega directo de OpenAI por https: no hace falta comprobar su firma.
function claims(token: string | undefined): Json {
  try {
    return obj(readJson(new TextDecoder().decode(fromB64u(token?.split('.')[1] || ''))));
  } catch {
    return {};
  }
}
const form = (fields: Record<string, string>): RequestInit => ({
  method: 'POST',
  signal: limit(),
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields)
});

async function hostId(env: Env): Promise<string> {
  const known = await getState(env, 'cg:host');
  if (known) return known;
  const h = 'urn:uuid:' + crypto.randomUUID(); // estable por despliegue, sin datos del usuario
  await putState(env, 'cg:host', h).run();
  return h;
}

// 1) Genera la URL de autorización (PKCE + state + nonce) y guarda lo pendiente.
const isPending = shape({ verifier: isText, state: isText, nonce: isText, at: isNumber });
export async function start(env: Env): Promise<string> {
  const verifier = random(48),
    state = random(32),
    nonce = random(32);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const client = await getState(env, 'cg:client');
  const p = new URLSearchParams({
    response_type: 'code',
    client_id: client || 'dynamic_agent_client',
    redirect_uri: REDIRECT,
    scope: SCOPE,
    resource: API,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ext_agent_host_id: await hostId(env)
  });
  if (!client) p.set('agent_name_hint', 'Argoz'); // solo en el primer registro
  await putState(env, 'cg:pending', await seal(env, { verifier, state, nonce, at: Date.now() })).run();
  return AUTH + '?' + p.toString();
}

// 2) Recibe la dirección pegada, valida state y canjea el código por tokens.
const detail = (code: string, description: unknown): string => code + (description ? ' (' + String(description) + ')' : '');
export async function finish(env: Env, pasted: unknown): Promise<Status> {
  let u: URL;
  try {
    u = new URL(String(pasted).trim());
  } catch {
    throw new Error('La dirección pegada no es válida');
  }
  const q = u.searchParams,
    refused = q.get('error');
  if (refused) throw new Error('ChatGPT respondió: ' + detail(refused, q.get('error_description')));
  const saved = await getState(env, 'cg:pending');
  if (!saved) throw new Error('No hay una conexión en curso: pulse "Conectar con ChatGPT" de nuevo');
  const p = await open(env, saved);
  if (!isPending(p) || Date.now() - p.at > 15 * 60e3) throw new Error('La conexión caducó (15 min): vuelva a empezar');
  if (q.get('state') !== p.state) throw new Error('El parámetro state no coincide: vuelva a empezar');
  const code = q.get('code'),
    client = q.get('client_id') || (await getState(env, 'cg:client'));
  if (!code || !client) throw new Error('Falta el código o el client_id en la dirección pegada');
  const r = await fetch(
    TOKEN,
    form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client, code_verifier: p.verifier, resource: API })
  );
  const j = await bodyOf(r);
  if (!r.ok) throw new Error('Canje del código rechazado: ' + detail(String(j.error || r.status), j.error_description));
  const { nonce } = claims(optText(j.id_token));
  if (nonce && nonce !== p.nonce) throw new Error('El nonce del ID token no coincide');
  await putState(env, 'cg:client', client).run();
  await delState(env, 'cg:pending').run();
  const t = tokenSet(j);
  await saveTok(env, t);
  await delState(env, 'cg:error').run();
  if (!t.plan) await setError(env, 'Conectado, pero no se concedió el permiso de uso del plan (chatgpt.tokens.use.direct)');
  else await pickModel(env, t).catch((e: unknown) => setError(env, 'No se pudieron listar los modelos: ' + messageOf(e)));
  return status(env);
}

function tokenSet(j: Json, prev?: Tokens): Tokens {
  if (!isText(j.access_token)) throw new Error('OpenAI no devolvió el permiso');
  const id_token = optText(j.id_token) || prev?.id_token,
    scope = optText(j.scope) ?? prev?.scope ?? '';
  return {
    access_token: j.access_token,
    refresh_token: optText(j.refresh_token) || prev?.refresh_token,
    id_token,
    scope,
    plan: scope.split(' ').includes(PLAN_SCOPE),
    exp: Date.now() + (Number(j.expires_in) || 3600) * 1000,
    email: claims(id_token).email || prev?.email || null,
    refreshed: Date.now()
  };
}

// Renovación serializada: un solo proceso a la vez (bloqueo simple en D1 de 30 s).
async function refresh(env: Env, t: Tokens): Promise<Tokens> {
  const now = Date.now(),
    lock = await env.DB.prepare(
      "insert into ai_state(k,v) values('cg:lock',?) on conflict(k) do update set v=excluded.v where cast(ai_state.v as integer) < ?"
    )
      .bind(String(now), now - 30e3)
      .run();
  if (!lock.meta.changes) {
    // Otro proceso (p. ej. el cron) está renovando: se espera hasta 10 s a que deje un token válido en vez de fallar.
    for (let i = 0; i < 10; i++) {
      const again = await loadTok(env);
      if (again && again.exp > Date.now() + 60e3) return again;
      await new Promise(r => setTimeout(r, 1000));
    }
    throw new Error('Renovación en curso');
  }
  try {
    const client_id = (await getState(env, 'cg:client')) || '';
    const r = await fetch(TOKEN, form({ grant_type: 'refresh_token', client_id, refresh_token: t.refresh_token || '', resource: API }));
    const j = await bodyOf(r);
    if (!r.ok) {
      const code = String(j.error || j.code || r.status);
      if (DEAD.includes(code)) {
        await delState(env, 'cg:tokens').run();
        await setError(env, 'Sesión de ChatGPT caducada o revocada (' + code + '): vuelva a conectar');
      }
      throw new Error('Renovación rechazada: ' + code); // errores temporales: se conservan las credenciales
    }
    const next = tokenSet(j, t);
    await saveTok(env, next);
    return next;
  } finally {
    await delState(env, 'cg:lock').run();
  }
}

async function fresh(env: Env): Promise<Tokens | null> {
  const t = await loadTok(env);
  if (!t) return null;
  return t.exp - Date.now() < 5 * 60e3 ? refresh(env, t) : t;
}

// Mantiene viva la sesión aunque no haya clasificaciones (el refresh token dura 30 días).
export async function keepAlive(env: Env): Promise<void> {
  try {
    const t = await loadTok(env);
    if (t && Date.now() - (Number(t.refreshed) || 0) > 7 * 864e5) await refresh(env, t);
  } catch {
    /* se reintenta en el siguiente cron */
  }
}

// ---- Modelos ----
interface ChatModel {
  slug: string;
  name: string;
}
const isModel = shape({ slug: isText, name: isText });
const savedModels = async (env: Env): Promise<ChatModel[]> => arr(readJson(await getState(env, 'cg:models'))).filter(isModel);

async function pickModel(env: Env, t: Tokens): Promise<void> {
  const r = await fetch(API + '/models', { signal: limit(), headers: { authorization: 'Bearer ' + t.access_token } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = obj(await r.json()),
    all = arr(j.models || j.data)
      .filter(isObj)
      .filter(m => !m.visibility || m.visibility === 'list')
      .map(m => ({ slug: String(m.slug || m.id || ''), name: String(m.display_name || m.slug || m.id || '') }))
      .filter(m => m.slug);
  // MODEL_FAMILY (wrangler.toml) limita los modelos permitidos, p. ej. "luna". Si ninguno coincide, se usan todos.
  const fam = (env.MODEL_FAMILY || '').toLowerCase(),
    only = fam ? all.filter(m => m.slug.toLowerCase().includes(fam)) : all,
    list = only.length ? only : all;
  await putState(env, 'cg:models', JSON.stringify(list)).run();
  const cur = await getState(env, 'cg:model');
  if (list[0] && !list.some(m => m.slug === cur)) await putState(env, 'cg:model', list[0].slug).run(); // el primero de la lista es el más reciente
}

export async function setModel(env: Env, slug: unknown): Promise<void> {
  const model = (await savedModels(env)).find(m => m.slug === slug);
  if (!model) throw new Error('Modelo no disponible para esta cuenta');
  await putState(env, 'cg:model', model.slug).run();
}

// Vuelve a pedir la lista de modelos (aplica MODEL_FAMILY sin reconectar).
export async function refreshModels(env: Env): Promise<Status> {
  const t = await fresh(env);
  if (t) await pickModel(env, t);
  return status(env);
}

export interface Status {
  connected: boolean;
  plan: boolean;
  email: string | null;
  expires: number | null;
  model: string | null;
  models: ChatModel[];
  paused_until: number | null;
  error: string | null;
  pending: boolean;
}
export async function status(env: Env): Promise<Status> {
  const t = await loadTok(env).catch(() => null);
  return {
    connected: !!t,
    plan: !!t?.plan,
    email: optText(t?.email) || null,
    expires: t?.exp || null,
    model: await getState(env, 'cg:model'),
    models: await savedModels(env),
    paused_until: Number(await getState(env, 'cg:paused')) || null,
    error: await getState(env, 'cg:error'),
    pending: !!(await getState(env, 'cg:pending'))
  };
}

export async function disconnect(env: Env): Promise<Status> {
  const t = await loadTok(env).catch(() => null),
    client = await getState(env, 'cg:client');
  if (t?.refresh_token && client)
    await fetch(REVOKE, form({ token: t.refresh_token, token_type_hint: 'refresh_token', client_id: client })).catch(() => null);
  for (const k of ['cg:tokens', 'cg:pending', 'cg:error', 'cg:paused', 'cg:models', 'cg:model']) await delState(env, k).run();
  return status(env); // se conservan cg:client y cg:host para volver a conectar con el mismo registro
}

export async function ready(env: Env): Promise<boolean> {
  if (!(await getState(env, 'cg:tokens'))) return false;
  return (Number(await getState(env, 'cg:paused')) || 0) < Date.now();
}

// ---- Llamada a la Responses API (store:false, stream:true) ----
const pause = (env: Env, ms: number): Promise<unknown> => putState(env, 'cg:paused', String(Date.now() + ms)).run();
export async function askChatGPT(env: Env, system: string, user: unknown): Promise<Json> {
  const t = await fresh(env);
  if (!t) throw new Error('ChatGPT no conectado');
  if (!t.plan) throw new Error('Falta el permiso de uso del plan: vuelva a conectar y acéptelo');
  const model = await getState(env, 'cg:model');
  if (!model) throw new Error('No hay modelo elegido');
  const body = JSON.stringify({
    model,
    instructions: system,
    input: [{ role: 'user', content: JSON.stringify(user) }],
    store: false,
    stream: true
  });
  const send = (token: string): Promise<Response> =>
    fetch(API + '/responses', {
      method: 'POST',
      signal: limit(AI_MS),
      headers: { 'authorization': 'Bearer ' + token, 'content-type': 'application/json' },
      body
    });
  let r = await send(t.access_token);
  if (r.status === 401) r = await send((await refresh(env, t)).access_token);
  if (!r.ok) {
    const j = await bodyOf(r),
      code = String(obj(j.error).code || j.detail || r.status);
    if (r.status === 429) await pause(env, 60 * 60e3); // límite del plan: pausa 1 h
    if (code === 'subscription_sharing_user_not_eligible') await pause(env, 24 * 3600e3);
    const hint = r.status === 429 ? ' · límite del plan alcanzado, se reintenta en 1 h (ver chatgpt.com/settings/usage)' : '';
    await setError(env, 'ChatGPT ' + r.status + ': ' + code + hint);
    throw new Error('ChatGPT ' + r.status + ' ' + code);
  }
  const text = await readStream(r);
  await delState(env, 'cg:error').run();
  return modelJson(text);
}

// Lee el stream SSE: solo response.completed cuenta como éxito.
async function readStream(r: Response): Promise<string> {
  if (!r.body) throw new Error('ChatGPT respondió sin contenido');
  const dec = new TextDecoder();
  let buf = '',
    text = '',
    done = false;
  for await (const part of chunks(r.body)) {
    buf += dec.decode(part, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const data = buf
        .slice(0, i)
        .split('\n')
        .filter(l => l.startsWith('data:'))
        .map(l => l.slice(5).trim())
        .join('\n');
      buf = buf.slice(i + 2);
      const ev = readJson(data);
      if (!isObj(ev)) continue; // vacío o [DONE]
      if (ev.type === 'response.output_text.delta') text += optText(ev.delta) || '';
      else if (ev.type === 'response.completed') done = true;
      else if (ev.type === 'response.failed' || ev.type === 'error')
        throw new Error('ChatGPT falló: ' + String(obj(obj(ev.response).error).code || obj(ev.error).code || ev.code || 'error'));
      else if (ev.type === 'response.incomplete') throw new Error('Respuesta incompleta de ChatGPT');
    }
  }
  if (!done) throw new Error('El stream de ChatGPT se cortó antes de completarse');
  return text;
}
