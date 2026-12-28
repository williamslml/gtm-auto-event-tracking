// Los datos de un sitio: qué forma tienen al llegar y cómo se cambian. Todo queda ligado al sitio con el que se creó, así que una
// respuesta tardía o un guardado nunca acaban en otro.
import { readContext, type Context } from '../../../shared/context.ts';
import { arr, isNumber, isObj, isText, obj, optNumber, optText, texts, type Json } from '../../../shared/guards.ts';
import { isPageRule, type PageRule } from '../../../shared/page-rules.ts';
import { toParams, type Params } from '../../../shared/params.ts';
import { done, type Client, type Read } from './client.ts';

interface Review {
  event: string;
  params: Params;
  reason: string;
}
// Un elemento del sitio y, si la IA ya lo clasificó, su evento.
export interface Item {
  fp: string;
  status: string;
  event: string;
  out: string; // el nombre con el que sale
  params: Params;
  kind: string;
  reason: string;
  sensitive: boolean;
  confirm: { from: boolean } | null; // solo cuenta si se confirma; from: por la página a la que lleva
  review: Review | null;
  section: string;
  ctx: Context;
  vals: Json; // valores vistos en el sitio, por parámetro
}
export interface EventDef {
  group: string;
  desc: string;
  req: string[];
  conversion: boolean;
}
export interface Catalog {
  events: Map<string, EventDef>;
  allowed: Map<string, string[]>; // parámetros que solo admiten una lista cerrada de valores
}
export type Duplicates = 'skip' | 'adopt' | 'replace';
export interface Config {
  duplicate_policy: Duplicates;
  consent_strict: boolean;
  auto_approve: boolean;
  auto_threshold: number;
  origins: string[];
  test_origins: string[];
  allowed_frame_origins: string[];
  source: string;
  template: Json;
}
export interface Pages {
  rules: PageRule[];
  paths: { path: string; elements: number }[];
}
export interface SiteEvent {
  name: string;
  params: string[] | null;
}
export interface Health {
  last: number | null; // última señal
  origin: string | null;
  origins: { origin: string; last: number }[];
  siteEvents: SiteEvent[]; // los que el sitio ya envía por su cuenta
  full: boolean;
  error: boolean;
}
export type State = 'ok' | 'problemas' | 'caido';
export interface EventState {
  state: State;
  reason: string;
}
export interface States {
  byFp: Map<string, EventState>;
  redesign: number; // eventos que dejaron de aparecer a la vez; 0 si no parece un rediseño
}
export interface Hook {
  host: string | null;
  error: string | null;
}
export interface Change {
  t: number;
  event: string;
  action: string;
  detail: string;
  by: string;
}
export interface SiteData {
  items: Item[];
  config: Config;
  catalog: Catalog;
  pages: Pages;
  health: Health;
  states: States;
  hook: Hook;
  captured: ReadonlySet<string>; // huellas con captura guardada
}

// ---- Lectura ----
const text = (x: unknown): string => optText(x) || '';
const readReview = (x: unknown): Review | null =>
  isObj(x) && isText(x.event) ? { event: x.event, params: toParams(x.params), reason: text(x.reason) } : null;
const readItem = (x: unknown): Item[] =>
  isObj(x) && isText(x.fp)
    ? [
        {
          fp: x.fp,
          status: text(x.status),
          event: text(x.event),
          out: text(x.out) || text(x.event),
          params: toParams(x.params),
          kind: text(x.rkind),
          reason: text(x.reason),
          sensitive: !!x.sensitive,
          confirm: isObj(x.confirm) ? { from: !!x.confirm.from } : null,
          review: readReview(x.review),
          section: text(x.section),
          ctx: readContext(x.ctx) || { tag: '', path: '/' },
          vals: obj(x.vals)
        }
      ]
    : [];
const readItems: Read<Item[]> = x => (Array.isArray(x) ? x.flatMap(readItem) : null);

const readCatalog: Read<Catalog> = x => {
  if (!isObj(x) || !isObj(x.effective)) return null;
  const { events, params } = x.effective;
  return {
    events: new Map(
      Object.entries(obj(events)).map(([name, e]) => {
        const { group, desc, req, conversion } = obj(e);
        return [name, { group: text(group), desc: text(desc), req: texts(req), conversion: conversion === true }];
      })
    ),
    allowed: new Map(Object.entries(obj(params)).map(([name, p]) => [name, texts(obj(p).values)]))
  };
};

const isPolicy = (x: unknown): x is Duplicates => x === 'skip' || x === 'adopt' || x === 'replace';
const readConfig: Read<Config> = c =>
  isObj(c)
    ? {
        // Las instalaciones anteriores guardaban dedupe_site.
        duplicate_policy: isPolicy(c.duplicate_policy) ? c.duplicate_policy : c.dedupe_site === false ? 'replace' : 'skip',
        consent_strict: !!c.consent_strict,
        auto_approve: !!c.auto_approve,
        auto_threshold: optNumber(c.auto_threshold) || 0.9,
        origins: texts(c.origins),
        test_origins: texts(c.test_origins),
        allowed_frame_origins: texts(c.allowed_frame_origins),
        source: text(c.source),
        template: obj(c.template)
      }
    : null;

