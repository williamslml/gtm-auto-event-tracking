// Conversiones: cuándo se confirman antes de enviarse y cómo se evita contarlas dos veces (en la acción y en su página de destino).
import { enforce, type Catalog } from '../catalog/catalog.ts';
import { exists, many, one } from '../platform/db.ts';
import { succeeded, type Outcome } from '../shared/context.ts';
import { isNumber, isText, isUnknown, obj, orNull, readJson, shape } from '../shared/guards.ts';
import type { Element } from './element.ts';

// Página a la que lleva una acción (en SQL, sobre e.outcome): la ruta a la que se llegó o, si no, la dirección que quedó.
export const LANDED = "coalesce(json_extract(e.outcome,'$.landed.path'), json_extract(e.outcome,'$.url'))";

// Petición de escritura con 2xx; '?' = vista por PerformanceObserver (método desconocido): vale cualquier método.
const write = (out: Outcome | null | undefined) => (out?.net || []).find(n => /^(POST|PUT|PATCH|\?)$/.test(n.m) && succeeded(n));
export const wrote = (out: Outcome): boolean => !!write(out);

type Confirm = { from: true } | { m: string | null; p: string; ok?: string };
// Cuándo se envía una conversión. La IA solo dice si ES una conversión; la mecánica la fija el servidor a partir de lo observado:
// - página (route): solo si se llegó tras una acción en esta sesión → no cuenta recargas ni visitas directas.
// - acción con una petición de escritura que respondió 2xx: se espera a que esa petición vuelva a responder 2xx.
export function confirmFor(conversion: boolean, isRoute: boolean, out: Outcome | null | undefined, successText: unknown): Confirm | null {
  if (!conversion) return null;
  if (isRoute) return { from: true };
  const w = write(out);
  if (!w) return null;
  const c: Confirm = { m: w.m === '?' ? null : w.m, p: w.p };
  try {
    if (successText && String(successText).length <= 120) {
      new RegExp(String(successText), 'i');
      c.ok = String(successText);
    }
  } catch {
    /* regex inválida: solo 2xx */
  }
  return c;
}

interface Duplicate {
  tag: string | null;
  rid: number;
  params: unknown;
}
const isDuplicate = shape({ tag: orNull(isText), rid: isNumber, params: isUnknown });
// Acciones del sitio que llevan a esta página y tienen su mismo evento.
const actionsLandingOn = (db: D1Database, site: string, path: string, ev: string): Promise<Duplicate[]> =>
  many(
    db
      .prepare(
        `
  select e.fp, json_extract(e.ctx,'$.tag') tag, r.id rid, r.params
  from elements e join recipes r on r.id=e.recipe_id
  where e.site=? and json_extract(e.ctx,'$.tag')!='route' and r.event=? and ${LANDED}=?`
      )
      .bind(site, ev, path),
    isDuplicate
  );

// ¿La página a la que lleva esta acción ya está clasificada con su mismo evento?
const pageHasEvent = (db: D1Database, site: string, path: string, ev: string): Promise<boolean> =>
  exists(
    db
      .prepare(
        `
  select 1 from elements e join recipes r on r.id=e.recipe_id
  where e.site=? and json_extract(e.ctx,'$.tag')='route' and json_extract(e.ctx,'$.path')=? and r.event=?`
      )
      .bind(site, path, ev)
  );

export const target = (out: Outcome | null): string | undefined => out?.landed?.path || out?.url;
// Acciones que duplican la conversión: las que llevan a esta página o, si lo clasificado es una acción, ella misma.
async function duplicated(db: D1Database, site: string, el: Element, ev: string, rid: number): Promise<Duplicate[]> {
  if (el.isRoute) return actionsLandingOn(db, site, el.ctx.path, ev);
  const to = target(el.out);
  return to && (await pageHasEvent(db, site, to, ev)) ? [{ tag: el.ctx.tag, rid, params: null }] : [];
}

// Regla fija contra conversiones duplicadas: si una acción (p. ej. enviar un formulario) lleva a una página
// clasificada con el MISMO evento, la conversión se cuenta en la página (solo existe si el envío funcionó)
// y la acción pasa a ser un intento: form_send (catálogo). No depende del nombre de la URL.
export async function dedupe(db: D1Database, site: string, el: Element, ev: string, rid: number, cat: Catalog): Promise<void> {
  const attempts = !!cat.events.form_send;
  for (const a of await duplicated(db, site, el, ev, rid)) {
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
    const stored =
      a.params || (await one(db.prepare('select params from recipes where id=?').bind(a.rid), shape({ params: isUnknown })))?.params;
    const kept = enforce('form_send', obj(readJson(stored)), cat) || {};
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
