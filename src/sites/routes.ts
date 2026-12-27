// Sitios que ve cada persona, configuración de un sitio y reglas por página.
import { ASSIGNED } from '../access/session.ts';
import type { Panel } from '../app/door.ts';
import { many } from '../platform/db.ts';
import { deny, J } from '../platform/http.ts';
import { isObj, isText, orNull, readJson, shape, texts } from '../shared/guards.ts';
import { match } from '../shared/page-rules.ts';
import { acceptConfig } from './config.ts';
import { bust, saveKeys } from './data.ts';

export async function listSites({ db, me, boss }: Panel): Promise<Response> {
  const { results } = await db
    .prepare(
      `select s.id, s.name, c.name client, count(e.fp) elements from sites s left join clients c on c.id=s.client_id
                left join elements e on e.site=s.id ${boss ? '' : 'where ' + ASSIGNED} group by s.id order by elements desc, s.id`
    )
    .bind(...(boss || !me ? [] : [me.id]))
    .all();
  return J(results);
}

export const readConfiguration = ({ site }: Panel): Response => J(site.config);
// Solo cambia las claves que llegan.
export async function saveConfiguration({ env, db, site, body }: Panel): Promise<Response> {
  const { patch, wrong } = acceptConfig(body);
  if (wrong.length) deny(400, 'configuración inválida: ' + wrong.join(', '));
  await saveKeys(db, site.id, patch);
  await bust(env, site.id);
  return J({ ok: 1 });
}

export async function readPages({ db, site }: Panel): Promise<Response> {
  const rows = await many(db.prepare('select paths from elements where site=?').bind(site.id), shape({ paths: orNull(isText) })),
    count = new Map<string, number>(),
    rules = site.config.pages;
  for (const r of rows) for (const path of texts(readJson(r.paths))) count.set(path, (count.get(path) || 0) + 1);
  return J({
    rules,
    paths: [...count]
      .sort((a, b) => b[1] - a[1])
      .map(([path, elements]) => ({
        path,
        elements,
        by: rules.filter(r => r.pattern !== path && match(r.pattern, path)).map(r => r.pattern)
      }))
  });
}
export async function savePages({ env, db, site, body }: Panel): Promise<Response> {
  if (!Array.isArray(body.rules)) return deny(400, 'reglas inválidas');
  const pages = body.rules
    .filter(isObj)
    .filter(r => r.pattern)
    .map(r => ({ pattern: String(r.pattern).slice(0, 200), priority: !!r.priority, watch: !!r.watch, ignore: !!r.ignore }));
  await saveKeys(db, site.id, { pages });
  await bust(env, site.id);
  return J({ ok: 1 });
}
