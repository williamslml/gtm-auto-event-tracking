// Catálogo de eventos y parámetros de Argoz. La IA SOLO puede usar lo que está aquí: si nada encaja, el elemento se ignora.
// Base: knowledge de la organización (gtm-tracking-agent/knowledge-eventos-parametros.md · 55 eventos, 32 parámetros), con ajustes:
//  1) ecommerce con la estructura de GA4: campos de producto dentro de items[] (item_id, item_name, item_category, price, quantity…);
//  2) obligatorios solo los de GA4 (items con item_id o item_name; currency y value donde aplica; transaction_id en purchase/refund);
//  5) se añade "scroll" (percent_scrolled) para lectura de contenido;
//  6) section = tipo de página de una lista fija (lo fija Argoz por página), sub_section = zona del clic (estructura).
// Encima, cada sitio puede tener su catálogo propio (site.config.catalog) para añadir o extender eventos y parámetros.

// Tipos de página para "section" (regla fija para que no haya valores libres).
export const SECTIONS = [
  'home',
  'listado',
  'producto',
  'carrito',
  'checkout',
  'confirmacion',
  'articulo',
  'contacto',
  'cuenta',
  'busqueda',
  'otra'
];

// Campos de items[] (GA4). Los del knowledge: item_id, item_name, item_category, price, quantity; el resto son opcionales de GA4.
export const ITEM_FIELDS = [
  'item_id',
  'item_name',
  'item_category',
  'price',
  'quantity',
  'item_brand',
  'item_variant',
  'item_category2',
  'item_category3',
  'item_category4',
  'item_category5',
  'item_list_id',
  'item_list_name',
  'discount',
  'coupon',
  'index',
  'affiliation',
  'promotion_id',
  'promotion_name'
];

// Parámetros (32 del knowledge + opcionales GA4 de ecommerce + percent_scrolled). scope 'user' = describen al usuario: nunca van en eventos.
export const STD_PARAMS = {
  section: { type: 'text', desc: 'Página donde ocurre la acción (tipo de página: ' + SECTIONS.join(', ') + ')', values: SECTIONS },
  sub_section: { type: 'text', desc: 'Zona específica dentro de la sección' },
  option: { type: 'text', desc: 'Texto o nombre del elemento interactuado' },
  element_type: { type: 'text', desc: 'Tipo de elemento o módulo visual' },
  position: { type: 'text', desc: 'Orden del elemento dentro de la sección' },
  target_url: { type: 'text', desc: 'Página destino del enlace o elemento' },
  status: { type: 'text', desc: 'Estado final o resultado de la acción' },
  search_term: { type: 'text', desc: 'Término de búsqueda del usuario' },
  method: { type: 'text', desc: 'Medio o mecanismo de la acción' },
  step: { type: 'text', desc: 'Número o nombre del paso del formulario' },
  sub_option: { type: 'text', desc: 'Detalle más específico dentro de la opción' },
  content_type: { type: 'text', desc: 'Tipo de contenido interactuado' },
  error_type: { type: 'text', desc: 'Tipo de error ocurrido' },
  description: { type: 'text', desc: 'Texto descriptivo de lo que sucede en pantalla' },
  user_id: { type: 'text', desc: 'Identificador único del usuario', scope: 'user' },
  login_status: { type: 'text', desc: 'Estado de la sesión del usuario', scope: 'user' },
  customer_type: { type: 'text', desc: 'Tipo o nivel del cliente', scope: 'user' },
  content_id: { type: 'text', desc: 'ID del contenido seleccionado' },
  item_id: { type: 'text', desc: 'ID del producto, plan o contenido' },
  item_name: { type: 'text', desc: 'Nombre del producto, plan o contenido' },
  item_category: { type: 'text', desc: 'Categoría principal del producto' },
  item_list_name: { type: 'text', desc: 'Nombre del listado donde se mostró el producto' },
  price: { type: 'number', desc: 'Precio unitario del producto o plan' },
  quantity: { type: 'number', desc: 'Cantidad de unidades (si no se envía, GA4 asume 1)' },
  currency: { type: 'text', desc: 'Moneda de la transacción' },
  value: { type: 'number', desc: 'Valor monetario total de la acción realizada' },
  transaction_id: { type: 'text', desc: 'ID único de la transacción' },
  shipping_tier: { type: 'text', desc: 'Tipo o método de envío seleccionado' },
  payment_type: { type: 'text', desc: 'Método de pago utilizado' },
  promotion_id: { type: 'text', desc: 'ID de la promoción visualizada o seleccionada' },
  promotion_name: { type: 'text', desc: 'Nombre de la promoción visualizada o seleccionada' },
  virtual_currency_name: { type: 'text', desc: 'Nombre de la moneda virtual' },
  // Opcionales GA4 (ajuste 8) y scroll (ajuste 5)
  items: { type: 'items', desc: 'Productos (estructura GA4 items[])' },
  item_list_id: { type: 'text', desc: 'ID del listado (GA4)' },
  tax: { type: 'number', desc: 'Impuestos del pedido (GA4)' },
  shipping: { type: 'number', desc: 'Costo de envío (GA4)' },
  coupon: { type: 'text', desc: 'Cupón aplicado (GA4)' },
  percent_scrolled: { type: 'number', desc: 'Porcentaje de scroll alcanzado' }
};

