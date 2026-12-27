// Sentencias que guardan las señales de un envío.
import { getState, many, putState } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { trace } from '../platform/trace.ts';
import { arr, isObj, isText, obj, orNull, readJson, shape, type Json } from '../shared/guards.ts';
import { flag } from '../shared/page-rules.ts';
import type { Site } from '../sites/data.ts';
import { readSiteEvents, type Item, type Packet, type SiteEvent } from './packet.ts';

// Si un lote falla, se guarda sentencia a sentencia: una mala no arrastra a las demás.
// Devuelve cuántas filas escribió, contando los índices, como las cuenta Cloudflare.
export async function saveAll(db: D1Database, st: D1PreparedStatement[], site: string): Promise<number> {
  let rows = 0;
  const add = (r: D1Result | null): void => {
    rows += r?.meta.rows_written || 0;
  };
  for (let i = 0; i < st.length; i += 50) {
    const part = st.slice(i, i + 50);
    try {
      (await db.batch(part)).forEach(add);
    } catch (e) {
      trace('collect', site, e);
      for (const x of part) add(await x.run().catch(() => null));
    }
  }
  return rows;
}

// Cuántas señales llegan de cada dominio: el principal es el que más envía (una cabecera Origin falsa no basta).
export interface Origin {
  origin: string;
  last: unknown;
  n: number;
}
export async function originsOf(env: Env, site: string): Promise<Origin[]> {
  return Object.entries(obj(readJson(await getState(env, 'origins:' + site)))).map(([origin, v]) =>
    isObj(v) ? { origin, last: v.t, n: Number(v.n) || 0 } : { origin, last: v, n: 1 }
  );
}
export async function countOrigin(env: Env, site: string, origin: string, now: number): Promise<D1PreparedStatement> {
  const known = obj(readJson(await getState(env, 'origins:' + site))),
    n = (x: unknown): number => (isObj(x) && Number(x.n)) || 0;
  known[origin] = { t: now, n: n(known[origin]) + 1 };
  const top = Object.entries(known)
    .sort((a, b) => n(b[1]) - n(a[1]))
    .slice(0, 10);
  return putState(env, 'origins:' + site, JSON.stringify(Object.fromEntries(top)));
}

// Para avisar de duplicados: los eventos que el sitio ya envía por su cuenta.
export const siteEventsOf = async (env: Env, site: string): Promise<SiteEvent[]> =>
  readSiteEvents(readJson(await getState(env, 'dl:' + site)));
export async function addSiteEvents(env: Env, site: string, list: unknown[]): Promise<D1PreparedStatement[]> {
  if (!list.length) return [];
  const known = await siteEventsOf(env, site),
    sign = (x: SiteEvent): string => x.n + '|' + (x.k ? x.k.join(',') : '?'),
    all = new Map(known.map(x => [sign(x), x]));
  const before = all.size;
  for (const x of readSiteEvents(list)) if (!x.n.startsWith('gtm.') && !all.has(sign(x))) all.set(sign(x), x);
  return all.size === before ? [] : [putState(env, 'dl:' + site, JSON.stringify([...all.values()].slice(-100)))];
}

// Un resultado distinto de los ya vistos se añade (éxito y fallo), hasta cuatro.
const OUTCOMES = `outcomes=case when ? is null then outcomes when outcomes is null then json_array(json(?)) when instr(outcomes,?)>0 or json_array_length(outcomes)>=4 then outcomes else json_insert(outcomes,'$[#]',json(?)) end`;
export function saveItem(db: D1Database, site: Site, { fp, ctx, outcome: o }: Item, now: number): D1PreparedStatement[] {
  if (!ctx)
    return o ? [db.prepare(`update elements set outcome=?, ${OUTCOMES} where site=? and fp=?`).bind(o, o, o, o, o, site.id, fp)] : [];
  if (flag(site.config.pages, ctx.path, 'ignore')) return []; // página ignorada
  const text = JSON.stringify(ctx),
    path = JSON.stringify(ctx.path);
  return [
    db
      .prepare(
        `insert into elements(site,fp,kind,ctx,outcome,outcomes,count,paths,status,first_seen,last_seen)
          values(?,?,?,?,?,case when ? is null then null else json_array(json(?)) end,1,?,'pending',?,?)
          on conflict(site,fp) do update set count=count+1,last_seen=?,
          outcome=coalesce(?,outcome),
          ${OUTCOMES},
          ctx=excluded.ctx,
          paths=case when instr(paths,?)>0 then paths else json_insert(paths,'$[#]',?) end`
      )
      .bind(site.id, fp, ctx.tag, text, o, o, o, JSON.stringify([ctx.path]), now, now, now, o, o, o, o, o, path, ctx.path)
  ];
}

export const saveCounts = (db: D1Database, site: string, day: string, counts: Packet['counts']): D1PreparedStatement[] =>
  counts.map(({ fp, fires: f, unresolved: u, covered: c }) =>
    db
      .prepare(
        `insert into stats(site,fp,day,fires,unresolved,covered)
          values(?,?,?,?,?,?) on conflict(site,fp,day) do update
          set fires=fires+?,unresolved=unresolved+?,covered=coalesce(covered,0)+?`
      )
      .bind(site, fp, day, f, u, c, f, u, c)
  );

export const saveSteps = (db: D1Database, site: string, { sid, steps }: Packet, now: number): D1PreparedStatement[] =>
  steps.map(x => db.prepare('insert into steps(site,sid,fp,i,t) values(?,?,?,?,?)').bind(site, sid, x.fp, x.n, now));

// Valores distintos vistos por parámetro (para documentar valores posibles; máx. 20 por parámetro, se renuevan).
export async function saveValues(db: D1Database, site: string, vals: [string, Json][]): Promise<D1PreparedStatement[]> {
  if (!vals.length) return [];
  const rows = await many(
    db
      .prepare(`select fp, vals from elements where site=? and fp in (${vals.map(() => '?').join(',')})`)
      .bind(site, ...vals.map(([fp]) => fp)),
    shape({ fp: isText, vals: orNull(isText) })
  );
  const saved = new Map(rows.map(r => [r.fp, obj(readJson(r.vals))]));
  return vals.map(([fp, params]) => {
    const v = saved.get(fp) || {};
    for (const [k, list] of Object.entries(params)) {
      if (!/^[\w.]{1,40}$/.test(k) || !Array.isArray(list)) continue;
      const before = v[k];
      v[k] = [...new Set([...list.map(x => String(x).slice(0, 60)), ...arr(before)])].slice(0, 20);
    }
    return db.prepare('update elements set vals=? where site=? and fp=?').bind(JSON.stringify(v), site, fp);
  });
}

// Presencia en la página de los elementos de eventos activos (salud, punto 3).
export const savePresence = (db: D1Database, site: string, { seen, miss }: Packet, now: number): D1PreparedStatement[] => [
  ...seen.map(fp => db.prepare('update elements set last_present=?, misses=0, present_ever=1 where site=? and fp=?').bind(now, site, fp)),
  ...miss.map(fp => db.prepare('update elements set misses=coalesce(misses,0)+1 where site=? and fp=?').bind(site, fp))
];
