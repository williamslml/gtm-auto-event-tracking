// Sitios en la base: lectura (y alta), cambios de su configuración e historial.
import { SITE } from '../shared/formats.ts';
import { isText, orNull, readJson, shape, type Json } from '../shared/guards.ts';
import { one } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { DEFAULTS, readConfig, type SiteConfig } from './config.ts';

export interface Site {
  id: string;
  client: string | null;
  config: SiteConfig;
}
const isRow = shape({ config: orNull(isText), client_id: orNull(isText) });

// Un sitio que aún no existe, con la configuración por defecto.
export const blankSite = (id: string): Site => ({ id, client: null, config: readConfig(null) });

// Un sitio nuevo solo se crea con un id válido; los que ya existen siguen valiendo con el id que tengan. Sin sitio devuelve null.
export async function getSite(env: Env, id: unknown, create = true): Promise<Site | null> {
  if (!isText(id)) return null;
  const get = () => one(env.DB.prepare('select config, client_id from sites where id=?').bind(id), isRow);
  let r = await get();
  if (!r && create && SITE.test(id)) {
    await env.DB.prepare('insert into sites(id,name,config) values(?,?,?) on conflict(id) do nothing').bind(id, id, DEFAULTS).run();
    r = await get();
  }
  return r && { id, client: r.client_id, config: readConfig(readJson(r.config)) };
}

// Recetas ya preparadas para el script (src/recipes/serve.ts): se borran al cambiar algo que las afecte.
export const recipesKey = (id: string): string => 'r:' + id;
export const bust = (env: Env, id: string): Promise<void> => env.CACHE.delete(recipesKey(id));

// Guarda solo las claves indicadas sobre la configuración actual: lo que alguien cambie mientras tanto en el dashboard no se pisa.
export async function saveKeys(db: D1Database, id: string, patch: Json): Promise<void> {
  const e = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (!e.length) return;
  const sets = e.map(([k]) => `'$.${k}',json(?)`).join(',');
  await db
    .prepare(`update sites set config=json_set(config,${sets}) where id=?`)
    .bind(...e.map(([, v]) => JSON.stringify(v)), id)
    .run();
}

// La moneda se fija una sola vez: si ya hay una guardada, manda esa.
export const saveCurrency = (db: D1Database, id: string, cur: string): Promise<unknown> =>
  db
    .prepare("update sites set config=json_set(config,'$.currency',?) where id=? and json_extract(config,'$.currency') is null")
    .bind(cur, id)
    .run();

// Historial del plan de medición (Catálogo): qué se aprobó, descartó o cambió. Un fallo aquí no deshace el cambio.
export async function logChange(
  db: D1Database,
  site: string,
  c: { fp: string; event: string | null; action: string; detail?: string }
): Promise<void> {
  await db
    .prepare('insert into changes(site,t,fp,event,action,detail) values(?,?,?,?,?,?)')
    .bind(site, Date.now(), c.fp, c.event || null, c.action, c.detail || null)
    .run()
    .catch(() => null);
}
// Igual, para lo que decide una persona: el evento es el que tiene ahora ese elemento.
export async function logDecision(
  db: D1Database,
  site: string,
  c: { fp: string; action: string; detail?: string; by: string | null }
): Promise<void> {
  await db
    .prepare(
      `insert into changes(site,t,fp,event,action,detail,user_id)
          values(?,?,?,(select r.event from elements e join recipes r on r.id=e.recipe_id where e.site=? and e.fp=?),?,?,?)`
    )
    .bind(site, Date.now(), c.fp, site, c.fp, c.action, c.detail || null, c.by)
    .run()
    .catch(() => null);
}
