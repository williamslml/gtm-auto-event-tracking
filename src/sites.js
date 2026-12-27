// Sitios: configuración por defecto, lectura (y alta) de un sitio y nombres de salida de sus eventos.
import { readJson } from './pages.js';
import { SITE, isObj } from './http.js';

export const DEF = {
  // Plantilla de salida del sitio (docs/specs/argoz/spec.md, 10.3). Cambia las claves por las de tu estándar.
  template: {
    standard: { event: 'atm_event', event_name: '{{event}}', event_data: '{{params}}' },
    custom: { event: 'atm_event', event_name: '{{event}}', event_data: '{{params}}' },
    ecommerce: { event: 'atm_ecommerce', event_name: '{{event}}', ecommerce: '{{ecommerce}}' }
  },
  clear_after: ['event_data', 'ecommerce'],
  prefix: '',
  suffix: '',
  case: 'snake',
  names: {},
  source: 'argoz',
  pages: [], // reglas por página: [{pattern, priority, watch, ignore}]
  origins: [], // orígenes permitidos para /collect; vacío = cualquiera
  auto_approve: false,
  auto_threshold: 0.9,
  saturation_samples: 30,
  max_event_names: 150
};
// Un sitio nuevo solo se crea con un id válido; los que ya existen siguen valiendo con el id que tengan. Sin sitio devuelve null.
export async function getSite(env, id, create = true) {
  if (typeof id !== 'string') return null;
  const get = () => env.DB.prepare('select * from sites where id=?').bind(id).first();
  let r = await get();
  if (!r && create && SITE.test(id)) {
    await env.DB.prepare('insert into sites(id,name,config) values(?,?,?) on conflict(id) do nothing')
      .bind(id, id, JSON.stringify(DEF))
      .run();
    r = await get();
  }
  const saved = readJson(r?.config); // una configuración dañada no deja al sitio sin responder: valen los valores por defecto
  return r && { id, client: r.client_id ?? null, config: { ...structuredClone(DEF), ...(isObj(saved) ? saved : {}) } };
}

// Qué hacer con un evento que el sitio ya envía. dedupe_site es el ajuste anterior: apagado equivale a replace.
export const policy = cfg => cfg.duplicate_policy || (cfg.dedupe_site === false ? 'replace' : 'skip');

export function outName(cfg, e) {
  if (cfg.names && cfg.names[e]) return cfg.names[e];
  let n = e;
  if (cfg.case === 'camel') n = n.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
  else if (cfg.case === 'kebab') n = n.replace(/_/g, '-');
  return (cfg.prefix || '') + n + (cfg.suffix || '');
}
