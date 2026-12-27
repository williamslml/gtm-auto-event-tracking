// Configuración de un sitio: valores por defecto, qué se acepta en cada clave y nombres de salida de sus eventos.
import { validateCustom } from '../catalog/catalog.ts';
import { ORIGIN } from '../shared/formats.ts';
import { isObj, isText, obj, optText, texts, arr, type Json } from '../shared/guards.ts';
import { isPageRule, type PageRule } from '../shared/page-rules.ts';

export type Duplicates = 'skip' | 'adopt' | 'replace';
export interface SiteConfig extends Json {
  template: Json;
  clear_after: string[];
  prefix: string;
  suffix: string;
  case: string;
  names: Record<string, string>;
  pages: PageRule[];
  origins: string[];
  auto_threshold: number;
  saturation_samples: number;
  max_event_names: number;
  test_origins?: string[];
  templates?: string[];
  allowed_frame_origins?: string[];
  currency?: string | null;
  catalog?: Json;
}

const DEF = {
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
export const DEFAULTS = JSON.stringify(DEF);

// Lo guardado sobre los valores por defecto. Una clave dañada no deja al sitio sin responder: se lee lo que sirva de ella.
export function readConfig(saved: unknown): SiteConfig {
  const c: Json = { ...structuredClone(DEF), ...obj(saved) },
    list = (x: unknown): string[] | undefined => (Array.isArray(x) ? texts(x) : undefined),
    number = (x: unknown, or: number): number =>
      typeof x === 'number' ? x : isText(x) && x.trim() && Number.isFinite(Number(x)) ? Number(x) : or; // hay sitios antiguos que lo guardaron como texto
  return {
    ...c,
    template: isObj(c.template) ? c.template : structuredClone(DEF.template),
    clear_after: list(c.clear_after) || [],
    prefix: optText(c.prefix) || '',
    suffix: optText(c.suffix) || '',
    case: optText(c.case) || 'snake',
    names: Object.fromEntries(Object.entries(obj(c.names)).filter((e): e is [string, string] => isText(e[1]))),
    pages: arr(c.pages).filter(isPageRule),
    origins: list(c.origins) || [],
    auto_threshold: number(c.auto_threshold, DEF.auto_threshold),
    saturation_samples: number(c.saturation_samples, DEF.saturation_samples),
    max_event_names: number(c.max_event_names, DEF.max_event_names),
    test_origins: list(c.test_origins),
    templates: list(c.templates),
    allowed_frame_origins: list(c.allowed_frame_origins),
    currency: c.currency === null ? null : optText(c.currency),
    catalog: isObj(c.catalog) ? c.catalog : undefined
  };
}

// Qué se acepta en cada clave de la configuración. Lo que no está aquí se ignora.
const strs = (x: unknown): x is string[] => Array.isArray(x) && x.every(isText),
  bool = (x: unknown): boolean => typeof x === 'boolean',
  text = (x: unknown): boolean => isText(x) && x.length <= 40,
  whole = (x: unknown): boolean => Number.isInteger(x) && Number(x) >= 0;
const ACCEPTED: Record<string, (x: unknown) => boolean> = {
  template: t => isObj(t) && isObj(t.custom) && Object.values(t).every(isObj),
  clear_after: strs,
  prefix: text,
  suffix: text,
  case: x => x === 'snake' || x === 'camel' || x === 'kebab',
  names: x => isObj(x) && Object.values(x).every(isText),
  source: x => x === null || text(x),
  pages: x => Array.isArray(x) && x.every(isPageRule),
  origins: strs,
  test_origins: strs,
  templates: strs,
  auto_approve: bool,
  dedupe_site: bool,
  consent_strict: bool,
  double_check: bool,
  auto_threshold: x => Number.isFinite(x) && Number(x) >= 0 && Number(x) <= 1,
  saturation_samples: whole,
  max_event_names: whole,
  duplicate_policy: x => x === 'skip' || x === 'adopt' || x === 'replace',
  allowed_frame_origins: x => strs(x) && x.length <= 20 && x.every(o => ORIGIN.test(o)),
  currency: x => x === null || /^[A-Z]{3}$/.test(String(x)),
  catalog: x => !validateCustom(x).length
};
// Solo las claves que llegan y se conocen; `wrong` son las que no sirven.
export function acceptConfig(body: Json): { patch: Json; wrong: string[] } {
  const entries = Object.entries(body).filter(([k]) => Object.hasOwn(ACCEPTED, k));
  return { patch: Object.fromEntries(entries), wrong: entries.filter(([k, v]) => !ACCEPTED[k]?.(v)).map(([k]) => k) };
}

// Qué hacer con un evento que el sitio ya envía. dedupe_site es el ajuste anterior: apagado equivale a replace.
export const policy = (cfg: SiteConfig): unknown => cfg.duplicate_policy || (cfg.dedupe_site === false ? 'replace' : 'skip');

export function outName(cfg: SiteConfig, e: string): string {
  const own = Object.hasOwn(cfg.names, e) && cfg.names[e];
  if (own) return own;
  let n = e;
  if (cfg.case === 'camel') n = n.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
  else if (cfg.case === 'kebab') n = n.replace(/_/g, '-');
  return cfg.prefix + n + cfg.suffix;
}
