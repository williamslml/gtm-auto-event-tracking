// Lo que envía el script: qué se acepta de cada paquete y con qué límites. Lo que llega con otro tipo se quita.
import { cleanOutcome, readContext, type Context } from '../shared/context.ts';
import { ORIGIN, isFp } from '../shared/formats.ts';
import { arr, isObj, isText, obj, type Json } from '../shared/guards.ts';
import { match } from '../shared/page-rules.ts';
import type { SiteConfig } from '../sites/config.ts';

export const MAX_BODY = 500000;
export const MAX_ITEMS = 1000; // el script corta cada envío a 60 KB, donde no caben tantos: solo frena un abuso
const MAX_CTX = 64000;
const size = (x: unknown): number => JSON.stringify(x).length;

// Contexto listo para guardarse. Demasiado grande: primero sobra lo accesorio.
export function cleanContext(x: unknown): Context | null {
  const c = readContext(x);
  if (!c) return null;
  for (const k of ['stores', 'rows', 'neighbors']) if (size(c) > MAX_CTX) delete c[k];
  return size(c) > MAX_CTX ? null : c;
}
function outcomeText(x: unknown): string | null {
  const o = cleanOutcome(x),
    s = o && JSON.stringify(o);
  return !s || s.length > MAX_CTX ? null : s;
}

export interface Item {
  fp: string;
  ctx: Context | null;
  outcome: string | null;
}
function readItem(x: unknown): Item[] {
  if (!isObj(x) || !isFp(x.fp)) return [];
  const ctx = x.ctx == null ? null : cleanContext(x.ctx);
  return x.ctx == null || ctx ? [{ fp: x.fp, ctx, outcome: outcomeText(x.outcome) }] : [];
}

const count = (v: unknown): number => (Number.isFinite(v) && Number(v) > 0 ? Math.min(Math.floor(Number(v)), 10000) : 0);
export interface Packet {
  items: Item[];
  wrong: number; // elementos mal formados
  extra: number; // elementos que pasan del límite
  counts: { fp: string; fires: number; unresolved: number; covered: number }[];
  steps: { fp: string; n: number }[];
  sid: string;
  seen: string[]; // elementos de eventos activos que estaban en la página
  miss: string[]; // y los que faltaban
  vals: [string, Json][];
  siteEvents: unknown[];
  inventory: Json | null;
  weight: number; // cuánto escribiría este envío
}
export function readPacket(d: Json): Packet {
  const raw = arr(d.items),
    items = raw.slice(0, MAX_ITEMS).flatMap(readItem);
  // Presencia de los elementos de eventos activos: cada uno cuenta una vez por envío, aunque venga repetido.
  const present = (key: string): string[] => [
    ...new Set(
      arr(d.pres)
        .filter(isObj)
        .slice(0, 10)
        .flatMap(p => arr(p[key]).slice(0, 200))
        .filter(isFp)
    )
  ];
  const seen = present('seen'),
    miss = present('miss'),
    [fires, unresolved, covered, vals] = [obj(d.fires), obj(d.unresolved), obj(d.covered), obj(d.vals)];
  const lists = [raw, arr(d.steps), seen, miss, ...[fires, unresolved, covered, vals].map(x => Object.keys(x))];
  const fps = [...new Set([...Object.keys(fires), ...Object.keys(unresolved), ...Object.keys(covered)].slice(0, MAX_ITEMS))];
  return {
    items,
    wrong: Math.min(raw.length, MAX_ITEMS) - items.length,
    extra: Math.max(0, raw.length - MAX_ITEMS),
    counts: fps
      .filter(isFp)
      .map(fp => ({ fp, fires: count(fires[fp]), unresolved: count(unresolved[fp]), covered: count(covered[fp]) }))
      .filter(c => c.fires + c.unresolved + c.covered > 0),
    steps: arr(d.steps)
      .slice(0, 100)
      .flatMap(x => (isObj(x) && isFp(x.fp) && Number.isInteger(x.n) ? [{ fp: x.fp, n: Number(x.n) }] : [])),
    sid: isText(d.sid) ? d.sid.slice(0, 40) : 'x',
    seen,
    miss,
    vals: Object.entries(vals)
      .filter(([fp]) => isFp(fp))
      .slice(0, 30)
      .map(([fp, v]) => [fp, obj(v)]),
    siteEvents: arr(d.dl),
    inventory: isObj(d.inv) ? d.inv : null,
    weight: lists.reduce((n, x) => n + Math.min(x.length, MAX_ITEMS), 1)
  };
}

// Desde qué dominio llega una señal: uno que el sitio no admite se ignora y uno de pruebas no clasifica ni cuenta.
export interface From {
  origin: string | null; // null si no tiene el aspecto de un dominio
  refused: boolean;
  test: boolean;
}
export function readOrigin(req: Request, cfg: SiteConfig): From {
  const org = req.headers.get('origin');
  if (!org) return { origin: null, refused: false, test: false };
  return {
    origin: ORIGIN.test(org) ? org : null,
    refused: cfg.origins.length > 0 && !cfg.origins.includes(org),
    test: (cfg.test_origins || []).some(x => match(x.toLowerCase(), org.toLowerCase()))
  };
}

// Eventos que el sitio ya envía por su cuenta: nombre y estructura (nombres de parámetros, nunca valores).
// Compatible con la lista antigua, que solo tenía nombres.
export interface SiteEvent {
  n: string;
  k: string[] | null;
}
export function readSiteEvents(list: unknown): SiteEvent[] {
  return arr(list).flatMap((x): SiteEvent[] => {
    if (isText(x)) return x ? [{ n: x, k: null }] : [];
    if (!isObj(x) || !isText(x.n)) return [];
    const k = Array.isArray(x.k)
      ? x.k
          .filter(isText)
          .filter(y => /^[\w.]{1,40}$/.test(y))
          .slice(0, 30)
          .sort()
      : null;
    return [{ n: x.n.slice(0, 60), k }];
  });
}
