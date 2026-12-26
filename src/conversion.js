// Conversiones: cuándo se confirman antes de enviarse y cómo se evita contarlas dos veces (en la acción y en su página de destino).
import { enforce } from './catalog.js';

// Página a la que lleva una acción (en SQL, sobre e.outcome): la ruta a la que se llegó o, si no, la dirección que quedó.
export const LANDED = "coalesce(json_extract(e.outcome,'$.landed.path'), json_extract(e.outcome,'$.url'))";

// Cuándo se envía una conversión. La IA solo dice si ES una conversión; la mecánica la fija el servidor a partir de lo observado:
// - página (route): solo si se llegó tras una acción en esta sesión → no cuenta recargas ni visitas directas.
// - acción con una petición de escritura que respondió 2xx: se espera a que esa petición vuelva a responder 2xx.
export function confirmFor(conversion, isRoute, out, successText) {
  if (!conversion) return null;
  if (isRoute) return { from: true };
  // Petición de escritura con 2xx; '?' = vista por PerformanceObserver (método desconocido): vale cualquier método.
  const w = (out?.net || []).find(n => /^(POST|PUT|PATCH|\?)$/.test(n.m) && n.s >= 200 && n.s < 300);
  if (!w) return null;
  const c = { m: w.m === '?' ? null : w.m, p: w.p };
  try {
    if (successText && String(successText).length <= 120) {
      new RegExp(successText, 'i');
      c.ok = String(successText);
    }
  } catch {
    /* regex inválida: solo 2xx */
  }
  return c;
}

// Acciones del sitio que llevan a esta página y tienen su mismo evento.
const actionsLandingOn = async (db, site, path, ev) =>
  (
    await db
      .prepare(
        `
  select e.fp, json_extract(e.ctx,'$.tag') tag, r.id rid, r.params
  from elements e join recipes r on r.id=e.recipe_id
  where e.site=? and json_extract(e.ctx,'$.tag')!='route' and r.event=? and ${LANDED}=?`
      )
      .bind(site, ev, path)
      .all()
  ).results;

// ¿La página a la que lleva esta acción ya está clasificada con su mismo evento?
const pageHasEvent = (db, site, path, ev) =>
  db
    .prepare(
      `
  select 1 from elements e join recipes r on r.id=e.recipe_id
  where e.site=? and json_extract(e.ctx,'$.tag')='route' and json_extract(e.ctx,'$.path')=? and r.event=?`
    )
    .bind(site, path, ev)
    .first();

// Acciones que duplican la conversión: las que llevan a esta página o, si lo clasificado es una acción, ella misma.
async function duplicated(db, site, isRoute, ctx, out, ev, rid) {
  if (isRoute) return actionsLandingOn(db, site, ctx.path, ev);
  const target = out && (out.landed?.path || out.url);
  return target && (await pageHasEvent(db, site, target, ev)) ? [{ tag: ctx.tag, rid, params: null }] : [];
}

// Regla fija contra conversiones duplicadas: si una acción (p. ej. enviar un formulario) lleva a una página
// clasificada con el MISMO evento, la conversión se cuenta en la página (solo existe si el envío funcionó)
// y la acción pasa a ser un intento: form_send (catálogo). No depende del nombre de la URL.
export async function dedupe(db, site, isRoute, ctx, out, ev, rid, cat) {
  const attempts = !!cat?.events?.form_send;
  for (const a of await duplicated(db, site, isRoute, ctx, out, ev, rid)) {
    // La acción pasa a ser un intento: form_send (catálogo) si es un formulario y está en el catálogo; si no, se ignora.
    if (a.tag !== 'form' || !attempts) {
      // Un formulario que comparte la receta con este botón no se ignora: queda como intento.
      const others = attempts ? " and json_extract(ctx,'$.tag')!='form'" : '';
      await db
        .prepare(`update elements set status='ignored', recipe_id=null where site=? and recipe_id=?${others}`)
        .bind(site, a.rid)
        .run();
      continue;
    }
    const stored = a.params || (await db.prepare('select params from recipes where id=?').bind(a.rid).first()).params;
    const kept = enforce('form_send', JSON.parse(stored || '{}'), cat) || {};
    await db
      .prepare(
        `
      update recipes set event='form_send', kind='custom', params=?, confirm=null,
        reason=coalesce(reason,'') || ' (la conversión se cuenta en la página de destino)'
      where id=?`
      )
      .bind(JSON.stringify(kept), a.rid)
      .run();
  }
}