const S = ['section', 'sub_section'],
  SO = ['section', 'sub_section', 'option'];
const EC = ['currency', 'value', 'items'];
// group: custom (editable y borrable) · ga4 (editable, no borrable) · ecommerce (fijo) · saas · additional · argoz (añadidos).
// req: obligatorios (solo los de GA4 en ecommerce). conversion: lo que cuenta como resultado de negocio (se confirma antes de enviarse).
export const STD_EVENTS = {
  // Personalizados (17)
  menu_click: { group: 'custom', params: [...SO, 'sub_option', 'element_type'], desc: 'Click en cualquier elemento de un menú del sitio' },
  link_click: { group: 'custom', params: [...SO, 'target_url'], desc: 'Click en texto vinculado' },
  image_click: { group: 'custom', params: [...SO, 'element_type', 'position', 'target_url'], desc: 'Click en imagen vinculada' },
  button_click: { group: 'custom', params: SO, desc: 'Click en un elemento botón' },
  tab_click: { group: 'custom', params: SO, desc: 'Click en una pestaña interna' },
  form_start: { group: 'custom', params: S, desc: 'Primera interacción con un campo del formulario' },
  form_step: { group: 'custom', params: [...S, 'step'], desc: 'Carga de un paso en un formulario multi-paso' },
  form_send: { group: 'custom', params: [...S, 'status'], desc: 'Al enviar un formulario completado (intento)' },
  form_success: { group: 'custom', params: S, conversion: true, desc: 'Confirmación de envío exitoso del formulario' },
  search_result_click: { group: 'custom', params: [...SO, 'search_term'], desc: 'Click en un resultado recomendado de la búsqueda' },
  modal_view: { group: 'custom', params: [...S, 'description', 'status'], desc: 'Cada vez que aparece un modal' },
  widget_chat: { group: 'custom', params: ['section', 'status'], desc: 'Al abrir o cerrar la ventana de chat' },
  media_play: { group: 'custom', params: [...SO, 'content_type', 'status'], desc: 'Interacción con un reproductor de audio o video' },
  embed_action: { group: 'custom', params: SO, desc: 'Al interactuar con un elemento embebido' },
  card_view: { group: 'custom', params: [...S, 'description'], desc: 'Cuando aparece una tarjeta en pantalla' },
  filter: {
    group: 'custom',
    params: [...SO, 'sub_option', 'content_type', 'method'],
    desc: 'Aplicar o modificar un filtro sobre una lista'
  },
  file_download: { group: 'custom', params: [...SO, 'target_url'], desc: 'Al descargar un archivo' },
  // Estándar GA4 (13)
  login: { group: 'ga4', params: ['method', ...S, 'status'], desc: 'Cuando un usuario intenta o logra iniciar sesión' },
  sign_up: { group: 'ga4', params: ['method', ...S, 'status'], conversion: true, desc: 'Cuando un usuario intenta o completa el registro' },
  search: { group: 'ga4', params: ['search_term', 'section'], desc: 'Cuando el usuario realiza una búsqueda' },
  view_search_results: {
    group: 'ga4',
    params: ['search_term', 'section', 'content_type'],
    desc: 'El usuario ve los resultados de una búsqueda'
  },
  share: { group: 'ga4', params: ['content_type', 'item_id', 'method', ...SO], desc: 'Cuando el usuario comparte contenido' },
  select_content: { group: 'ga4', params: ['content_type', 'content_id', ...SO], desc: 'El usuario selecciona contenido o un elemento' },
  generate_lead: { group: 'ga4', params: ['value', 'currency'], conversion: true, desc: 'Cuando el usuario genera un lead' },
  tutorial_begin: { group: 'ga4', params: [], desc: 'Cuando el usuario comienza un tutorial' },
  tutorial_complete: { group: 'ga4', params: [], desc: 'Cuando el usuario termina un tutorial' },
  join_group: { group: 'ga4', params: [], desc: 'Cuando el usuario se une a un grupo o comunidad' },
  invite: { group: 'ga4', params: ['method'], desc: 'Cuando el usuario invita a otra persona' },
  earn_virtual_currency: { group: 'ga4', params: ['value', 'virtual_currency_name'], desc: 'Cuando el usuario obtiene moneda virtual' },
  spend_virtual_currency: {
    group: 'ga4',
    params: ['value', 'virtual_currency_name', 'item_name'],
    desc: 'Cuando el usuario gasta moneda virtual'
  },
  // Ecommerce GA4 (15): items[] con item_id/item_name (al menos uno), item_category, price, quantity
  view_item_list: {
    group: 'ecommerce',
    req: ['items'],
    params: ['item_list_name', 'item_list_id', 'items'],
    desc: 'El usuario visualiza una lista de productos'
  },
  select_item: {
    group: 'ecommerce',
    req: ['items'],
    params: ['item_list_name', 'item_list_id', 'items'],
    desc: 'Cuando selecciona un producto dentro de una lista'
  },
  view_item: { group: 'ecommerce', req: EC, params: EC, desc: 'Cuando visualiza el detalle de un producto' },
  add_to_cart: { group: 'ecommerce', req: EC, params: EC, desc: 'Cuando agrega un producto al carrito' },
  remove_from_cart: { group: 'ecommerce', req: EC, params: EC, desc: 'Cuando elimina un producto del carrito' },
  add_to_wishlist: { group: 'ecommerce', req: EC, params: EC, desc: 'Cuando agrega un producto a favoritos/wishlist' },
  remove_from_wishlist: {
    group: 'ecommerce',
    req: EC,
    params: EC,
    desc: 'Cuando quita un producto de favoritos/wishlist (no es estándar GA4)'
  },
  view_cart: { group: 'ecommerce', req: EC, params: EC, desc: 'Cuando visualiza el carrito' },
  begin_checkout: { group: 'ecommerce', req: EC, params: [...EC, 'coupon'], desc: 'Cuando inicia el proceso de checkout' },
  add_shipping_info: {
    group: 'ecommerce',
    req: EC,
    params: [...EC, 'shipping_tier', 'coupon'],
    desc: 'Cuando proporciona información de envío'
  },
  add_payment_info: {
    group: 'ecommerce',
    req: EC,
    params: [...EC, 'payment_type', 'coupon'],
    desc: 'Cuando proporciona información de pago'
  },
  purchase: {
    group: 'ecommerce',
    req: ['transaction_id', ...EC],
    params: ['transaction_id', ...EC, 'tax', 'shipping', 'coupon'],
    conversion: true,
    desc: 'Cuando completa una compra'
  },
  refund: {
    group: 'ecommerce',
    req: ['transaction_id', ...EC],
    params: ['transaction_id', ...EC, 'tax', 'shipping', 'coupon'],
    desc: 'Cuando se registra una devolución o reembolso'
  },
  view_promotion: {
    group: 'ecommerce',
    req: [],
    params: ['promotion_id', 'promotion_name', 'items'],
    desc: 'Cuando visualiza una promoción'
  },
  select_promotion: {
    group: 'ecommerce',
    req: [],
    params: ['promotion_id', 'promotion_name', 'items'],
    desc: 'Cuando interactúa/selecciona una promoción'
  },
  // SaaS y suscripciones (7)
  plan_selected: {
    group: 'saas',
    params: ['item_id', 'item_name', 'price', 'currency'],
    desc: 'El usuario elige un plan antes de contratarlo'
  },
  trial_start: { group: 'saas', params: ['item_id', 'item_name'], conversion: true, desc: 'Cuando el usuario inicia una prueba gratuita' },
  trial_conversion: {
    group: 'saas',
    params: ['item_id', 'item_name', 'price', 'currency'],
    conversion: true,
    desc: 'La prueba gratuita se convierte en plan pago'
  },
  subscription_upgrade: {
    group: 'saas',
    params: ['item_id', 'item_name', 'price', 'currency', 'value'],
    conversion: true,
    desc: 'Cuando el usuario mejora su plan de suscripción'
  },
  subscription_downgrade: {
    group: 'saas',
    params: ['item_id', 'item_name', 'price', 'currency', 'value'],
    desc: 'Cuando el usuario baja de plan de suscripción'
  },
  payment_failed: { group: 'saas', params: ['item_id', 'item_name', 'error_type'], desc: 'Falla un cobro de la suscripción' },
  subscription_cancel: { group: 'saas', params: ['item_id', 'item_name'], desc: 'Cuando el usuario cancela su suscripción' },
  // Adicionales (3)
  check_availability: {
    group: 'additional',
    params: ['section', 'item_id', 'item_name', 'content_type', 'method'],
    desc: 'Consulta de disponibilidad de un producto'
  },
  cookie_consent: { group: 'additional', params: ['section', 'status'], desc: 'El usuario acepta o rechaza las cookies' },
  error: { group: 'additional', params: ['section', 'error_type', 'description'], desc: 'Cuando ocurre un error visible para el usuario' },
  // Añadido por Argoz (ajuste 5)
  scroll: { group: 'argoz', params: ['section', 'percent_scrolled'], desc: 'Scroll profundo en contenido (lectura)' }
};
const kindOf = g => (g === 'ecommerce' ? 'ecommerce' : g === 'ga4' ? 'standard' : 'custom');

