// Capturas: la imagen de un elemento que guarda quien revisa desde el panel de depuración.
import { readBody } from './body.js';
import { FP, SITE, H, same } from './http.js';
import { installSalt } from './seal.js';
import { hasOwner, sees } from './auth.js';
import { permits } from './routes.js';

const MAX_CAPTURE = 1000000; // una captura válida (imagen de hasta 820.000 caracteres más sus datos) cabe en 1 MB
// Permiso de captura: firma HMAC de sitio + huella + persona + vencimiento (1 h). Lo pide el dashboard y viaja en el enlace "Ver en el sitio".
async function capKey(env) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`cap|${await installSalt(env)}|${env.ADMIN_TOKEN || 'local'}`),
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
export async function capToken(env, site, fp, who = '', exp = Date.now() + 3600e3) {
  const e = [exp.toString(36), ...(who ? [who] : [])],
    signed = new TextEncoder().encode([site, fp, ...(who ? [who] : []), exp].join('|'));
  return [...e, b64u(await crypto.subtle.sign('HMAC', await capKey(env), signed)).slice(0, 32)].join('.');
}
async function capOk(env, site, fp, t) {
  const parts = String(t || '').split('.'),
    exp = parseInt(parts[0], 36),
    who = parts.length === 3 ? parts[1] : '';
  if (!(exp > Date.now()) || !(await same(await capToken(env, site, fp, who, exp), t))) return false;
  if (!who) return !(await hasOwner(env));
  // Quien lo pidió tiene que seguir pudiendo hacerlo ahora, no solo cuando abrió el enlace.
  const me = await env.DB.prepare('select id,role from users where id=? and disabled_at is null').bind(who).first();
  return !!me && permits(me.role, 'captoken', 'GET') && sees(env, me, site);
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
