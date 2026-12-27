// El plan de medición del sitio, generado de sus eventos activos, y su exportación.
import { arr, isObj } from '../../../../shared/guards.ts';
import { itemsOf, rowOf } from '../../../../shared/params.ts';
import type { Item, SiteData } from '../../api/site.ts';
import { groupItems, type Group } from '../events/groups.ts';
import { descriptionOf, originOf, pathOf } from '../events/labels.ts';
import { isEcommerce, known, paramsIn, simulate } from '../events/simulate.ts';

export interface PlanRow {
  name: string;
  kind: 'fijo' | 'lista cerrada' | 'dinámico';
  values: string[];
  note: string;
}
const TRIGGERS: Record<string, string> = {
  route: 'Vista de página',
  form: 'Envío de formulario',
  scroll: 'Scroll',
  video: 'Video',
  list: 'Vista de listado',
  change: 'Cambio de filtro'
};
const unique = (list: string[]): string[] => [...new Set(list)];
export const triggersOf = (g: Group): string[] => unique(g.on.map(i => TRIGGERS[i.ctx.tag] || 'Clic'));
export const pathsOf = (g: Group): string[] => unique(g.on.map(pathOf));
export const planGroups = (items: readonly Item[]): Group[] =>
  groupItems(items)
    .filter(g => g.on.length && g.rep.event)
    .sort((a, b) => a.rep.event.localeCompare(b.rep.event));

const ITEM = 'items.';
// Valores vistos en el sitio; si aún no llegó ninguno, los de la simulación.
function valuesOf(g: Group, name: string, site: SiteData): string[] {
  const seen = g.all.flatMap(i => arr(i.vals[name])).filter(known);
  if (seen.length) return unique(seen.map(String));
  return unique(
    g.all
      .flatMap(i => {
        const data = paramsIn(simulate(i, site));
        return name.startsWith(ITEM)
          ? arr(data.items)
              .filter(isObj)
              .map(x => x[name.slice(ITEM.length)])
          : [data[name]];
      })
      .filter(x => known(x) && typeof x !== 'object')
      .map(String)
  );
}
export function planRows(g: Group, site: SiteData): PlanRow[] {
  const { rep } = g;
  const rows = Object.entries(rep.params).flatMap(([name, source]): PlanRow[] => {
    // Productos: un renglón por cada campo del producto.
    if (name === 'items')
      return Object.entries(itemsOf(source)[0] || rowOf(source)).map(([field, s]) =>
        s.source === 'const'
          ? { name: ITEM + field, kind: 'fijo', values: [String(s.value)], note: originOf(s) }
          : { name: ITEM + field, kind: 'dinámico', values: valuesOf(g, ITEM + field, site), note: originOf(s) }
      );
    const sources = g.all.flatMap(i => i.params[name] || []),
      allowed = site.catalog.allowed.get(name);
    if (sources.every(s => s.source === 'const'))
      return [{ name, kind: 'fijo', values: unique(sources.map(s => String(s.value))), note: '' }];
    const values = valuesOf(g, name, site);
    return allowed?.length
      ? [{ name, kind: 'lista cerrada', values, note: 'Permitidos: ' + allowed.join(', ') }]
      : [{ name, kind: 'dinámico', values, note: originOf(sources[0] || source) }];
  });
  if (site.config.source && !isEcommerce(rep.event, site)) rows.push({ name: 'source', kind: 'fijo', values: [site.config.source], note: '' });
  return rows;
}
export const valuesText = ({ values, kind }: PlanRow): string =>
  values.length
    ? values.slice(0, 10).join(' | ') + (values.length > 10 ? ' | …' : '')
    : kind === 'dinámico'
      ? 'aún sin ejemplos'
      : '—';

export function planMarkdown(id: string, site: SiteData): string {
  const sections = planGroups(site.items).map(g => {
    const rows = planRows(g, site).map(
      r => `| ${r.name} | ${valuesText(r).replace(/\|/g, '\\|')} | ${r.kind}${r.note && r.kind === 'dinámico' ? ' · ' + r.note : ''} |`
    );
    return [
      `## ${g.rep.out}`,
      descriptionOf(site.catalog, g.rep.event),
      '',
      `- Dispara: ${triggersOf(g).join(', ')}`,
      `- Dónde: ${pathsOf(g).join(', ')}`,
      '',
      '| Parámetro | Valores | Tipo |',
      '|---|---|---|',
      ...rows
    ].join('\n');
  });
  return `# Plan de medición · ${id}\n\n${sections.join('\n\n')}\n`;
}
// Una hoja de cálculo ejecuta lo que empieza por = + - @: un apóstrofo delante lo deja en texto. Un número se queda como está.
// También dentro: donde las columnas se separan con «;», lo que sigue a uno empieza otra celda.
const cell = (text: string): string => {
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-\d+([.,]\d+)?$/.test(text) ? "'" + text : text;
  return `"${safe.replace(/(?<=[^\t\r'])[;\t\r\n]\s*(?=[=+\-@])/g, "$&'").replace(/"/g, '""')}"`;
};
export function planCsv(site: SiteData): string {
  const lines = planGroups(site.items).flatMap(g =>
    planRows(g, site).map(r => [g.rep.out, r.name, valuesText(r), r.kind, r.note, pathsOf(g).join(' ')].map(cell).join(','))
  );
  return ['evento,parametro,valores,tipo,origen,ubicaciones', ...lines, ''].join('\n');
}
