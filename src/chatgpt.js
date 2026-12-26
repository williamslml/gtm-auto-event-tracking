// "Sign in with ChatGPT": OAuth con PKCE, tokens cifrados en D1, renovación y llamadas a la Responses API.
// Docs: https://developers.openai.com/siwc/token-sharing-open-source
// OpenAI exige volver a http://127.0.0.1 (loopback). Como el Worker no puede escuchar ahí, el dashboard pide
// pegar la dirección a la que volvió el navegador (la página no carga, pero la URL trae el código).
const AUTH = 'https://auth.openai.com/api/accounts/authorize';
const TOKEN = 'https://auth.openai.com/api/accounts/oauth/token';
const REVOKE = 'https://auth.openai.com/api/accounts/oauth/revoke';
const API = 'https://api.openai.com/v1';
const REDIRECT = 'http://127.0.0.1:1455/auth/callback';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
export const AI_MS = 90e3; // tiempo máximo de una respuesta de la IA (incluye leer el stream)
const limit = (ms = 20e3) => AbortSignal.timeout(ms);
// Errores de renovación definitivos: hay que volver a conectar.
const DEAD = [
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused'
];

const b64u = buf =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const rand = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const get = async (env, k) => (await env.DB.prepare('select v from ai_state where k=?').bind(k).first())?.v ?? null;
const put = (env, k, v) => env.DB.prepare('insert or replace into ai_state(k,v) values(?,?)').bind(k, v).run();
const del = (env, k) => env.DB.prepare('delete from ai_state where k=?').bind(k).run();

// ---- cifrado AES-GCM de los tokens de ChatGPT ----
// Clave: el secreto opcional TOKEN_KEY (32 bytes en base64) o, si no existe, una derivada de ADMIN_TOKEN.
// Si cambias ADMIN_TOKEN sin TOKEN_KEY, solo hay que volver a conectar ChatGPT.
async function key(env) {
  const raw = env.TOKEN_KEY
    ? Uint8Array.from(atob(env.TOKEN_KEY), c => c.charCodeAt(0))
    : new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('argoz-token-key|' + (env.ADMIN_TOKEN || 'local'))));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), new TextEncoder().encode(JSON.stringify(obj)));
  return b64u(iv) + '.' + b64u(ct);
}
async function open(env, s) {
  const [iv, ct] = s.split('.').map(x => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(env), ct)));
}
const loadTok = async env => {
  const s = await get(env, 'cg:tokens');
  return s ? open(env, s) : null;
};
const saveTok = async (env, t) => put(env, 'cg:tokens', await seal(env, t));
const jwt = t => {
  try {
    return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return {};
  }
};

async function hostId(env) {
  let h = await get(env, 'cg:host');
  if (!h) {
    h = 'urn:uuid:' + crypto.randomUUID();
    await put(env, 'cg:host', h);
  } // estable por despliegue, sin datos del usuario
  return h;
}

// 1) Genera la URL de autorización (PKCE + state + nonce) y guarda lo pendiente.
export async function start(env) {
  const verifier = rand(48),
    state = rand(),
    nonce = rand();
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const client = await get(env, 'cg:client');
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
  await put(env, 'cg:pending', await seal(env, { verifier, state, nonce, at: Date.now() }));
  return AUTH + '?' + p;
}

// 2) Recibe la dirección pegada, valida state y canjea el código por tokens.
export async function finish(env, pasted) {
  let u;
  try {
    u = new URL(String(pasted).trim());
  } catch {
    throw new Error('La dirección pegada no es válida');
  }
  const q = u.searchParams;
  if (q.get('error'))
    throw new Error('ChatGPT respondió: ' + q.get('error') + (q.get('error_description') ? ' (' + q.get('error_description') + ')' : ''));
  const pend = await get(env, 'cg:pending');
  if (!pend) throw new Error('No hay una conexión en curso: pulsa "Conectar con ChatGPT" de nuevo');
  const p = await open(env, pend);
  if (Date.now() - p.at > 15 * 60e3) throw new Error('La conexión caducó (15 min): vuelve a empezar');
  if (q.get('state') !== p.state) throw new Error('El parámetro state no coincide: vuelve a empezar');
  const code = q.get('code'),
    client = q.get('client_id') || (await get(env, 'cg:client'));
  if (!code || !client) throw new Error('Falta el código o el client_id en la dirección pegada');
  const r = await fetch(TOKEN, {
    method: 'POST',
    signal: limit(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: client,
      code_verifier: p.verifier,
      resource: API
    })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok)
    throw new Error('Canje del código rechazado: ' + (j.error || r.status) + (j.error_description ? ' (' + j.error_description + ')' : ''));
  if (jwt(j.id_token).nonce && jwt(j.id_token).nonce !== p.nonce) throw new Error('El nonce del ID token no coincide');
  await put(env, 'cg:client', client);
  await del(env, 'cg:pending');
  const t = tokenSet(j);
  await saveTok(env, t);
  await del(env, 'cg:error');
  if (!t.plan) await put(env, 'cg:error', 'Conectado, pero no se concedió el permiso de uso del plan (chatgpt.tokens.use.direct)');
  else await pickModel(env, t).catch(e => put(env, 'cg:error', 'No pude listar modelos: ' + e.message));
  return status(env);
}

