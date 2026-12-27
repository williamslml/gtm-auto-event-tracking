// Avisos fuera del dashboard: un webhook opcional por sitio recibe un mensaje cuando un evento activo cae.
import { getState, putState } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { publicUrl } from '../platform/http.ts';
import { open, seal } from '../platform/seal.ts';
import { trace } from '../platform/trace.ts';
import { isNumber, isText, messageOf, obj, optNumber, optText, readJson, shape } from '../shared/guards.ts';
import { outName } from '../sites/config.ts';
import type { Site } from '../sites/data.ts';
import { siteHealth } from './health.ts';

const QUIET_MS = 864e5; // un evento que cae, vuelve y cae otra vez en menos de un día no avisa de nuevo
const MAX_LISTED = 10;
const hookKey = (id: string): string => 'hook:' + id,
  stateKey = (id: string): string => 'hookstate:' + id;

const isHook = shape({ url: isText, base: isText });
type Hook = { url: string; base: string };
// Lo ya avisado: cuándo cayó cada evento (sent), cuándo fue el último rediseño y el último error al enviar.
interface Sent {
  sent?: Record<string, number>;
  redesign?: number;
  error?: string;
}
async function loadSent(env: Env, id: string): Promise<Sent> {
  const s = obj(readJson(await getState(env, stateKey(id)))),
    sent = Object.entries(obj(s.sent)).filter((e): e is [string, number] => isNumber(e[1]));
  return { ...(s.sent ? { sent: Object.fromEntries(sent) } : {}), redesign: optNumber(s.redesign), error: optText(s.error) };
}
const saveSent = (env: Env, id: string, s: Sent): Promise<unknown> => putState(env, stateKey(id), JSON.stringify(s)).run();

export const validHook = publicUrl;
// La dirección es un secreto: se guarda cifrada y nunca vuelve al navegador, solo su dominio. base: el dashboard al que enlaza el aviso.
// by: quién la guardó. Cuando esa persona deja de ver el sitio, la dirección se borra (src/team/scope.ts).
export async function saveHook(env: Env, id: string, hook: Hook, by: string | null): Promise<void> {
  await removeHook(env, id);
  if (by) await putState(env, 'hookby:' + id, by).run();
  await putState(env, hookKey(id), await seal(env, hook)).run();
}
// Borra los avisos de los sitios que devuelve una consulta. Es una sentencia, para ir en el mismo lote que lo que cambia el acceso.
export const dropHooks = (env: Env, sites: string, ...b: unknown[]): D1PreparedStatement =>
  env.DB.prepare(
    `delete from ai_state where substr(k,1,instr(k,':')) in ('hook:','hookstate:','hookby:') and substr(k,instr(k,':')+1) in (${sites})`
  ).bind(...b);
export const removeHook = (env: Env, id: string): Promise<unknown> => dropHooks(env, '?', id).run();
async function loadHook(env: Env, id: string): Promise<Hook | null> {
  const saved = await getState(env, hookKey(id)),
    hook = saved ? await open(env, saved) : null;
  return isHook(hook) ? hook : null;
}
export async function hookStatus(env: Env, id: string): Promise<{ host: string | null; error: string | null }> {
  try {
    const hook = await loadHook(env, id);
    return { host: hook && new URL(hook.url).hostname, error: (hook && (await loadSent(env, id)).error) || null };
  } catch {
    return { host: null, error: 'La clave de cifrado cambió: vuelva a guardar la dirección.' };
  }
}

// Discord espera "content"; Slack y la mayoría, "text". El evento y la página vienen del sitio: no pueden mencionar a nadie ni disfrazar un enlace.
function payload(url: string, lines: string[], link: string): unknown {
  const text = lines.join('\n');
  if (/(^|\.)discord(app)?\.com$/.test(new URL(url).hostname))
    return { content: `${text.slice(0, 1700)}\n${link}`, allowed_mentions: { parse: [] } };
  return { text: `${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\n${link}` };
}
async function send(hook: Hook, id: string, lines: string[]): Promise<void> {
  const link = `Revisar: ${hook.base}/dashboard?site=${encodeURIComponent(id)}#events`;
  let r: Response;
  try {
    r = await fetch(hook.url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(10e3),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload(hook.url, lines, link))
    });
    await r.body?.cancel();
  } catch {
    throw new Error('no se pudo conectar con el servicio'); // sin el error original: puede llevar la dirección
  }
  if (!r.ok) throw new Error('el servicio respondió ' + r.status);
}

// Mensaje de prueba del dashboard. Sin webhook guardado devuelve false.
export async function testHook(env: Env, id: string): Promise<boolean> {
  const hook = await loadHook(env, id);
  if (!hook) return false;
  await send(hook, id, [`Argoz: mensaje de prueba de ${id}. Aquí llegará un aviso cuando un evento deje de funcionar.`]);
  const state = await loadSent(env, id);
  if (state.error) await saveSent(env, id, { ...state, error: undefined });
  return true;
}

// Lo ejecuta el cron. Avisa una vez por caída, y una sola vez si es un rediseño que afecta a muchos eventos.
export async function notify(env: Env, site: Site): Promise<void> {
  const hook = await loadHook(env, site.id);
  if (!hook) return;
  const { byFp, els, redesign } = await siteHealth(env.DB, site.id);
  const now = Date.now(),
    state = await loadSent(env, site.id),
    isDown = (fp: string): boolean => byFp[fp]?.state === 'caido',
    recent = (t: number | undefined): boolean => now - (t || 0) < QUIET_MS;
  const sent = Object.fromEntries(Object.entries(state.sent || {}).filter(([fp, t]) => isDown(fp) || recent(t)));
  const fresh = els.filter(e => isDown(e.fp) && !sent[e.fp]);
  const next: Sent = {
    sent: { ...sent, ...Object.fromEntries(fresh.map(e => [e.fp, now])) },
    redesign: redesign ? state.redesign || now : recent(state.redesign) ? state.redesign : undefined
  };
  if (redesign ? !state.redesign : fresh.length) {
    const lines = redesign
      ? [`Argoz: cayeron ${redesign} eventos a la vez en ${site.id}. Puede ser un rediseño del sitio.`]
      : [
          `Argoz: ${fresh.length === 1 ? 'cayó un evento' : `cayeron ${fresh.length} eventos`} en ${site.id}`,
          ...fresh
            .slice(0, MAX_LISTED)
            .map(e => `• ${outName(site.config, e.event || 'evento')} en ${(e.path || '/').slice(0, 100)}: ${byFp[e.fp]?.reason}`),
          ...(fresh.length > MAX_LISTED ? [`y ${fresh.length - MAX_LISTED} más`] : [])
        ];
    try {
      await send(hook, site.id, lines);
    } catch (e) {
      // Lo no avisado sigue pendiente: se reintenta en la siguiente pasada. El dashboard muestra el motivo.
      trace('webhook', site.id, e);
      if (state.error !== messageOf(e)) await saveSent(env, site.id, { ...state, error: messageOf(e) });
      return;
    }
  }
  if (JSON.stringify(next) !== JSON.stringify(state)) await saveSent(env, site.id, next);
}
