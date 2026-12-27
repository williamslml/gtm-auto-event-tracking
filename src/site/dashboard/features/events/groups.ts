// Un evento es su nombre y su conjunto de parámetros. Cada elemento donde ocurre es una ubicación de ese evento: en GA4 se distinguen
// por los valores (section, content_type…), no por eventos distintos.
import type { Catalog, EventState, Health, Item, States } from '../../api/site.ts';
import type { Filter } from '../../hooks/panel.ts';

export interface Group {
  key: string;
  all: Item[];
  rep: Item; // la ubicación que representa al evento
  on: Item[];
  proposed: Item[];
  off: Item[];
  analyzing: Item[];
}
export const isOn = (i: Item): boolean => i.status === 'approved' || i.status === 'healed';
export const isOff = (i: Item): boolean => i.status === 'rejected' || i.status === 'ignored';
export const groupKey = (i: Item): string => (i.event ? `${i.event}|${Object.keys(i.params).sort().join(',')}` : 'fp:' + i.fp);

export function groupItems(items: readonly Item[]): Group[] {
  const byKey = new Map<string, Item[]>();
  for (const i of items) {
    const key = groupKey(i),
      same = byKey.get(key);
    if (same) same.push(i);
    else byKey.set(key, [i]);
  }
  return [...byKey].flatMap(([key, all]) => {
    const on = all.filter(isOn),
      proposed = all.filter(i => i.status === 'proposed'),
      rep = on[0] || proposed[0] || all[0];
    return rep ? [{ key, all, rep, on, proposed, off: all.filter(isOff), analyzing: all.filter(i => i.status === 'pending') }] : [];
  });
}

// Duda real: la alternativa cambia el evento o los datos (las dudas idénticas no se muestran).
export const hasDoubt = (i: Item): boolean =>
  !!i.review && !(i.review.event === i.event && JSON.stringify(i.review.params) === JSON.stringify(i.params));

export const inTab = (g: Group, tab: Filter): boolean =>
  tab === 'review'
    ? g.proposed.length + g.analyzing.length > 0 || g.on.some(hasDoubt)
    : tab === 'active'
      ? g.on.length > 0
      : g.off.length > 0 && !g.on.length && !g.proposed.length;
export const countTabs = (groups: readonly Group[]): Record<Filter, number> => {
  const count = (tab: Filter): number => groups.filter(g => inTab(g, tab)).length;
  return { review: count('review'), active: count('active'), discarded: count('discarded') };
};
const onlyAnalyzing = (g: Group): boolean => g.analyzing.length > 0 && !g.proposed.length;
// Los de una pestaña, en orden: lo que aún se analiza, al final; lo que ocurre en más sitios, antes.
export const listTab = (groups: readonly Group[], tab: Filter): Group[] =>
  groups.filter(g => inTab(g, tab)).sort((a, b) => Number(onlyAnalyzing(a)) - Number(onlyAnalyzing(b)) || b.all.length - a.all.length);

// Obligatorios de GA4 que faltan. Los de pasos anteriores del embudo se completan en el navegador con la memoria.
const LATER = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/;
export function gapsOf(i: Item, catalog: Catalog): { memory: string[]; missing: string[] } {
  const gaps = (catalog.events.get(i.event)?.req || []).filter(p => !i.params[p]),
    memory = LATER.test(i.event) ? gaps.filter(p => p !== 'transaction_id') : [];
  return { memory, missing: gaps.filter(p => !memory.includes(p)) };
}
export const isIncomplete = (i: Item, catalog: Catalog): boolean => !!i.event && gapsOf(i, catalog).missing.length > 0;
// Se puede aprobar: sin dudas y con todo lo obligatorio.
export const isReady = (i: Item, catalog: Catalog): boolean => !hasDoubt(i) && !isIncomplete(i, catalog);

const FINE: EventState = { state: 'ok', reason: 'Se envía correctamente' };
export const healthOf = (i: Item, states: States): EventState => states.byFp.get(i.fp) || FINE;
// El evento toma la peor salud de sus ubicaciones activas.
export function groupHealth(g: Group, states: States): EventState | null {
  const all = g.on.map(i => healthOf(i, states));
  return all.find(h => h.state === 'caido') || all.find(h => h.state === 'problemas') || all[0] || null;
}

// El sitio ya envía un evento con este nombre, sin contar mayúsculas. same: con los mismos parámetros.
export interface Conflict {
  name: string;
  same: boolean;
}
export function conflictOf({ rep }: Group, health: Health): Conflict | null {
  if (!rep.event) return null;
  const found = health.siteEvents.filter(e => e.name.toLowerCase() === rep.out.toLowerCase()),
    keys = Object.keys(rep.params)
      .filter(k => k !== 'source')
      .sort()
      .join(',');
  return found[0] ? { name: found[0].name, same: found.some(e => e.params?.join(',') === keys) } : null;
}