function tokenSet(j, prev = {}) {
  const id = jwt(j.id_token || prev.id_token || '');
  const scope = j.scope ?? prev.scope ?? '';
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token || prev.refresh_token,
    id_token: j.id_token || prev.id_token,
    scope,
    plan: scope.split(' ').includes(PLAN_SCOPE),
    exp: Date.now() + (j.expires_in || 3600) * 1000,
    email: id.email || prev.email || null,
    refreshed: Date.now()
  };
}

// Renovación serializada: un solo proceso a la vez (bloqueo simple en D1 de 30 s).
async function refresh(env, t) {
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
    const r = await fetch(TOKEN, {
      method: 'POST',
      signal: limit(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: await get(env, 'cg:client'),
        refresh_token: t.refresh_token,
        resource: API
      })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = j.error || j.code || String(r.status);
      if (DEAD.includes(code)) {
        await del(env, 'cg:tokens');
        await put(env, 'cg:error', 'Sesión de ChatGPT caducada o revocada (' + code + '): vuelve a conectar');
      }
      throw new Error('Renovación rechazada: ' + code); // errores temporales: se conservan las credenciales
    }
    const nt = tokenSet(j, t);
    await saveTok(env, nt);
    return nt;
  } finally {
    await del(env, 'cg:lock');
  }
}

async function fresh(env) {
  const t = await loadTok(env);
  if (!t) return null;
  return t.exp - Date.now() < 5 * 60e3 ? refresh(env, t) : t;
}

// Mantiene viva la sesión aunque no haya clasificaciones (el refresh token dura 30 días).
export async function keepAlive(env) {
  try {
    const t = await loadTok(env);
    if (t && Date.now() - (t.refreshed || 0) > 7 * 864e5) await refresh(env, t);
  } catch (e) {
    /* se reintenta en el siguiente cron */
  }
}

