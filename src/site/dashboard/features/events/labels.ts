// Los datos de un evento, dichos para una persona. Los eventos conservan siempre su nombre real: no se traducen.
import { isNumber, isText, obj } from '../../../../shared/guards.ts';
import type { Params, Source } from '../../../../shared/params.ts';
import type { Catalog, Item, State } from '../../api/site.ts';
import type { Tone } from '../../components/ui.tsx';

const PARAMS: Record<string, string> = {
  section: 'Tipo de página',
  sub_section: 'Zona',
  option: 'Elemento',
  element_type: 'Tipo de elemento',
  position: 'Posición',
  target_url: 'Destino',
  status: 'Estado',
  search_term: 'Búsqueda',
  method: 'Método',
  step: 'Paso',
  sub_option: 'Detalle',
  content_type: 'Tipo de contenido',
  error_type: 'Tipo de error',
  description: 'Descripción',
  content_id: 'Contenido',
  item_id: 'Código de producto',
  item_name: 'Producto',
  item_category: 'Categoría',
  item_list_name: 'Lista',
  price: 'Precio',
  quantity: 'Cantidad',
  currency: 'Moneda',
  value: 'Valor',
  transaction_id: 'Nº de pedido',
  shipping_tier: 'Envío',
  payment_type: 'Medio de pago',
  promotion_id: 'Promoción (código)',
  promotion_name: 'Promoción',
  virtual_currency_name: 'Moneda virtual',
  items: 'Productos',
  item_list_id: 'Lista (código)',
  tax: 'Impuestos',
  shipping: 'Coste de envío',
  coupon: 'Cupón',
  percent_scrolled: 'Porcentaje leído'
};
export const paramName = (p: string): string => PARAMS[p] || p.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

// Estados y etiquetas: un solo vocabulario en el dashboard y en el panel de depuración.
// Verde = funciona · ámbar = requiere tu acción · rojo = problema · gris = informativo.
type Label = readonly [text: string, tone: Tone];
const STATUS: Record<string, Label> = {
  proposed: ['Pendiente', 'amber'],
  approved: ['Activo', 'green'],
  healed: ['Activo', 'green'],
  pending: ['En análisis', ''],
  ignored: ['Descartado', ''],
  rejected: ['Descartado', '']
};
export const statusLabel = (status: string): Label => STATUS[status] || [status, ''];
export const HEALTH: Record<State, Label> = { ok: ['Correcto', 'green'], problemas: ['Inestable', 'amber'], caido: ['Caído', 'red'] };

const ELEMENTS: Record<string, string> = {
  a: 'Enlace',
  button: 'Botón',
  input: 'Botón',
  img: 'Imagen',
  iframe: 'Iframe',
  select: 'Selector',
  summary: 'Desplegable'
};
const quote = (text: string): string => `“${text}”`;
// Qué elemento es, con un nombre legible según su tipo (sin la ruta: va aparte, en «Página»). Una página no tiene elemento.
export function elementLabel({ ctx }: Item): string {
  const text = (ctx.text || '').trim().slice(0, 60),
    heading = ctx.heading ? ' ' + quote(ctx.heading) : '',
    count = obj(ctx.group).count;
  switch (ctx.tag) {
    case 'route':
      return '';
    case 'form': {
      const id = (ctx.formId || '').replace(/[-_]+/g, ' ').trim();
      return 'Formulario' + (heading || (/[a-záéíóúñ]{4,}/i.test(id) ? ' ' + quote(id) : ''));
    }
    case 'list': {
      const n = /\d+/.exec(text)?.[0];
      return 'Lista' + heading + (n ? ` · ${n} elementos` : '');
    }
    case 'scroll':
      return 'Lectura de la página · ' + text.replace('%', ' %');
    case 'video':
      return (
        'Video · ' + (text === 'start' ? 'inicio' : text === 'complete' ? 'final' : text.replace(/^progress\s*/, '').replace('%', ' %'))
      );
    case 'change':
      return 'Filtro' + (text ? ' ' + quote(text) : '');
    default:
      return (
        (ELEMENTS[ctx.tag] || 'Elemento') +
        (text ? ' ' + quote(text) : '') +
        (isNumber(count) && count > 1 ? ` · 1 de ${count} opciones` : '')
      );
  }
}
export const isPage = (i: Item): boolean => i.ctx.tag === 'route';
export const pathOf = (i: Item): string => i.ctx.path || '/';
// Línea corta para la lista: elemento y página.
export const whereOf = (i: Item): string =>
  isPage(i) ? `Página ${pathOf(i)}${i.ctx.step ? ` · paso ${quote(i.ctx.step)}` : ''}` : `${elementLabel(i)} · ${pathOf(i)}`;
// Sin evento todavía (en análisis o descartado) se dice qué es: «Página /contacto» o «Botón “Ver teléfono”».
export const titleOf = (i: Item): string => (i.event ? i.out : isPage(i) ? 'Página ' + pathOf(i) : elementLabel(i));

export const descriptionOf = (catalog: Catalog, event: string): string => catalog.events.get(event)?.desc || '';
// Quita las notas internas que la IA añade a su explicación.
export const cleanReason = (reason: string): string => reason.replace(/\s*\(con \d+ ejemplos? aprobados? de otros sitios\)/g, '').trim();
export const paramList = (params: Params): string => Object.keys(params).join(', ') || 'Sin parámetros';

const SOURCES: Record<string, string> = {
  item: 'Bloque clicado',
  page: 'Texto de la página',
  rows: 'Filas de la lista',
  path: 'URL',
  url: 'URL',
  url_param: 'URL',
  section: 'Tipo de página',
  zone: 'Zona del clic',
  memory: 'Paso anterior',
  element: 'Elemento clicado',
  dom: 'Elemento de la página',
  storage: 'Navegador',
  cookie: 'Cookie',
  meta: 'Datos de la página',
  jsonld: 'Datos de la página',
  global: 'Datos de la página',
  array: 'Varios'
};
const some = (x: unknown): boolean => (Array.isArray(x) || isText(x)) && x.length > 0;
// De dónde sale cada dato, en palabras simples.
export const originOf = (s: Source): string =>
  s.source === 'const' ? 'Fijo' : (SOURCES[s.source] || 'Página') + (some(s.or) || some(s.fallbacks) ? ' (con respaldo)' : '');
