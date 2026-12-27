// Cifrado AES-GCM de los secretos que se guardan en la base: los tokens de ChatGPT y la dirección del webhook de avisos.
import { getState } from './db.ts';
import type { Env } from './env.ts';

export type Keys = Pick<Env, 'TOKEN_KEY' | 'ADMIN_TOKEN'>;
export const b64u = (buf: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const fromB64u = (x: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const random = (n: number): string => b64u(crypto.getRandomValues(new Uint8Array(n)));

// Clave: el secreto opcional TOKEN_KEY (32 bytes en base64) o, si no existe, una derivada de ADMIN_TOKEN.
// Si cambias ADMIN_TOKEN sin TOKEN_KEY, hay que volver a conectar ChatGPT y a guardar el webhook.
async function key(env: Keys): Promise<CryptoKey> {
  const raw = env.TOKEN_KEY
    ? Uint8Array.from(atob(env.TOKEN_KEY), c => c.charCodeAt(0))
    : new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('argoz-token-key|' + (env.ADMIN_TOKEN || 'local'))));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(env: Keys, obj: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), new TextEncoder().encode(JSON.stringify(obj)));
  return b64u(iv) + '.' + b64u(ct);
}
export async function open(env: Keys, s: string): Promise<unknown> {
  const [iv, ct] = s.split('.').map(fromB64u);
  if (!iv || !ct) throw new Error('dato cifrado sin formato');
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(env), ct)));
}
// Valor al azar de la instalación. Se mezcla con ADMIN_TOKEN en lo que se entrega fuera (el reto de entrada y el permiso de captura):
// así, con uno de ellos en la mano no se puede probar claves hasta dar con la de la instalación.
let salt: string | null = null;
export async function installSalt(env: Env): Promise<string | null> {
  salt ||= await getState(env, 'auth:salt');
  if (!salt) {
    await env.DB.prepare("insert or ignore into ai_state(k,v) values('auth:salt',?)").bind(random(32)).run();
    salt = await getState(env, 'auth:salt');
  }
  return salt;
}