const readPages: Read<Pages> = x =>
  isObj(x) && Array.isArray(x.paths)
    ? {
        rules: arr(x.rules).filter(isPageRule),
        paths: x.paths.filter(isObj).flatMap(p => (isText(p.path) ? [{ path: p.path, elements: optNumber(p.elements) || 0 }] : []))
      }
    : null;

const readHealth: Read<Health> = x => {
  const h = obj(x),
    install = obj(h.install);
  return {
    last: optNumber(install.last) || null,
    origin: optText(install.origin) || null,
    origins: arr(h.origins)
      .filter(isObj)
      .flatMap(o => (isText(o.origin) ? [{ origin: o.origin, last: optNumber(o.last) || 0 }] : [])),
    siteEvents: arr(h.site_events).flatMap(e =>
      isText(e)
        ? [{ name: e, params: null }]
        : isObj(e) && isText(e.n)
          ? [{ name: e.n, params: Array.isArray(e.k) ? texts(e.k) : null }]
          : []
    ),
    full: !!h.full,
    error: !!h.error
  };
};

const isState = (x: unknown): x is State => x === 'ok' || x === 'problemas' || x === 'caido';
const readStates: Read<States> = x => {
  const { __site, ...rest } = obj(x),
    site = obj(__site);
  return {
    byFp: new Map(
      Object.entries(rest).flatMap(([fp, s]): [string, EventState][] =>
        isObj(s) && isState(s.state) ? [[fp, { state: s.state, reason: text(s.reason) }]] : []
      )
    ),
    redesign: site.redesign ? optNumber(site.down) || 0 : 0
  };
};

const readHook: Read<Hook> = x => (isObj(x) ? { host: optText(x.host) || null, error: optText(x.error) || null } : null);
const readChanges: Read<Change[]> = x =>
  Array.isArray(x)
    ? x
        .filter(isObj)
        .flatMap(c =>
          isNumber(c.t) && isText(c.action)
            ? [{ t: c.t, event: text(c.event), action: c.action, detail: text(c.detail), by: text(c.by) }]
            : []
        )
    : null;

// ---- Llamadas ----
export type Decision = 'approved' | 'rejected' | 'ignored' | 'pending';
export type SiteApi = ReturnType<typeof siteApi>;
export function siteApi(client: Client, site: string) {
  const at = (path: string, query: Record<string, string> = {}): string =>
    `/api/${path}?${new URLSearchParams({ site, ...query }).toString()}`;
  const get = <T>(path: string, read: Read<T>, signal?: AbortSignal): Promise<T> => client.call(at(path), read, { signal });
  const send = <T>(method: 'POST' | 'PUT', path: string, body: unknown, read: Read<T>): Promise<T> =>
    client.call(at(path), read, { method, body });
  return {
    // Todo lo que hace falta para pintar el sitio. Sin lo imprescindible falla entero: guardar encima de unos ajustes que no llegaron
    // borraría los que hay. La salud, los avisos y las capturas pueden faltar.
    async load(signal: AbortSignal): Promise<SiteData> {
      const [items, config, catalog, pages, health, states, captured, hook] = await Promise.all([
        get('elements', readItems, signal),
        get('config', readConfig, signal),
        get('catalog', readCatalog, signal),
        get('pages', readPages, signal),
        get('health', readHealth, signal).catch(() => readHealth({})),
        get('health_events', readStates, signal).catch(() => readStates({})),
        get('captures', texts, signal).catch(() => []),
        get('webhook', readHook, signal).catch(() => null)
      ]);
      return {
        items,
        config,
        catalog,
        pages,
        health: health || { last: null, origin: null, origins: [], siteEvents: [], full: false, error: false },
        states: states || { byFp: new Map(), redesign: 0 },
        captured: new Set(captured),
        hook: hook || { host: null, error: null }
      };
    },
    items: (): Promise<Item[]> => get('elements', readItems),
    health: (signal: AbortSignal): Promise<Health> => get('health', readHealth, signal),
    pages: (): Promise<Pages> => get('pages', readPages),
    changes: (signal: AbortSignal): Promise<Change[]> => get('changes', readChanges, signal),
    decide: (fp: string, status: Decision, bulk?: boolean) => send('POST', 'status', { fp, status, bulk }, done),
    resolve: (fp: string, use: 'current' | 'alternative') => send('POST', 'review', { fp, use }, done),
    saveRules: (rules: PageRule[]) => send('PUT', 'pages', { rules }, done),
    saveConfig: (patch: Partial<Config>) => send('PUT', 'config', patch, done),
    // La dirección del aviso no vuelve al navegador: solo el servicio al que avisa.
    saveHook: (url: string): Promise<Hook> => send('PUT', 'webhook', { url }, readHook),
    testHook: (): Promise<Hook> => send('POST', 'webhook', {}, readHook),
    // Permiso firmado para guardar una captura desde el sitio.
    permit: (fp: string): Promise<string> => client.call(at('captoken', { fp }), x => (isObj(x) && isText(x.t) ? x.t : null)),
    capture: (fp: string, signal: AbortSignal): Promise<Blob | null> => client.image(at('capture', { fp }), signal)
  };
}
