// Capturas: la imagen de un elemento que guarda quien revisa desde el panel de depuración.
import { readBody } from './body.js';
import { FP, SITE, H, same } from './http.js';

const MAX_CAPTURE = 1000000; // una captura válida (imagen de hasta 820.000 caracteres más sus datos) cabe en 1 MB
// Permiso de captura: firma HMAC de sitio + huella + vencimiento (1 h). Lo pide el dashboard y viaja en el enlace "Ver en el sitio".
async function capKey(env) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('cap|' + (env.ADMIN_TOKEN || 'local')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
}
const b64u = b =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export async function capToken(env, site, fp, exp = Date.now() + 3600e3) {
  return (
    exp.toString(36) +
    '.' +
    b64u(await crypto.subtle.sign('HMAC', await capKey(env), new TextEncoder().encode(site + '|' + fp + '|' + exp))).slice(0, 32)
  );
}
async function capOk(env, site, fp, t) {
  const [e] = String(t || '').split('.'),
    exp = parseInt(e, 36);
  return exp > Date.now() && same(await capToken(env, site, fp, exp), t);
}
// Recibe la captura tomada desde el navegador de quien revisa (solo con permiso válido). Imagen JPEG, máx. ~600 KB.
export async function captureIn(req, env) {
  try {
    let text;
    try {
      text = await readBody(req, MAX_CAPTURE, MAX_CAPTURE);
    } catch (e) {
      return new Response('bad image', { status: 400, headers: H });
    } // demasiado grande para ser una captura
    const d = JSON.parse(text);
    if (!FP.test(d.fp || '') || !SITE.test(d.site || '') || !(await capOk(env, d.site, d.fp, d.t)))
      return new Response('forbidden', { status: 403, headers: H });
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(d.img || '');
    if (!m || m[1].length > 820000) return new Response('bad image', { status: 400, headers: H });
    const bin = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
    await env.CACHE.put('cap:' + d.site + ':' + d.fp, bin, { metadata: { t: Date.now() } });
    return new Response(null, { status: 204, headers: H });
  } catch (e) {
    return new Response('error', { status: 400, headers: H });
  }
}
