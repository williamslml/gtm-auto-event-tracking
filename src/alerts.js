// Avisos fuera del dashboard: un webhook opcional por sitio recibe un mensaje cuando un evento activo cae.
import { readJson, trace } from './pages.js';
import { outName } from './sites.js';
import { publicUrl } from './http.js';
import { siteHealth } from './health.js';
import { seal, open } from './seal.js';

const QUIET_MS = 864e5; // un evento que cae, vuelve y cae otra vez en menos de un día no avisa de nuevo
const MAX_LISTED = 10;
const hookKey = id => 'hook:' + id,
  stateKey = id => 'hookstate:' + id;

const read = async (env, k) => (await env.DB.prepare('select v from ai_state where k=?').bind(k).first())?.v;
const write = (env, k, v) => env.DB.prepare('insert or replace into ai_state(k,v) values(?,?)').bind(k, v).run();
const loadState = async (env, id) => readJson(await read(env, stateKey(id)), {});

export const validHook = publicUrl;
// La dirección es un secreto: se guarda cifrada y nunca vuelve al navegador, solo su dominio. base: el dashboard al que enlaza el aviso.
// by: quién la guardó. Cuando esa persona deja de ver el sitio, la dirección se borra (src/team.js).
export const saveHook = async (env, id, url, base, by) => {
  await removeHook(env, id);
  if (by) await write(env, 'hookby:' + id, by);
  await write(env, hookKey(id), await seal(env, { url, base }));
};
// Borra los avisos de los sitios que devuelve una consulta. Es una sentencia, para ir en el mismo lote que lo que cambia el acceso.
export const dropHooks = (env, sites, ...b) =>
  env.DB.prepare(
    `delete from ai_state where substr(k,1,instr(k,':')) in ('hook:','hookstate:','hookby:') and substr(k,instr(k,':')+1) in (${sites})`
  ).bind(...b);
export const removeHook = (env, id) => dropHooks(env, '?', id).run();
const loadHook = async (env, id) => {
  const saved = await read(env, hookKey(id));
  return saved ? open(env, saved) : null;
};
export async function hookStatus(env, id) {
  try {
    const hook = await loadHook(env, id);
    return { host: hook && new URL(hook.url).hostname, error: (hook && (await loadState(env, id)).error) || null };
  } catch {
    return { host: null, error: 'La clave de cifrado cambió: vuelve a guardar la dirección.' };
  }
}

// Discord espera "content"; Slack y la mayoría, "text". El evento y la página vienen del sitio: no pueden mencionar a nadie ni disfrazar un enlace.
function payload(url, lines, link) {
  const text = lines.join('\n');
  if (/(^|\.)discord(app)?\.com$/.test(new URL(url).hostname))
    return { content: `${text.slice(0, 1700)}\n${link}`, allowed_mentions: { parse: [] } };
  return { text: `${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\n${link}` };
}
async function send(hook, id, lines) {
  const link = `Revisar: ${hook.base}/dashboard?site=${encodeURIComponent(id)}#events`;
  let r;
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
export async function testHook(env, id) {
  const hook = await loadHook(env, id);
  if (!hook) return false;
  await send(hook, id, [`Argoz: mensaje de prueba de ${id}. Aquí llegará un aviso cuando un evento deje de funcionar.`]);
  const state = await loadState(env, id);
  if (state.error) await write(env, stateKey(id), JSON.stringify({ ...state, error: undefined }));
  return true;
}

// Lo ejecuta el cron. Avisa una vez por caída, y una sola vez si es un rediseño que afecta a muchos eventos.
export async function notify(env, site) {
  const hook = await loadHook(env, site.id);
  if (!hook) return;
  const { byFp, els, redesign } = await siteHealth(env.DB, site.id);
  const now = Date.now(),
    state = await loadState(env, site.id),
    isDown = fp => byFp[fp]?.state === 'caido',
    recent = t => now - (t || 0) < QUIET_MS;
  const sent = Object.fromEntries(Object.entries(state.sent || {}).filter(([fp, t]) => isDown(fp) || recent(t)));
  const fresh = els.filter(e => isDown(e.fp) && !sent[e.fp]);
  const next = {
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
            .map(e => `• ${outName(site.config, e.event || 'evento')} en ${String(e.path || '/').slice(0, 100)}: ${byFp[e.fp].reason}`),
          ...(fresh.length > MAX_LISTED ? [`y ${fresh.length - MAX_LISTED} más`] : [])
        ];
    try {
      await send(hook, site.id, lines);
    } catch (e) {
      // Lo no avisado sigue pendiente: se reintenta en la siguiente pasada. El dashboard muestra el motivo.
      trace('webhook', site.id, e);
      if (state.error !== e.message) await write(env, stateKey(site.id), JSON.stringify({ ...state, error: e.message }));
      return;
    }
  }
  const saved = JSON.stringify(next);
  if (saved !== JSON.stringify({ ...state })) await write(env, stateKey(site.id), saved);
}
