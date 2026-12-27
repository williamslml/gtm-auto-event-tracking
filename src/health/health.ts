// Salud de los eventos activos: proporciones de los últimos intentos, no volumen. La usan el dashboard y los avisos.
import { many } from '../platform/db.ts';
import { isNumber, isText, obj, orNull, readJson, shape } from '../shared/guards.ts';

const WINDOW_MS = 14 * 864e5;
export interface Health {
  state: 'ok' | 'problemas' | 'caido';
  reason: string;
}
const isStat = shape({ fp: isText, f: orNull(isNumber), u: orNull(isNumber) });
const isActive = shape({
  fp: isText,
  last_present: orNull(isNumber),
  misses: orNull(isNumber),
  present_ever: orNull(isNumber),
  alias_of: orNull(isText),
  path: orNull(isText),
  event: orNull(isText),
  params: orNull(isText)
});
type Active = typeof isActive extends (x: unknown) => x is infer T ? T : never;

// byFp: estado y motivo de cada elemento activo. redesign: cuántos cayeron a la vez, si parece un rediseño del sitio.
export async function siteHealth(db: D1Database, siteId: string) {
  const since = new Date(Date.now() - WINDOW_MS).toISOString().slice(0, 10);
  const stats = await many(
    db
      .prepare('select fp, sum(fires+coalesce(covered,0)) f, sum(unresolved) u from stats where site=? and day>=? group by fp')
      .bind(siteId, since),
    isStat
  );
  const st = new Map(stats.map(r => [r.fp, r]));
  const els = await many(
    db
      .prepare(
        `select e.fp, e.kind, e.last_present, e.misses, e.present_ever, e.alias_of, json_extract(e.ctx,'$.path') path,
         r.event, r.params from elements e
        left join recipes r on r.id=e.recipe_id
        where e.site=? and e.status in ('approved','healed')`
      )
      .bind(siteId),
    isActive
  );
  // Test A/B o personalización: otra ubicación del mismo evento (mismo nombre y parámetros) en la misma página sigue presente.
  const signature = (e: Active): string =>
    e.event +
    '|' +
    Object.keys(obj(readJson(e.params)))
      .sort()
      .join(',');
  const replaced = (e: Active): boolean =>
    els.some(
      x =>
        x !== e &&
        signature(x) === signature(e) &&
        x.path === e.path &&
        x.last_present &&
        (!e.last_present || x.last_present > e.last_present)
    );
  const judge = (e: Active): Health => {
    const f = st.get(e.fp)?.f || 0,
      u = st.get(e.fp)?.u || 0,
      tries = f + u;
    if (e.present_ever && (e.misses || 0) >= 3) {
      if (replaced(e)) return { state: 'ok', reason: 'Otra variante del mismo evento ocupa su lugar (test A/B o rediseño)' };
      const since = e.last_present ? ' desde ' + new Date(e.last_present).toISOString().slice(0, 10) : '';
      return { state: 'caido', reason: 'El elemento ya no aparece en la página' + since };
    }
    if (tries >= 5 && u / tries > 0.5)
      return { state: 'problemas', reason: `${u} de ${tries} intentos no se enviaron: falta un dato obligatorio` };
    if (e.alias_of) return { state: 'ok', reason: 'Reparado: se volvió a encontrar el elemento' };
    return { state: 'ok', reason: tries ? 'Se envía correctamente' : 'Sin intentos recientes' };
  };
  const byFp: Record<string, Health> = Object.fromEntries(els.map(e => [e.fp, judge(e)]));
  // Rediseño: muchos eventos dejan de aparecer a la vez → un solo aviso.
  const down = Object.values(byFp).filter(h => h.state === 'caido').length;
  return { byFp, els, redesign: down >= 5 && down / Math.max(1, els.length) >= 0.5 ? down : 0 };
}
