// Piezas comunes de las respuestas: cabeceras, JSON, errores que se le dicen a quien pregunta y comparación de claves.
import { isText } from '../shared/guards.ts';

export const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
export const J = (o: unknown, s = 200, h: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...H, ...h } });
export const noContent = (): Response => new Response(null, { status: 204, headers: H });
export const notFound = (): Response => new Response('not found', { status: 404 });

// Corta una petición con una respuesta de error. La puerta (src/app/door.ts) la convierte en { error }.
export class Denied extends Error {
  status: number;
  extra: Record<string, unknown>;
  headers: Record<string, string>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
    this.headers = headers;
  }
}
export function deny(status: number, message: string, extra?: Record<string, unknown>, headers?: Record<string, string>): never {
  throw new Denied(status, message, extra, headers);
}

// Compara dos textos sin que el tiempo de respuesta revele cuántos caracteres coinciden: se comparan sus resúmenes, de igual longitud.
const digest = (s: string): Promise<ArrayBuffer> => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
export const same = async (a: unknown, b: unknown): Promise<boolean> =>
  isText(a) && isText(b) && crypto.subtle.timingSafeEqual(await digest(a), await digest(b));

// Solo https y un nombre de dominio público: ni direcciones IP, ni puertos, ni usuario y clave en la dirección.
export function publicUrl(x: unknown): x is string {
  if (!isText(x) || x.length > 1000) return false;
  try {
    const u = new URL(x);
    const named =
      /^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(u.hostname) && !/\.(local|localhost|internal|test|example|invalid)$/i.test(u.hostname);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && named;
  } catch {
    return false;
  }
}
