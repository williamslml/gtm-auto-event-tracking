// Contenedor para importar en Google Tag Manager (Administrar → Importar contenedor → Combinar): una variable con el ID de GA4, variables de
// capa de datos por parámetro, y un activador y una etiqueta de evento GA4 por cada evento activo. Sigue la plantilla del sitio
// (por ejemplo event: atm_event + event_name + event_data) para que coincida con lo que envía Argoz.
import { obj, type Json } from '../../../../shared/guards.ts';
import type { Item } from '../../api/site.ts';
import { isOn } from '../events/groups.ts';
import { isEcommerce, type SiteView } from '../events/simulate.ts';

interface Parameter {
  type: string;
  key: string;
  value?: string;
  list?: { type: 'MAP'; map: Parameter[] }[];
}
const P = (type: string, key: string, value: string | number | boolean): Parameter => ({ type, key, value: String(value) });
const equals = (a: string, b: string) => ({ type: 'EQUALS', parameter: [P('TEMPLATE', 'arg0', a), P('TEMPLATE', 'arg1', b)] });

export interface Container {
  tags: number;
  json: string;
}
export function gtmContainer(id: string, ga4: string, site: SiteView): Container {
  const byName = new Map<string, { item: Item; params: Set<string> }>();
  for (const item of site.items) {
    if (!item.event || !isOn(item)) continue;
    const found = byName.get(item.out) || { item, params: new Set() };
    Object.keys(item.params).forEach(p => found.params.add(p));
    byName.set(item.out, found);
  }
  let last = 0;
  const next = (): string => String(++last);
  const variables: Json[] = [],
    triggers: Json[] = [],
    tags: Json[] = [],
    paths = new Set<string>();
  const layer = (path: string): string => {
    if (!paths.has(path)) {
      paths.add(path);
      variables.push({
        variableId: next(),
        name: 'dlv - ' + path,
        type: 'v',
        parameter: [P('INTEGER', 'dataLayerVersion', 2), P('BOOLEAN', 'setDefaultValue', false), P('TEMPLATE', 'name', path)]
      });
    }
    return `{{dlv - ${path}}}`;
  };
  variables.push({ variableId: next(), name: 'Argoz - GA4 ID', type: 'c', parameter: [P('TEMPLATE', 'value', ga4)] });

  for (const [name, { item, params }] of byName) {
    const ecommerce = isEcommerce(item.event, site),
      { template, source } = site.config,
      shape = obj(template[ecommerce ? 'ecommerce' : item.kind] || template.custom || { event: '{{event}}' }),
      keyOf = (value: string): string | undefined => Object.keys(shape).find(k => k !== 'event' && shape[k] === value),
      nameKey = keyOf('{{event}}'),
      dataKey = keyOf('{{params}}'),
      filter = nameKey ? { filter: [equals(layer(nameKey), name)] } : {},
      triggerId = next();
    triggers.push({
      triggerId,
      name: 'Argoz - ' + name,
      type: 'CUSTOM_EVENT',
      customEventFilter: [equals('{{_event}}', shape.event === '{{event}}' ? name : String(shape.event))],
      ...filter
    });
    const parameter = [P('TEMPLATE', 'eventName', name), P('TEMPLATE', 'measurementIdOverride', '{{Argoz - GA4 ID}}')],
      sent = [...params, ...(source ? ['source'] : [])];
    if (ecommerce) parameter.push(P('BOOLEAN', 'sendEcommerceData', true), P('TEMPLATE', 'getEcommerceDataFrom', 'dataLayer'));
    else if (sent.length && dataKey)
      parameter.push({
        type: 'LIST',
        key: 'eventSettingsTable',
        list: sent.map(p => ({
          type: 'MAP',
          map: [P('TEMPLATE', 'parameter', p), P('TEMPLATE', 'parameterValue', layer(`${dataKey}.${p}`))]
        }))
      });
    tags.push({
      tagId: next(),
      name: 'GA4 - ' + name,
      type: 'gaawe',
      parameter,
      firingTriggerId: [triggerId],
      tagFiringOption: 'ONCE_PER_EVENT'
    });
  }
  const content = {
    exportFormatVersion: 2,
    exportTime: new Date().toISOString().slice(0, 19).replace('T', ' '),
    containerVersion: { name: 'Argoz - ' + id, tag: tags, trigger: triggers, variable: variables }
  };
  return { tags: tags.length, json: JSON.stringify(content, null, 2) };
}