const NAME = /^[a-z][a-z0-9_]{0,39}$/;
// Catálogo efectivo del sitio: base + propio. Lo propio puede añadir eventos/parámetros o sumar parámetros a un evento base
// (el ecommerce no admite parámetros fuera de GA4). "disabled" desactiva eventos base que no sean de ecommerce.
export function catalogFor(cfg) {
  const c = cfg?.catalog || {},
    events = Object.create(null),
    params = Object.create(null); // sin prototipo: "constructor" no es un evento
  for (const [k, p] of Object.entries(STD_PARAMS)) if (p.scope !== 'user') params[k] = p;
  for (const [k, p] of Object.entries(c.params || {}))
    if (NAME.test(k) && !STD_PARAMS[k])
      params[k] = {
        type: p.type === 'number' ? 'number' : 'text',
        desc: p.desc || '',
        values: Array.isArray(p.values) ? p.values.map(String) : undefined,
        custom: true
      };
  const disabled = new Set(c.disabled || []);
  for (const [k, e] of Object.entries(STD_EVENTS))
    if (!disabled.has(k) || e.group === 'ecommerce') events[k] = { ...e, kind: kindOf(e.group), params: [...e.params], std: true };
  for (const [k, e] of Object.entries(c.events || {})) {
    if (!NAME.test(k)) continue;
    const extra = (e.params || []).filter(p => params[p] && p !== 'items');
    if (events[k]) {
      if (events[k].group !== 'ecommerce') events[k].params = [...new Set([...events[k].params, ...extra])];
      if (e.desc) events[k].note = e.desc;
    } else
      events[k] = { group: 'site', kind: 'custom', params: extra, desc: e.desc || '', conversion: e.conversion === true, custom: true };
  }
  return { events, params };
}

