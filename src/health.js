// Salud de los eventos activos: proporciones de los últimos intentos, no volumen. La usan el dashboard y los avisos.
import { readJson } from './pages.js';

const WINDOW_MS = 14 * 864e5;

// byFp: estado y motivo de cada elemento activo. redesign: cuántos cayeron a la vez, si parece un rediseño del sitio.
export async function siteHealth(db, siteId) {
  const since = new Date(Date.now() - WINDOW_MS).toISOString().slice(0, 10);
  const stats = await db
    .prepare('select fp, sum(fires+coalesce(covered,0)) f, sum(unresolved) u from stats where site=? and day>=? group by fp')
    .bind(siteId, since)
    .all();
  const st = Object.fromEntries(stats.results.map(r => [r.fp, r]));
  const active = await db
    .prepare(
      `select e.fp, e.kind, e.last_present, e.misses, e.present_ever, e.alias_of, json_extract(e.ctx,'$.path') path,
         r.event, r.params from elements e
        left join recipes r on r.id=e.recipe_id
        where e.site=? and e.status in ('approved','healed')`
    )
    .bind(siteId)
    .all();
  const els = active.results,
    byFp = {},
    gk = e => e.event + '|' + Object.keys(readJson(e.params, {})).sort().join(',');
  // Test A/B o personalización: otra ubicación del mismo evento (mismo nombre y parámetros) en la misma página sigue presente.
  const replaced = e =>
    els.some(
      x => x !== e && gk(x) === gk(e) && x.path === e.path && x.last_present && (!e.last_present || x.last_present > e.last_present)
    );
  for (const e of els) {
    const s = st[e.fp] || { f: 0, u: 0 },
      tries = s.f + s.u;
    if (e.present_ever && e.misses >= 3 && replaced(e))
      byFp[e.fp] = { state: 'ok', reason: 'Otra variante del mismo evento ocupa su lugar (test A/B o rediseño)' };
    else if (e.present_ever && e.misses >= 3)
      byFp[e.fp] = {
        state: 'caido',
        reason:
          'El elemento ya no aparece en la página' + (e.last_present ? ' desde ' + new Date(e.last_present).toISOString().slice(0, 10) : '')
      };
    else if (tries >= 5 && s.u / tries > 0.5)
      byFp[e.fp] = { state: 'problemas', reason: `${s.u} de ${tries} intentos no se enviaron: falta un dato obligatorio` };
    else
      byFp[e.fp] = {
        state: 'ok',
        reason: e.alias_of ? 'Reparado: se volvió a encontrar el elemento' : tries ? 'Se envía correctamente' : 'Sin intentos recientes'
      };
  }
  // Rediseño: muchos eventos dejan de aparecer a la vez → un solo aviso.
  const down = Object.values(byFp).filter(h => h.state === 'caido').length;
  return { byFp, els, redesign: down >= 5 && down / Math.max(1, els.length) >= 0.5 ? down : 0 };
}