async function pickModel(env, t) {
  const r = await fetch(API + '/models', { signal: limit(), headers: { authorization: 'Bearer ' + t.access_token } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(),
    all = (j.models || j.data || [])
      .filter(m => !m.visibility || m.visibility === 'list')
      .map(m => ({ slug: m.slug || m.id, name: m.display_name || m.slug || m.id }));
  // MODEL_FAMILY (wrangler.toml) limita los modelos permitidos, p. ej. "luna". Si ninguno coincide, se usan todos.
  const fam = (env.MODEL_FAMILY || '').toLowerCase(),
    only = fam ? all.filter(m => m.slug.toLowerCase().includes(fam)) : all,
    list = only.length ? only : all;
  await put(env, 'cg:models', JSON.stringify(list));
  const cur = await get(env, 'cg:model');
  if (list[0] && !list.some(m => m.slug === cur)) await put(env, 'cg:model', list[0].slug); // el primero de la lista es el más reciente
}

export async function setModel(env, slug) {
  const list = JSON.parse((await get(env, 'cg:models')) || '[]');
  if (!list.some(m => m.slug === slug)) throw new Error('Modelo no disponible para esta cuenta');
  await put(env, 'cg:model', slug);
}

// Vuelve a pedir la lista de modelos (aplica MODEL_FAMILY sin reconectar).
export async function refreshModels(env) {
  const t = await fresh(env);
  if (t) await pickModel(env, t);
  return status(env);
}

export async function status(env) {
  const t = await loadTok(env).catch(() => null);
  return {
    connected: !!t,
    plan: !!t?.plan,
    email: t?.email || null,
    expires: t?.exp || null,
    model: await get(env, 'cg:model'),
    models: JSON.parse((await get(env, 'cg:models')) || '[]'),
    paused_until: +(await get(env, 'cg:paused')) || null,
    error: await get(env, 'cg:error'),
    pending: !!(await get(env, 'cg:pending'))
  };
}

export async function disconnect(env) {
  const t = await loadTok(env).catch(() => null),
    client = await get(env, 'cg:client');
  if (t?.refresh_token && client)
    await fetch(REVOKE, {
      method: 'POST',
      signal: limit(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: t.refresh_token, token_type_hint: 'refresh_token', client_id: client })
    }).catch(() => {});
  for (const k of ['cg:tokens', 'cg:pending', 'cg:error', 'cg:paused', 'cg:models', 'cg:model']) await del(env, k);
  return status(env); // se conservan cg:client y cg:host para volver a conectar con el mismo registro
}

export async function ready(env) {
  if (!(await get(env, 'cg:tokens'))) return false;
  const paused = +(await get(env, 'cg:paused')) || 0;
  return paused < Date.now();
}

// Llamada a la Responses API (store:false, stream:true). Devuelve el JSON que escribe el modelo.
export async function askChatGPT(env, system, user) {
  let t = await fresh(env);
  if (!t) throw new Error('ChatGPT no conectado');
  if (!t.plan) throw new Error('Falta el permiso de uso del plan: vuelve a conectar y acéptalo');
  const model = await get(env, 'cg:model');
  if (!model) throw new Error('No hay modelo elegido');
  const body = JSON.stringify({
    model,
    instructions: system,
    input: [{ role: 'user', content: JSON.stringify(user) }],
    store: false,
    stream: true
  });
  let r = await fetch(API + '/responses', {
    method: 'POST',
    signal: limit(AI_MS),
    headers: { authorization: 'Bearer ' + t.access_token, 'content-type': 'application/json' },
    body
  });
  if (r.status === 401) {
    t = await refresh(env, t);
    r = await fetch(API + '/responses', {
      method: 'POST',
      signal: limit(AI_MS),
      headers: { authorization: 'Bearer ' + t.access_token, 'content-type': 'application/json' },
      body
    });
  }
  if (!r.ok) {
    const j = await r.json().catch(() => ({})),
      code = j.error?.code || j.detail || String(r.status);
    if (r.status === 429) await put(env, 'cg:paused', String(Date.now() + 60 * 60e3)); // límite del plan: pausa 1 h
    if (code === 'subscription_sharing_user_not_eligible') await put(env, 'cg:paused', String(Date.now() + 24 * 3600e3));
    await put(
      env,
      'cg:error',
      'ChatGPT ' +
        r.status +
        ': ' +
        code +
        (r.status === 429 ? ' · límite del plan alcanzado, se reintenta en 1 h (ver chatgpt.com/settings/usage)' : '')
    );
    throw new Error('ChatGPT ' + r.status + ' ' + code);
  }
  const text = await readStream(r);
  await del(env, 'cg:error');
  return modelJson(text);
}

// JSON que escribe el modelo. Si no sirve, el error lleva bad: falla ese elemento, no el proveedor.
export function modelJson(text) {
  try {
    return JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]);
  } catch {
    throw Object.assign(new Error('El modelo no devolvió JSON'), { bad: true });
  }
}

// Lee el stream SSE: solo response.completed cuenta como éxito.
async function readStream(r) {
  const rd = r.body.getReader(),
    dec = new TextDecoder();
  let buf = '',
    text = '',
    done = false;
  for (;;) {
    const { value, done: end } = await rd.read();
    if (end) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = chunk
        .split('\n')
        .filter(l => l.startsWith('data:'))
        .map(l => l.slice(5).trim())
        .join('\n');
      if (!data || data === '[DONE]') continue;
      let ev;
      try {
        ev = JSON.parse(data);
      } catch {
        continue;
      }
      if (ev.type === 'response.output_text.delta') text += ev.delta || '';
      else if (ev.type === 'response.completed') done = true;
      else if (ev.type === 'response.failed' || ev.type === 'error')
        throw new Error('ChatGPT falló: ' + (ev.response?.error?.code || ev.error?.code || ev.code || 'error'));
      else if (ev.type === 'response.incomplete') throw new Error('Respuesta incompleta de ChatGPT');
    }
  }
  if (!done) throw new Error('El stream de ChatGPT se cortó antes de completarse');
  return text;
}