// Versión compacta para el prompt.
export function catalogPrompt(cat) {
  const ev = Object.entries(cat.events)
    .map(
      ([k, e]) =>
        `${k}${e.conversion ? ' [conversion]' : ''}: ${e.desc}${e.note ? ' — ' + e.note : ''} | params: ${e.params.join(', ') || '(none)'}${e.req?.length ? ' | required: ' + e.req.join(', ') : ''}`
    )
    .join('\n');
  const own = Object.entries(cat.params)
    .filter(([, p]) => p.custom || p.values)
    .map(([k, p]) => `${k} (${p.type}): ${p.desc}${p.values ? ' | allowed values: ' + p.values.join(', ') : ''}`)
    .join('\n');
  return `EVENT CATALOG (the ONLY allowed event names):\n${ev}\n${own ? 'PARAMS WITH RULES:\n' + own + '\n' : ''}items[] fields (GA4; each item needs item_id or item_name): ${ITEM_FIELDS.join(', ')}
HOUSE CONVENTION: section = page type, ALWAYS {"source":"section"} (Argoz fills it per page); sub_section = zone of the click, ALWAYS {"source":"zone"}; option = text/name of the clicked element, usually {"source":"element"}.`;
}

// Hace cumplir el catálogo: quita parámetros no permitidos para el evento, campos de items no GA4 y valores no permitidos.
// section y sub_section siempre se leen con sus fuentes fijas.
export function enforce(event, params, cat) {
  const e = cat.events[event];
  if (!e) return null;
  const out = {};
  for (const [k, v] of Object.entries(params || {})) {
    if (!e.params.includes(k)) continue;
    const def = cat.params[k];
    if (def?.values && k !== 'section' && v?.source === 'const' && !def.values.includes(String(v.value))) continue;
    if (k === 'items' && v && typeof v === 'object') {
      const keep = o => Object.fromEntries(Object.entries(o || {}).filter(([f]) => ITEM_FIELDS.includes(f)));
      if (v.source === 'rows') out[k] = { ...v, of: keep(v.of) };
      else if (v.source === 'array') out[k] = { ...v, of: (v.of || []).map(keep).filter(o => Object.keys(o).length) };
      else out[k] = v;
      continue;
    }
    out[k] = v;
  }
  if (e.params.includes('section')) out.section = { source: 'section' };
  if (e.params.includes('sub_section')) out.sub_section = { source: 'zone' };
  return out;
}

