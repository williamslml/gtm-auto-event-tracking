// Elementos y eventos de un sitio: lo que se ve en el dashboard y lo que una persona decide sobre ellos.
import type { Panel } from '../app/door.ts';
import { many, one } from '../platform/db.ts';
import { deny, J } from '../platform/http.ts';
import { ownRecipe } from '../recipes/data.ts';
import { SENS } from '../recipes/params.ts';
import { isFp } from '../shared/formats.ts';
import { isNumber, isObj, isText, orNull, readJson, shape } from '../shared/guards.ts';
import { outName } from '../sites/config.ts';
import { bust, logDecision, saveKeys } from '../sites/data.ts';

// ---- Lectura ----
export async function listElements({ db, site }: Panel): Promise<Response> {
  const { results } = await db
    .prepare(
      `select e.fp,e.kind,e.ctx,e.outcome,e.count,e.status,e.alias_of,e.section,e.vals,e.last_present,e.misses,
                e.present_ever,r.id rid,r.event,r.kind rkind,r.params,r.confidence,r.reason,r.sensitive,r.confirm,
                r.review,r.approved_how from elements e
                left join recipes r on r.id=e.recipe_id
                where e.site=? and e.status!=? order by e.count desc`
    )
    .bind(site.id, 'merged')
    .all();
  return J(
    results.map(r => ({
      ...r,
      ctx: readJson(r.ctx) ?? {},
      outcome: readJson(r.outcome),
      params: readJson(r.params),
      confirm: readJson(r.confirm),
      review: readJson(r.review),
      vals: readJson(r.vals),
      out: isText(r.event) && r.event ? outName(site.config, r.event) : r.event
    }))
  );
}
// Quien no es propietario no ve el nombre de quien ya no tiene acceso a este sitio, por ejemplo tras cambiarlo de cliente.
export async function listChanges({ db, site, boss }: Panel): Promise<Response> {
  const { results } = await db
    .prepare(
      `select c.t,c.fp,c.event,c.action,c.detail,u.name "by" from changes c join sites s on s.id=c.site left join users u on u.id=c.user_id
                ${boss ? '' : `and (u.role='owner' or exists(select 1 from access a where a.user_id=u.id and a.scope in ('c:'||s.client_id,'s:'||s.id)))`}
                where c.site=? order by c.t desc limit 50`
    )
    .bind(site.id)
    .all();
  return J(results);
}
export async function listFlows({ db, site }: Panel): Promise<Response> {
  const { results } = await db
    .prepare(
      `select coalesce(r1.event,json_extract(e1.ctx,'$.text'),json_extract(e1.ctx,'$.path')) a, coalesce(r2.event,json_extract(e2.ctx,'$.text'),json_extract(e2.ctx,'$.path')) b, count(*) n
      from steps s1 join steps s2 on s1.site=s2.site and s1.sid=s2.sid and s2.i=s1.i+1
      left join elements e1 on e1.site=s1.site and e1.fp=s1.fp left join recipes r1 on r1.id=e1.recipe_id
      left join elements e2 on e2.site=s2.site and e2.fp=s2.fp left join recipes r2 on r2.id=e2.recipe_id
      where s1.site=? group by 1,2 order by n desc limit 30`
    )
    .bind(site.id)
    .all();
  return J(results);
}

// ---- Decisiones ----
// Se anota en el historial y las recetas del script se vuelven a preparar.
async function decided({ env, db, site, me }: Panel, fp: string, action: string, detail?: string): Promise<Response> {
  await logDecision(db, site.id, { fp, action, detail, by: me?.id ?? null });
  await bust(env, site.id);
  return J({ ok: 1 });
}
const STATUS = new Map([
  ['approved', 'aprobado'],
  ['rejected', 'descartado'],
  ['ignored', 'descartado'],
  ['pending', 'restaurado']
]);
export async function setStatus(p: Panel): Promise<Response> {
  const { db, site, body } = p,
    status = isText(body.status) ? body.status : '',
    action = STATUS.get(status),
    fp = body.fp;
  if (!action || !isFp(fp)) return deny(400, 'estado o huella inválidos');
  await db.prepare('update elements set status=? where site=? and fp=?').bind(status, site.id, fp).run();
  // Aprobar una por una = curaduría humana: esa receta pasa a enseñar a otros sitios. Aprobar también resuelve la duda de la doble pasada.
  if (status === 'approved')
    await db
      .prepare("update recipes set approved_how='manual', review=null where id=(select recipe_id from elements where site=? and fp=?)")
      .bind(site.id, fp)
      .run();
  return decided(p, fp, action);
}
// Aprobación masiva: no incluye recetas sensibles ni las que la IA no resolvió igual en dos pasadas (review). No enseña a otros sitios.
export async function approveAll(p: Panel): Promise<Response> {
  const { db, site } = p,
    ids = 'select id from recipes where site=? and sensitive=0 and review is null';
  await db.batch([
    db
      .prepare(
        `update recipes set approved_how=coalesce(approved_how,'bulk')
              where id in (select recipe_id from elements where site=? and status='proposed') and id in (${ids})`
      )
      .bind(site.id, site.id),
    db.prepare(`update elements set status='approved' where site=? and status='proposed' and recipe_id in (${ids})`).bind(site.id, site.id)
  ]);
  return decided(p, '-', 'aprobado en bloque');
}
// Elegir la alternativa de la doble pasada, o quedarse con la actual.
export async function resolveReview(p: Panel): Promise<Response> {
  const { db, site, body } = p,
    fp = isFp(body.fp) ? body.fp : deny(400, 'huella inválida');
  const el = await one(
    db
      .prepare('select e.recipe_id, e.status, r.review from elements e left join recipes r on r.id=e.recipe_id where e.site=? and e.fp=?')
      .bind(site.id, fp),
    shape({ recipe_id: isNumber, status: isText, review: orNull(isText) })
  );
  if (!el) return deny(400, 'huella inválida');
  const other = readJson(el.review);
  if (body.use === 'alternative' && isObj(other)) {
    const params = JSON.stringify(other.params || {}),
      active = el.status === 'approved' || el.status === 'healed',
      id = active ? await ownRecipe(db, site.id, fp, el.recipe_id) : el.recipe_id;
    await db
      .prepare('update recipes set event=?, params=?, sensitive=?, review=null where id=?')
      .bind(other.event, params, SENS.test(params) ? 1 : 0, id)
      .run();
  } else await db.prepare('update recipes set review=null where id=?').bind(el.recipe_id).run();
  return decided(p, fp, 'duda resuelta', body.use === 'alternative' ? 'alternativa' : 'actual');
}
// Nombre de salida; el nombre interno no cambia.
export async function rename({ env, db, site, body }: Panel): Promise<Response> {
  const { event } = body,
    out = String(body.out || '').trim();
  if (!isText(event) || !event) return deny(400, 'evento inválido');
  if (out.length > 40 || (out && !/^[A-Za-z][\w]*$/.test(out)))
    deny(400, 'GA4: el nombre debe tener hasta 40 caracteres, empezar con una letra y usar solo letras, números y _');
  const { [event]: _old, ...names } = site.config.names;
  if (out) {
    const used = await many(db.prepare('select distinct event from recipes where site=?').bind(site.id), shape({ event: isText }));
    if (used.some(r => r.event !== event && outName(site.config, r.event) === out))
      deny(409, 'colisión: ya existe un evento con ese nombre de salida');
    names[event] = out;
  }
  await saveKeys(db, site.id, { names });
  await bust(env, site.id);
  return J({ ok: 1 });
}
