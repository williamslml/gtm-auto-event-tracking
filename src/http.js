// Piezas comunes de las rutas: cabeceras, respuestas JSON, formatos que se validan y comparación de claves.
export const FP = /^[a-z0-9]{1,16}$/; // huellas generadas por argoz.js (hash en base 36)
export const SITE = /^[\w-]{1,64}$/; // id de un sitio nuevo
export const ORIGIN = /^https?:\/\/[\w.-]+(:\d+)?$/;
export const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
export const J = (o, s = 200, h = {}) =>
  new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...H, ...h } });
export const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
export const arr = x => (Array.isArray(x) ? x : []);
// Compara dos textos sin que el tiempo de respuesta revele cuántos caracteres coinciden: se comparan sus resúmenes, de igual longitud.
const digest = s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
export const same = async (a, b) =>
  typeof a === 'string' && typeof b === 'string' && crypto.subtle.timingSafeEqual(await digest(a), await digest(b));
