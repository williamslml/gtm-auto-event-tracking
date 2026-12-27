// Capturas: la imagen de un elemento que guarda quien revisa desde el panel de depuración, y el permiso para guardarla.
import { hasOwner, sees } from '../access/session.ts';
import type { Open, Panel } from '../app/door.ts';
import { readBody } from '../platform/body.ts';
import { one } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { deny, H, J, noContent, same } from '../platform/http.ts';
import { b64u, installSalt } from '../platform/seal.ts';
import { SITE, isFp } from '../shared/formats.ts';
import { isText, obj, shape } from '../shared/guards.ts';
import { atLeast, isRole, type Role } from '../shared/roles.ts';

export const CAPTURE_ROLE: Role = 'editor'; // se pide con GET, pero permite guardar una captura
const MAX_CAPTURE = 1000000; // una captura válida (imagen de hasta 820.000 caracteres más sus datos) cabe en 1 MB
const HOUR = 3600e3;
const captureKey = (site: string, fp: string): string => 'cap:' + site + ':' + fp;

// Permiso de captura: firma HMAC de sitio + huella + persona + vencimiento (1 h). Lo pide el dashboard y viaja en el enlace "Ver en el sitio".
const signKey = async (env: Env): Promise<CryptoKey> =>
  crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`cap|${await installSalt(env)}|${env.ADMIN_TOKEN || 'local'}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
async function permit(env: Env, site: string, fp: string, who: string, exp: number): Promise<string> {
  const person = who ? [who] : [],
    signed = new TextEncoder().encode([site, fp, ...person, exp].join('|'));
  return [exp.toString(36), ...person, b64u(await crypto.subtle.sign('HMAC', await signKey(env), signed)).slice(0, 32)].join('.');
}
async function permitted(env: Env, site: string, fp: string, t: unknown): Promise<boolean> {
  const parts = String(t || '').split('.'),
    exp = parseInt(parts[0] || '', 36),
    who = (parts.length === 3 && parts[1]) || '';
  if (!(exp > Date.now()) || !(await same(await permit(env, site, fp, who, exp), t))) return false;
  if (!who) return !(await hasOwner(env));
  // Quien lo pidió tiene que seguir pudiendo hacerlo ahora, no solo cuando abrió el enlace.
  const me = await one(
    env.DB.prepare('select id,role from users where id=? and disabled_at is null').bind(who),
    shape({ id: isText, role: isRole })
  );
  return !!me && atLeast(me.role, CAPTURE_ROLE) && sees(env, me, site);
}

const refuse = (status: number, text: string): Response => new Response(text, { status, headers: H });
// Recibe la captura tomada desde el navegador de quien revisa (solo con permiso válido). Imagen JPEG, máx. ~600 KB.
export async function saveCapture({ req, env }: Open): Promise<Response> {
  const text = await readBody(req, MAX_CAPTURE, MAX_CAPTURE).catch(() => null);
  if (text === null) return refuse(400, 'bad image'); // demasiado grande para ser una captura
  try {
    const d: unknown = JSON.parse(text);
    if (d === null) return refuse(400, 'error');
    const { site, fp, t, img } = obj(d);
    if (!isFp(fp) || !isText(site) || !SITE.test(site) || !(await permitted(env, site, fp, t))) return refuse(403, 'forbidden');
    const data = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(img || ''))?.[1];
    if (!data || data.length > 820000) return refuse(400, 'bad image');
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    await env.CACHE.put(captureKey(site, fp), bytes, { metadata: { t: Date.now() } });
    return noContent();
  } catch {
    return refuse(400, 'error');
  }
}

export async function askPermit({ env, query, site, me }: Panel): Promise<Response> {
  const fp = query.get('fp');
  if (!isFp(fp)) return deny(400, 'huella inválida');
  return J({ t: await permit(env, site.id, fp, me?.id || '', Date.now() + HOUR) });
}
export async function listCaptures({ env, site }: Panel): Promise<Response> {
  const { keys } = await env.CACHE.list({ prefix: captureKey(site.id, '') });
  return J(keys.map(k => k.name.split(':').pop()));
}
export async function readCapture({ env, query, site }: Panel): Promise<Response> {
  const image = await env.CACHE.get(captureKey(site.id, String(query.get('fp'))), 'arrayBuffer');
  if (!image) return deny(404, 'sin captura');
  return new Response(image, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
}