// Validación del catálogo propio que guarda el usuario.
export function validateCustom(c) {
  const errs = [];
  if (!c || typeof c !== 'object') return ['el catálogo debe ser un objeto'];
  for (const k of Object.keys(c.events || {})) if (!NAME.test(k)) errs.push(`nombre de evento inválido: ${k} (snake_case, hasta 40)`);
  for (const k of Object.keys(c.params || {})) if (!NAME.test(k)) errs.push(`nombre de parámetro inválido: ${k}`);
  for (const [k, x] of [...Object.entries(c.events || {}), ...Object.entries(c.params || {})])
    if (!x || typeof x !== 'object' || (x.params && !Array.isArray(x.params))) return [...errs, `definición inválida: ${k}`];
  const known = new Set([...Object.keys(STD_PARAMS).filter(k => STD_PARAMS[k].scope !== 'user'), ...Object.keys(c.params || {})]);
  for (const [k, e] of Object.entries(c.events || {}))
    for (const p of e.params || []) {
      if (STD_PARAMS[p]?.scope === 'user') errs.push(`${p} describe al usuario: no puede ir en el evento ${k}`);
      else if (!known.has(p)) errs.push(`el evento ${k} usa el parámetro ${p}, que no está en el catálogo`);
    }
  for (const k of Object.keys(c.events || {}))
    if (STD_EVENTS[k]?.group === 'ecommerce' && (c.events[k].params || []).length)
      errs.push(`${k} es de ecommerce GA4: su estructura no se cambia`);
  for (const k of c.disabled || []) if (STD_EVENTS[k]?.group === 'ecommerce') errs.push(`${k} es de ecommerce GA4: no se puede desactivar`);
  return errs;
}
