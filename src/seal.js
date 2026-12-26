// Cifrado AES-GCM de los secretos que se guardan en la base: los tokens de ChatGPT y la dirección del webhook de avisos.
export const b64u = buf =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

// Clave: el secreto opcional TOKEN_KEY (32 bytes en base64) o, si no existe, una derivada de ADMIN_TOKEN.
// Si cambias ADMIN_TOKEN sin TOKEN_KEY, hay que volver a conectar ChatGPT y a guardar el webhook.
async function key(env) {
  const raw = env.TOKEN_KEY
    ? Uint8Array.from(atob(env.TOKEN_KEY), c => c.charCodeAt(0))
    : new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('argoz-token-key|' + (env.ADMIN_TOKEN || 'local'))));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), new TextEncoder().encode(JSON.stringify(obj)));
  return b64u(iv) + '.' + b64u(ct);
}
export async function open(env, s) {
  const [iv, ct] = s.split('.').map(x => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(env), ct)));
}
