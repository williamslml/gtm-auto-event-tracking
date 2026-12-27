// ===== Datos y API =====
// Enlaces de un solo uso: activar (`npm run access`) o aceptar una invitación. Van tras el #, que el navegador no envía a ningún servidor,
// y se quita de la dirección al abrirlo.
const accessLink = (location.hash.match(/^#activar=(.+)/) || [])[1],
  inviteLink = (location.hash.match(/^#invitacion=(.+)/) || [])[1];
if (accessLink || inviteLink) history.replaceState(null, '', location.pathname + location.search);
// Con el dashboard ya abierto en esa pestaña, el navegador solo cambia el # y no recarga.
addEventListener('hashchange', () => /^#(activar|invitacion)=/.test(location.hash) && location.reload());
// Instalar como app: Chrome y Edge avisan cuando se puede y guardan aquí su diálogo. Los demás navegadores solo lo permiten desde su menú.
let installer = null;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installer = e;
  drawInstall();
});
addEventListener('appinstalled', () => {
  installer = null;
  toast('Argoz ya tiene su icono');
  drawInstall(true);
});
localStorage.removeItem('argoz_tok'); // la clave que guardaban las versiones anteriores
let site = new URLSearchParams(location.search).get('site') || localStorage.getItem('argoz_site') || '';
let catGroup = 'all',
  catTab = 'used',
  view = location.hash.slice(1) || 'events',
  filter = 'review',
  query = '',
  sel = null,
  catQuery = '';
let inst = 'gtm',
  HE = {},
  HOOK = {},
  CAPS = new Set(),
  items = [],
  CFG = {},
  CAT = null,
  CG = {},
  AI = {},
  aiNew = '',
  aiModels = [],
  aiProof = null,
  PAGES = { rules: [], paths: [] },
  HEALTH = {},
  SITES = [],
  cgConnecting = false,
  ME = null,
  loading = true, // los datos del sitio elegido aún no están: ninguna vista se pinta con los de otro
  failed = false,
  loads = 0;
// Sin sesión (demo, o en local sin clave) no hay papeles. La API comprueba siempre el permiso: aquí solo se oculta lo que no se puede usar.
const boss = () => !ME || ME.role === 'owner',
  readOnly = () => !!ME && ME.role === 'viewer';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Modo demo (?demo=1): datos de ejemplo en memoria (dashboard-demo.js), sin backend ni token. Para trabajar el frontend.
const DEMO = new URLSearchParams(location.search).has('demo');
const F = DEMO
  ? (u, o = {}) => window.ArgozDemo.fetch(u, o)
  : async (u, o = {}) => {
      const r = await fetch(u, o);
      if (r.status !== 401) return r;
      // La sesión terminó: lo que estaba a medias se abandona y se muestra la entrada.
      await loadAccess();
      if (!$('access')) showLogin();
      return new Promise(() => {});
    };
const loadScript = src =>
  new Promise((ok, ko) => {
    const sc = document.createElement('script');
    sc.src = src;
    sc.onload = ok;
    sc.onerror = ko;
    document.head.appendChild(sc);
  });
// Las pantallas de acceso solo se cargan cuando hacen falta.
let accessLoading;
const loadAccess = () => (accessLoading ||= Promise.all(['/webauthn.js', '/access.js'].map(loadScript)));
const A = (p, id = site) => '/api/' + p + (p.includes('?') ? '&' : '?') + 'site=' + encodeURIComponent(id);
// Un dato dañado que ya está guardado puede traer su propio toString: se quita, porque rompería cualquier texto que lo use.
const harmless = (k, v) => (['toString', 'valueOf', 'toJSON'].includes(k) ? undefined : v);
const UNREACHABLE = 'No se pudo conectar con Argoz. Revisa tu conexión y vuelve a intentarlo.';
// Toda llamada a la API: devuelve los datos o falla con un mensaje para la persona. Un fallo interno no se le muestra tal cual.
async function call(url, o) {
  const r = await F(url, o).catch(() => null);
  if (!r) throw new Error(UNREACHABLE);
  let data = null;
  try {
    data = JSON.parse(await r.text(), harmless);
  } catch (e) {
    if (r.ok) throw new Error(UNREACHABLE);
  }
  if (r.ok) return data;
  throw new Error(
    r.status !== 500 && data && data.error ? data.error : 'Argoz no pudo completar la acción. Vuelve a intentarlo en un momento.'
  );
}
const getJ = (p, id) => call(A(p, id));
// Cambia datos del sitio `id`: siempre el sitio del que salieron, aunque mientras tanto se elija otro.
const send = (method, p, b, id) => call(A(p, id), { method, body: JSON.stringify(b || {}) });
// Una acción cada vez. Si falla se dice por qué y se vuelve a pintar lo que hay guardado.
let busy = false;
async function once(work, repaint) {
  if (busy) return render(); // ya hay una en curso: el control vuelve a mostrar lo guardado
  busy = true;
  document.querySelector('.main').setAttribute('aria-busy', 'true');
  try {
    await work();
  } catch (e) {
    toast(e.message, true);
    if (repaint) await repaint();
  } finally {
    busy = false;
    document.querySelector('.main').removeAttribute('aria-busy');
  }
}
// Vuelve a pintar sin perder el foco ni la posición de la lista. Si el control ya no está, el foco pasa al evento elegido o al contenido.
const sameControl = el =>
  [el.tagName, el.id, ...['onclick', 'onchange', 'data-k', 'data-o', 'data-p'].map(a => el.getAttribute(a))].join('|');
function keeping(paint) {
  const el = document.activeElement,
    kept = el && el !== document.body && $('content').contains(el) ? sameControl(el) : null,
    top = $('lb') ? $('lb').scrollTop : 0;
  paint();
  if ($('lb')) $('lb').scrollTop = top;
  if (!kept || document.activeElement !== document.body) return;
  const next =
    [...$('content').querySelectorAll('button,input,select,textarea,[tabindex]')].find(x => sameControl(x) === kept) ||
    document.querySelector('.it.on') ||
    $('content');
  next.focus({ preventScroll: true });
}
// Tooltip propio (el nativo tarda y queda cortado dentro de tablas con overflow): cualquier elemento con data-tip.
const tip = t => `<span class="tip" tabindex="0" data-tip="${esc(t)}">${ic('info')}</span>`;
const tipbox = document.createElement('div');
tipbox.id = 'tipbox';
tipbox.setAttribute('role', 'tooltip');
document.body.appendChild(tipbox);
function showTip(el) {
  tipbox.textContent = el.getAttribute('data-tip');
  tipbox.classList.add('on');
  const r = el.getBoundingClientRect(),
    b = tipbox.getBoundingClientRect();
  let y = r.top - b.height - 8;
  if (y < 8) y = r.bottom + 8;
  tipbox.style.left = Math.max(8, Math.min(r.left + r.width / 2 - b.width / 2, innerWidth - b.width - 8)) + 'px';
  tipbox.style.top = y + 'px';
}
const hideTip = () => tipbox.classList.remove('on');
['mouseover', 'focusin'].forEach(t =>
  document.addEventListener(t, e => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    el ? showTip(el) : hideTip();
  })
);
document.addEventListener('scroll', hideTip, true);
document.addEventListener('mousedown', hideTip);
// Toast único: "Evento aprobado", "Ajuste guardado"… con punto verde (bien) o rojo (error).
function toast(t, bad) {
  const e = $('toast');
  e.textContent = '';
  const d = document.createElement('span');
  d.className = 'dot ' + (bad ? 'red' : 'green');
  e.appendChild(d);
  e.appendChild(document.createTextNode(t));
  e.classList.add('on');
  clearTimeout(e._t);
  e._t = setTimeout(() => e.classList.remove('on'), 2400);
}
// Aviso único: título (qué pasa) + una línea visible (por qué / qué hacer) + acciones.
// kind: 'action' = requiere tu acción (ámbar) · 'problem' = problema (rojo) · 'info' = informativo (gris).
// Versión de una línea para la columna de la lista.
function notice(kind, text, why, link) {
  return `<div class="ntc ${kind}"${why ? ` data-tip="${esc(why)}"` : ''}>${ic(kind === 'info' ? 'info' : 'warn')}<span>${esc(text)}</span>${link || ''}</div>`;
}
function callout(kind, title, text, actions) {
  return `<div class="call ${kind}">${ic(kind === 'info' ? 'info' : 'warn')}<div class="call-m"><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}${actions ? `<div class="call-a">${actions}</div>` : ''}</div></div>`;
}

// ===== Lenguaje para personas =====
const PA = {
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
const SEC = {
  home: 'Inicio',
  listado: 'Listado',
  producto: 'Producto',
  carrito: 'Carrito',
  checkout: 'Pago',
  confirmacion: 'Confirmación',
  articulo: 'Artículo',
  contacto: 'Contacto',
  cuenta: 'Cuenta',
  busqueda: 'Búsqueda',
  otra: 'Otra'
};
const TAG = {
  a: 'Enlace',
  button: 'Botón',
  input: 'Botón',
  form: 'Formulario',
  route: 'Página',
  img: 'Imagen',
  video: 'Video',
  iframe: 'Iframe',
  select: 'Selector',
  scroll: 'Lectura'
};
// Estados y etiquetas: un solo vocabulario en el dashboard y el panel de depuración.
// Verde = funciona · ámbar = requiere tu acción · rojo = problema · gris = informativo.
const ST = {
  proposed: ['Pendiente', 'amber'],
  approved: ['Activo', 'green'],
  healed: ['Activo', 'green'],
  pending: ['En análisis', ''],
  ignored: ['Descartado', ''],
  rejected: ['Descartado', '']
};
// Nomenclatura: siempre el nombre real del evento (catálogo / nombre de salida), nunca una traducción.
const evName = e => e || 'Sin evento';
// Sin evento todavía (en análisis o descartado): se muestra qué es, p. ej. "Página /contacto" o "Botón “Ver teléfono”".
const title = i => (i.event ? nm(i) : (i.ctx || {}).tag === 'route' ? 'Página ' + ((i.ctx || {}).path || '/') : elLabel(i) || 'Elemento');
const nm = i => i.out || i.event;
const evDesc = e => (CAT && CAT.effective && CAT.effective.events[e] && CAT.effective.events[e].desc) || '';
const paName = p => PA[p] || p.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
// Qué elemento es, con un nombre legible según su tipo (sin la ruta: va aparte, en "Página").
function elLabel(i) {
  const c = i.ctx || {},
    t = String(c.text || '')
      .trim()
      .slice(0, 60),
    q = x => '“' + x + '”',
    h = c.heading ? ' ' + q(c.heading) : '';
  if (c.tag === 'route') return '';
  if (c.tag === 'form') {
    const id = typeof c.formId === 'string' ? c.formId.replace(/[-_]+/g, ' ').trim() : '';
    return (
      'Formulario' +
      (h || (/[a-záéíóúñ]{4,}/i.test(id) ? ' ' + q(id) : '')) +
      (Array.isArray(c.fields) && c.fields.length ? ` · ${c.fields.length} ${c.fields.length === 1 ? 'campo' : 'campos'}` : '')
    );
  }
  if (c.tag === 'list') {
    const n = (t.match(/\d+/) || [])[0];
    return 'Lista' + h + (n ? ` · ${n} elementos` : '');
  }
  if (c.tag === 'scroll') return 'Lectura de la página · ' + t.replace('%', ' %');
  if (c.tag === 'video')
    return 'Video · ' + ({ start: 'inicio', complete: 'final' }[t] || t.replace(/^progress\s*/, '').replace('%', ' %'));
  if (c.tag === 'change') return 'Filtro' + (t ? ' ' + q(t) : '');
  const kind =
    { a: 'Enlace', button: 'Botón', input: 'Botón', img: 'Imagen', iframe: 'Iframe', select: 'Selector', summary: 'Desplegable' }[c.tag] ||
    'Elemento';
  const g = c.group && Number(c.group.count) > 1 ? ` · 1 de ${c.group.count} opciones` : '';
  return kind + (t ? ' ' + q(t) : '') + g;
}
// Línea corta para la lista: elemento y página.
const where = i => {
  const c = i.ctx || {},
    p = c.path || '/';
  return c.tag === 'route' ? 'Página ' + p + (c.step ? ' · paso “' + c.step + '”' : '') : elLabel(i) + ' · ' + p;
};
// Quita las notas internas que la IA añade a su explicación.
// Duda real: la alternativa cambia el evento o los datos (las dudas idénticas no se muestran).
const doubt = i => !!i.review && !(i.review.event === i.event && JSON.stringify(i.review.params || {}) === JSON.stringify(i.params || {}));
const plain = r =>
  String(r || '')
    .replace(/\s*\(con \d+ ejemplos? aprobados? de otros sitios\)/g, '')
    .trim();
// Resumen de lo que envía una opción (para elegir en las dudas cuando el evento es el mismo).
const sends = (p, same) => {
  const k = Object.keys(p || {});
  return same ? (k.length ? k.join(', ') : 'Sin parámetros') : k.length ? k.length + ' parámetros' : 'Sin parámetros';
};
// De dónde sale cada dato, en palabras simples.
function from(s) {
  if (!s || typeof s !== 'object') return 'Desconocido';
  if (s.source === 'const') return 'Fijo';
  const alt = (s.or && s.or.length) || (s.fallbacks && s.fallbacks.length) ? ' (con respaldo)' : '';
  const m = {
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
  }[s.source];
  return esc((m || 'Página') + alt);
}

// ===== Navegación =====
const ICON = {
  overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  events: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  pages: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  docs: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  catalog: '<path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>',
  team: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/><circle cx="9" cy="7" r="4"/>',
  settings: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>'
};
const ic = n => `<svg class="i" viewBox="0 0 24 24">${ICON[n]}</svg>`;
const VIEWS = [
  ['events', 'Eventos'],
  ['docs', 'Catálogo'],
  ['pages', 'Páginas'],
  ['catalog', 'Knowledge'],
  ['settings', 'Ajustes']
];
function go(v) {
  view = v;
  history.replaceState(null, '', location.search + '#' + v);
  render();
  $('content').scrollTop = 0;
}
function setSite(v) {
  site = v;
  localStorage.setItem('argoz_site', v);
  history.replaceState(null, '', '?' + (DEMO ? 'demo=1&' : '') + 'site=' + encodeURIComponent(v) + '#' + view);
  loadAll();
}
const counts = () => {
  const n = { review: 0, active: 0, analyzing: 0, discarded: 0 };
  for (const g of groups()) {
    if (inTab(g, 'review')) n.review++;
    if (inTab(g, 'active')) n.active++;
    if (inTab(g, 'discarded')) n.discarded++;
    if (g.ana.length) n.analyzing++;
  }
  return n;
};

const render = () => keeping(draw);
function draw() {
  const n = counts();
  $('nav').innerHTML = VIEWS.map(
    ([k, l]) =>
      `<button class="${view === k ? 'on' : ''}" onclick="go('${k}')">${ic(k)}<span class="lb">${l}</span>${k === 'events' && n.review ? `<span class="count">${n.review}</span>` : ''}</button>`
  ).join('');
  $('tabbar').innerHTML = VIEWS.map(
    ([k, l]) =>
      `<button class="${view === k ? 'on' : ''}" onclick="go('${k}')" aria-current="${view === k ? 'page' : 'false'}"><span class="ti">${ic(k)}${k === 'events' && n.review ? '<i></i>' : ''}</span>${l}</button>`
  ).join('');
  $('title').textContent = VIEWS.find(x => x[0] === view)[1];
  $('crumbSite').textContent = siteLabel();
  $('crumbSel').value = $('siteSel').value = site;
  $('barActs').innerHTML = loading
    ? ''
    : view === 'docs'
      ? `<button class="btn" onclick="docExport('md')" data-tip="Para compartir o pegar en un documento">Exportar Markdown</button><button class="btn" onclick="docExport('csv')" data-tip="Para abrir en una hoja de cálculo">Exportar CSV</button>`
      : view === 'events' && n.review
        ? `<button class="btn" onclick="approveAll()">Aprobar todos</button>`
        : '';
  if (loading && view !== 'team')
    return failed ? blocked() : ($('content').innerHTML = '<div class="empty" style="padding-top:140px">Cargando…</div>');
  ({ events: rEvents, docs: rDocs, pages: rPages, catalog: rCatalog, settings: rSettings, team: () => rTeam() })[view]();
}
const siteLabel = () => (SITES.find(x => x.id === site) || {}).name || site;
// A quien solo mira no se le ofrecen cambios: los botones que guardan se quitan y los ajustes se ven sin poder tocarse.
const SAVES = /(^|\W)(act|gAct|choose|approveAll|toggle|saveCfgPatch|saveHook|testHook|saveFrames|setTest|saveAuto)\(/;
function lock() {
  for (const el of document.querySelectorAll('.main [onclick],.main [onchange],.main [onkeydown]')) {
    const call = ['onclick', 'onchange', 'onkeydown'].map(a => el.getAttribute(a) || '').join(' ');
    if (!SAVES.test(call)) continue;
    if (el.tagName === 'BUTTON' || el.tagName === 'A') el.remove();
    else el.disabled = true;
  }
  document.querySelectorAll('.main [data-save]').forEach(el => el.remove()); // botones de guardar que aún no se pueden pulsar
  document.querySelectorAll('#hook,#frames').forEach(el => (el.readOnly = true));
}

// ===== Eventos =====
// Un evento = nombre + conjunto de parámetros (punto 4). Cada elemento donde ocurre es una ubicación (variante) de ese evento:
// en GA4 se distinguen por los valores (section, content_type…), no por eventos distintos.
const defOf = e => CAT && CAT.effective && CAT.effective.events[e];
const isOn = i => i.status === 'approved' || i.status === 'healed';
const isOff = i => i.status === 'rejected' || i.status === 'ignored';
const gkey = i =>
  i.event
    ? i.event +
      '|' +
      Object.keys(i.params || {})
        .sort()
        .join(',')
    : 'fp:' + i.fp;
function groups() {
  const m = new Map();
  for (const i of items) {
    const k = gkey(i);
    if (!m.has(k)) m.set(k, { key: k, v: [] });
    m.get(k).v.push(i);
  }
  for (const g of m.values()) {
    g.rep = g.v.find(isOn) || g.v.find(i => i.status === 'proposed') || g.v[0];
    g.on = g.v.filter(isOn);
    g.prop = g.v.filter(i => i.status === 'proposed');
    g.off = g.v.filter(isOff);
    g.ana = g.v.filter(i => i.status === 'pending');
  }
  return [...m.values()];
}
const inTab = (g, f) =>
  f === 'review'
    ? g.prop.length + g.ana.length > 0 || g.on.some(doubt)
    : f === 'active'
      ? g.on.length > 0
      : f === 'discarded'
        ? g.off.length > 0 && !g.on.length && !g.prop.length
        : true;
const visible = () =>
  groups()
    .filter(g => inTab(g, filter))
    .sort((a, b) => (!!a.ana.length && !a.prop.length) - (!!b.ana.length && !b.prop.length) || b.v.length - a.v.length);
// Obligatorios de GA4 que faltan (los de pasos anteriores del embudo se completan en el navegador con la memoria).
function gapsOf(i) {
  const req = (defOf(i.event) || {}).req || [],
    later = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/.test(i.event);
  const gaps = req.filter(f => !(i.params || {})[f]),
    mem = later ? gaps.filter(f => f !== 'transaction_id') : [];
  return { mem, miss: gaps.filter(f => !mem.includes(f)) };
}
const incomplete = i => !!i.event && gapsOf(i).miss.length > 0;
let dataView = localStorage.getItem('argoz_dataview') || 'plain'; // 'plain' (tabla) o 'dl' (dataLayer): se recuerda
// Salud (punto 3): ok · problemas · caido, por ubicación activa; el grupo toma la peor.
const healthOf = i => (HE && HE[i.fp]) || { state: 'ok', reason: 'Se envía correctamente' };
const HS = { ok: ['Correcto', 'green'], problemas: ['Inestable', 'amber'], caido: ['Caído', 'red'] };
function gHealth(g) {
  const hs = g.on.map(healthOf);
  return hs.find(h => h.state === 'caido') || hs.find(h => h.state === 'problemas') || hs[0] || null;
}

function onboarding() {
  const step = (done, n, t, d, btn) =>
    `<div class="step ${done ? 'done' : ''}"><span class="num">${n}</span><div class="grow"><b>${t}</b><span>${d}</span></div>${!done && btn ? btn : ''}</div>`;
  return `<div class="page" style="max-width:640px;padding-top:56px">
    <div class="head"><h2>Inicio</h2></div>
    <div class="card">
      ${step(CG.connected || AI.active, 1, 'Conecta una IA', 'Con tu cuenta de ChatGPT o la clave de otro proveedor.', `<button class="btn primary" onclick="go('settings')">Conectar</button>`)}
      ${step(items.length > 0, 2, 'Instala el script', 'Una línea, en el código o en GTM.', `<button class="btn" onclick="go('settings')">Instalar</button>`)}
      ${step(
        items.some(i => i.event),
        3,
        'Navega tu sitio',
        'Los eventos aparecerán aquí en minutos.',
        ''
      )}
    </div></div>`;
}
function rEvents() {
  if (!items.length) {
    $('content').innerHTML = onboarding();
    return;
  }
  const n = counts();
  if (filter === 'review' && !n.review && n.active) filter = 'active';
  const seg = [
    ['review', 'Pendientes', n.review],
    ['active', 'Activos', n.active]
  ].concat(n.discarded || filter === 'discarded' ? [['discarded', 'Descartados', n.discarded]] : []);
  const bad = groups().filter(g => {
    const h = gHealth(g);
    return h && h.state !== 'ok';
  }).length;
  const rd = HE && HE.__site && HE.__site.redesign;
  const warn = rd
    ? notice('info', 'Posible rediseño', `${HE.__site.down} eventos dejaron de aparecer. Argoz los recupera solo.`)
    : !CG.connected && !AI.active
      ? notice('action', 'Sin IA conectada', 'Argoz no analizará acciones nuevas.', `<button onclick="go('settings')">Conectar</button>`)
      : HEALTH.full
        ? notice(
            'info',
            'Límite de hoy alcanzado',
            'Argoz dejó de guardar señales nuevas hasta mañana. Los eventos activos siguen funcionando.'
          )
        : HEALTH.error
          ? notice('problem', 'Falló el último análisis', 'Se reintentará solo.')
          : bad
            ? notice(
                'problem',
                `${bad} ${bad === 1 ? 'evento con problemas' : 'eventos con problemas'}`,
                'Eventos activos que no se están enviando bien.',
                filter !== 'active' ? `<button onclick="filter='active';render()">Ver</button>` : ''
              )
            : '';
  $('content').innerHTML = `<div class="split">
    <div class="list">
      <div class="list-tools">
        <div class="ltabs" style="align-items:center">${seg.map(([k, l, c]) => `<button class="${filter === k ? 'on' : ''}" onclick="filter='${k}';phoneDetail=false;render()">${l}<span class="cnt">${c}</span></button>`).join('')}<span class="grow"></span>${tip('Atajos: ↑ ↓ para moverte, A para aprobar, D para descartar.')}</div>
        ${warn}
      </div>
      <div class="list-body" id="lb"></div>
    </div>
    <div class="detail" id="det"></div></div>`;
  rList();
}
// Marca principal de cada fila (solo la más importante).
// El sitio ya envía un evento con este nombre (comparación sin mayúsculas).
// El sitio ya envía un evento con este nombre. Misma estructura (mismos parámetros) = Duplicado; otros parámetros = Similar.
const dupPolicy = () => CFG.duplicate_policy || (CFG.dedupe_site === false ? 'replace' : 'skip');
const siteHas = g => {
  if (!g.rep.event) return null;
  const name = String(nm(g.rep)).toLowerCase(),
    keys = Object.keys(g.rep.params || {})
      .filter(k => k !== 'source')
      .sort()
      .join(',');
  const L = (HEALTH.site_events || [])
    .map(x => (typeof x === 'string' ? { n: x, k: null } : x))
    .filter(x => x && String(x.n).toLowerCase() === name);
  if (!L.length) return null;
  return L.some(x => x.k && x.k.join(',') === keys) ? { kind: 'dup', n: L[0].n } : { kind: 'name', n: L[0].n };
};
const dupBadge = d =>
  dupPolicy() === 'replace'
    ? `<span class="badge ${d.kind === 'dup' ? 'red' : 'amber'}" data-tip="${esc('El sitio también envía “' + d.n + '” y Argoz lo envía igualmente. Desactiva el del sitio para no contarlo dos veces.')}">${d.kind === 'dup' ? 'Duplicado' : 'Similar'}</span>`
    : d.kind === 'dup'
      ? `<span class="badge red" data-tip="${esc('El sitio ya envía “' + d.n + '” con los mismos parámetros. Argoz no lo duplica en la página, pero conviene descartarlo aquí.')}">Duplicado</span>`
      : `<span class="badge amber" data-tip="${esc('El sitio envía “' + d.n + '” con otros parámetros. Revisa si es el mismo evento antes de aprobarlo.')}">Similar</span>`;
// Una etiqueta por fila, por prioridad: primero problemas (rojo), luego lo que requiere tu acción (ámbar), luego informativo (gris).
function gFlag(g) {
  const d = siteHas(g),
    h = gHealth(g);
  if (g.prop.some(incomplete)) return '<span class="badge red" data-tip="Falta un parámetro obligatorio: no se enviará">Incompleto</span>';
  if (d && d.kind === 'dup') return dupBadge(d);
  if (filter === 'active' && h && h.state === 'caido') return `<span class="badge red" data-tip="${esc(h.reason)}">${HS.caido[0]}</span>`;
  if (g.on.some(doubt))
    return '<span class="badge amber" data-tip="La receta activa dejó de leer un dato: elige si usas la nueva">Por decidir</span>';
  if (g.prop.some(doubt))
    return '<span class="badge amber" data-tip="La IA propuso dos eventos distintos para esta acción: elige cuál usar">Por decidir</span>';
  if (d && g.prop.length) return dupBadge(d);
  if (filter === 'active' && h && h.state === 'problemas')
    return `<span class="badge amber" data-tip="${esc(h.reason)}">${HS.problemas[0]}</span>`;
  if (filter === 'review' && g.on.length && g.prop.length)
    return '<span class="badge amber" data-tip="El evento ya está activo; hay ubicaciones nuevas por revisar">Pendiente</span>';
  if (!g.prop.length && g.ana.length && !g.on.length) return '<span class="badge">En análisis</span>';
  return '';
}
function gSub(g) {
  if (g.v.length === 1) return where(g.v[0]);
  const paths = [...new Set(g.v.map(i => (i.ctx || {}).path || '/'))];
  return `${g.v.length} ubicaciones · ${paths.slice(0, 2).join(', ')}${paths.length > 2 ? '…' : ''}`;
}
function rList() {
  const list = visible();
  if (!list.some(g => g.key === sel)) sel = list[0] && list[0].key;
  $('lb').innerHTML =
    list
      .map(g => {
        const st = g.on.length ? 'green' : g.prop.length ? 'amber' : '';
        return `<button class="it ${g.key === sel ? 'on' : ''}" data-k="${esc(g.key)}" onclick="pick(this.dataset.k)"><span class="dot ${st}"></span><div class="it-m"><div class="it-t ${g.rep.event ? 'evn' : ''}">${esc(title(g.rep))}</div><div class="it-s">${esc(gSub(g))}</div></div>${gFlag(g)}</button>`;
      })
      .join('') ||
    `<div class="empty"><b>${{ review: 'Sin pendientes', active: 'Sin eventos activos', discarded: 'Sin descartados' }[filter]}</b>${{ review: 'Los nuevos aparecerán aquí.', active: 'Aprueba eventos pendientes.', discarded: '' }[filter]}</div>`;
  if (phoneDetail && isPhone() && sel) {
    const sp = document.querySelector('.split');
    sp && sp.classList.add('show-detail');
  }
  rDetail();
}
const isPhone = () => matchMedia('(max-width:767px)').matches;
let phoneDetail = false; // en móvil: se está viendo el detalle (se mantiene al aprobar y pasar al siguiente)
function closeDetail() {
  phoneDetail = false;
  const sp = document.querySelector('.split');
  sp && sp.classList.remove('show-detail');
  const a = document.querySelector('.it.on');
  a && a.scrollIntoView({ block: 'nearest' });
}
function pick(k) {
  if (isPhone()) {
    phoneDetail = true;
    const sp = document.querySelector('.split');
    sp && sp.classList.add('show-detail');
  }
  sel = k;
  document.querySelectorAll('.it').forEach(b => b.classList.toggle('on', b.dataset.k === k));
  const a = document.querySelector('.it.on');
  a && a.scrollIntoView({ block: 'nearest' });
  rDetail();
  $('det').scrollTop = 0;
}
function setView(v) {
  dataView = v;
  localStorage.setItem('argoz_dataview', v);
  rDetail();
}
const showVal = v =>
  v === UNK || v == null
    ? '<span class="dl-unk">al disparar</span>'
    : Array.isArray(v)
      ? (() => {
          const f = v[0] || {},
            n = f.item_name !== undefined && f.item_name !== UNK ? f.item_name : f.item_id;
          return n != null && n !== UNK
            ? `<b>“${esc(n)}”</b>${v.length > 1 ? ` <span class="muted">+${v.length - 1}</span>` : ''}`
            : `${v.length} ${v.length === 1 ? 'producto' : 'productos'}`;
        })()
      : `<b>${esc(typeof v === 'number' ? v : '“' + v + '”')}</b>`;

// ---- Ver en el sitio (punto 6): avisos según el tipo de página y permiso firmado para capturar ----
const secOfPath = p => (items.find(x => x.ctx && x.ctx.tag === 'route' && x.ctx.path === p && x.section) || {}).section;
const NEEDS = {
  confirmacion: 'Solo existe tras completar la acción (por ejemplo, un pago): puede que no se vea.',
  carrito: 'Necesita productos en el carrito.',
  checkout: 'Necesita productos en el carrito o pasos previos.',
  cuenta: 'Necesita iniciar sesión en el sitio.'
};
const realPath = i => (i.ctx || {}).example || (i.ctx || {}).path || '/';
function viewNote(i) {
  const sec = i.ctx && i.ctx.tag === 'route' ? i.section : secOfPath((i.ctx || {}).path);
  return NEEDS[sec] || '';
}
function viewBtn(i, small) {
  const org = (HEALTH.install || {}).origin;
  if (!org)
    return `<span data-tip="Aún no se conoce la dirección del sitio: aparecerá cuando el script envíe datos"><button class="btn ghost ${small ? 'sm' : ''}" disabled>Ver ↗</button></span>`;
  const note = viewNote(i),
    t =
      (i.ctx && i.ctx.tag === 'route'
        ? 'Abre esta página con el panel de depuración.'
        : 'Abre la página con el elemento marcado y el panel de depuración. Desde ahí puedes probar el evento y capturarla.') +
      (note ? ' ' + note : '');
  return `<button class="btn ghost ${small ? 'sm' : ''}" data-tip="${esc(t)}" onclick="openSite('${esc(i.fp)}')">${small ? 'Ver ↗' : 'Ver en el sitio ↗'}</button>`;
}
// La dirección del sitio sale de sus señales, y cualquiera puede enviarlas con otro dominio. Si hay más de uno y no está fijado
// cuáles son los del sitio, decide la persona (se recuerda): la página que se abre recibe permiso para guardar una captura.
function siteOrigin(then) {
  const main = (HEALTH.install || {}).origin,
    k = 'argoz_origin_' + site,
    seen = (HEALTH.origins || []).map(o => o.origin).filter(o => !(CFG.test_origins || []).includes(o)),
    chosen = localStorage.getItem(k);
  if (!main || seen.length < 2 || (CFG.origins || []).includes(main)) return then(main);
  if (seen.includes(chosen)) return then(chosen);
  choice('¿Cuál es la dirección de tu sitio?', 'Llegan señales de varias. Elige la tuya: si no reconoces alguna, no la abras.', seen, o => {
    localStorage.setItem(k, o);
    then(o);
  });
}
const openSite = fp => new Promise(done => siteOrigin(org => done(openAt(fp, org))));
async function openAt(fp, org) {
  const i = items.find(x => x.fp === fp);
  if (!i || !org) return;
  const p = realPath(i),
    u = new URL(org + p),
    sec = i.ctx && i.ctx.tag === 'route' ? i.section : secOfPath((i.ctx || {}).path);
  if (u.origin !== org) return; // la ruta llega de fuera: «@otro.com» llevaría a otro sitio
  const w = window.open('about:blank', '_blank'); // se abre ya (sin bloqueo de ventanas emergentes) y luego se dirige
  u.searchParams.set('argoz_debug', '1'); // el panel muestra si el evento se dispara y con qué datos; dura lo que esa pestaña
  if (!(i.ctx && i.ctx.tag === 'route')) {
    u.searchParams.set('argoz_find', i.fp);
    u.searchParams.set('argoz_path', p);
    if (sec) u.searchParams.set('argoz_sec', sec);
    try {
      const r = await getJ('captoken?fp=' + encodeURIComponent(i.fp));
      if (r.t) u.searchParams.set('argoz_cap', r.t);
    } catch (e) {} // sin permiso de captura, la página se abre igual
  }
  if (w) {
    w.opener = null;
    w.location = u.toString();
  } else window.open(u.toString(), '_blank', 'noopener');
}
// Capturas guardadas (se cargan con la clave de administración y se muestran como imagen).
const capURL = {};
function capImgs() {
  document.querySelectorAll('img[data-cap]').forEach(async im => {
    const fp = im.dataset.cap,
      k = site + ':' + fp; // dos sitios pueden tener la misma huella
    if (capURL[k]) {
      im.src = capURL[k];
      return;
    }
    try {
      const r = await F(A('capture?fp=' + encodeURIComponent(fp)));
      if (r.ok) {
        capURL[k] = URL.createObjectURL(await r.blob());
        im.src = capURL[k];
      }
    } catch (e) {}
  });
}

function rDetail() {
  const g = groups().find(x => x.key === sel),
    d = $('det');
  if (!d) return;
  if (!g) {
    d.innerHTML = `<div class="empty" style="padding-top:120px"><b>Selecciona un evento</b>Verás qué mide y qué datos envía.</div>`;
    return;
  }
  const i = g.rep,
    def = defOf(i.event);
  const params = Object.entries(i.params || {}),
    { mem, miss } = gapsOf(i);
  const sim = i.event ? simData(i) : null,
    data = sim ? sim.ecommerce || sim.event_data || sim : {};
  const ready = g.prop.filter(v => !doubt(v) && !incomplete(v)),
    K = esc(g.key);
  // Acciones del evento (afectan a sus ubicaciones)
  let acts = '';
  if (!i.event) acts = '';
  else if (g.prop.length)
    acts =
      (ready.length
        ? `<button class="btn primary" onclick="gAct('${K}','approve')">${ready.length < g.prop.length || g.on.length ? 'Aprobar ' + (ready.length === 1 ? 'ubicación' : ready.length + ' ubicaciones') : 'Aprobar'}</button>`
        : `<span data-save data-tip="Resuelve las dudas o lo que falta antes de aprobar"><button class="btn primary" disabled>Aprobar</button></span>`) +
      `<button class="btn" onclick="gAct('${K}','reject')">Descartar</button>`;
  else if (g.on.length) acts = `<button class="btn" onclick="gAct('${K}','off')">Desactivar</button>`;
  else if (g.off.length) acts = `<button class="btn" onclick="gAct('${K}','restore')">Restaurar</button>`;
  const ask = (() => {
    const v = g.prop.find(doubt) || g.on.find(doubt);
    if (!v) return '';
    const fp = esc(v.fp),
      same = v.review.event === v.event;
    const opt = (use, ev, p, primary) =>
      `<button class="btn ${primary ? 'primary' : ''}" onclick="choose('${fp}','${use}')" data-tip="${esc(sends(p, true))}">${isOn(v) ? (use === 'current' ? 'Mantener la actual' : 'Usar la nueva') : same ? (use === 'current' ? 'Opción A' : 'Opción B') + ' · ' + esc(sends(p, true)) : 'Usar <span class="evn">' + esc(ev) + '</span>'}</button>`;
    return callout(
      'action',
      'Decisión',
      plain(v.review.reason) || 'La IA propuso dos eventos distintos para esta acción. Elige cuál usar.',
      opt('current', v.event, v.params, !isOn(v)) +
        (v.review.event !== 'ignore'
          ? opt('alternative', v.review.event, v.review.params, isOn(v))
          : `<button class="btn" onclick="act('${fp}','ignored')">No medir</button>`)
    );
  })();
  const st = g.on.length
    ? ['Activo', 'green']
    : g.prop.length
      ? ['Pendiente', 'amber']
      : g.off.length
        ? ['Descartado', '']
        : ['En análisis', ''];
  const h = gHealth(g);
  const vrow = v => {
    const s = ST[v.status] || [v.status, ''],
      hv = isOn(v) ? healthOf(v) : null;
    const flag = doubt(v)
      ? `<span class="badge amber" data-tip="${isOn(v) ? 'La receta activa dejó de leer un dato: elige si usas la nueva' : 'La IA propuso dos eventos distintos para esta acción: elige cuál usar'}">Por decidir</span>`
      : incomplete(v)
        ? '<span class="badge red">Incompleto</span>'
        : hv && hv.state !== 'ok'
          ? `<span class="badge ${HS[hv.state][1]}" data-tip="${esc(hv.reason)}">${HS[hv.state][0]}</span>`
          : '';
    const small =
      v.status === 'proposed' && !doubt(v) && !incomplete(v) && g.v.length > 1
        ? `<button class="btn sm" onclick="act('${esc(v.fp)}','approved')">Aprobar</button><button class="btn sm ghost" onclick="act('${esc(v.fp)}','rejected')">Descartar</button>`
        : isOn(v) && g.v.length > 1
          ? `<button class="btn sm ghost" onclick="act('${esc(v.fp)}','rejected')">Desactivar</button>`
          : isOff(v) && g.v.length > 1
            ? `<button class="btn sm ghost" onclick="act('${esc(v.fp)}','pending')">Restaurar</button>`
            : '';
    return `<div class="loc">${CAPS.has(v.fp) ? `<img class="cap" data-cap="${esc(v.fp)}" alt="Captura de ${esc(elLabel(v) || 'la página')}">` : ''}<div class="loc-m"><div class="loc-t"><span class="dot ${s[1]}"></span><span class="mono">${esc((v.ctx || {}).path || '/')}</span>${flag}</div><div class="loc-s">${esc(elLabel(v) || 'Vista de la página')} · ${esc(s[0])}</div></div><div class="loc-a">${small}${viewBtn(v, true)}</div></div>`;
  };
  d.innerHTML = `<div class="d-top"><button class="back" onclick="closeDetail()">← Eventos</button><div class="d-head"><div class="d-title"><h2 class="${i.event ? 'evn' : ''}">${esc(title(i))}</h2>${i.reason ? tip('Motivo: ' + plain(i.reason)) : ''}</div><span class="grow"></span><div class="acts">${acts}</div></div>
    <p class="d-desc">${esc(evDesc(i.event) || (i.event ? '' : 'En análisis.'))}</p>
    <dl class="meta">
      <dt>Estado</dt><dd><span class="dot ${st[1]}"></span>${st[0]}${g.on.length && g.prop.length ? ` · ${g.prop.length} ${g.prop.length === 1 ? 'ubicación nueva' : 'ubicaciones nuevas'} por revisar` : ''}</dd>
      ${def && def.conversion ? `<dt>Tipo</dt><dd><span class="u" data-tip="${esc('Objetivo en GA4. ' + (i.confirm ? (i.confirm.from ? 'Solo cuenta si el visitante llega tras una acción.' : 'Solo cuenta si el envío se confirma.') : ''))}">Conversión</span></dd>` : ''}
      ${h ? `<dt>Salud</dt><dd><span class="dot ${HS[h.state][1]}"></span>${HS[h.state][0]} · <span class="muted">${esc(h.reason)}</span></dd>` : ''}
      <dt>Ubicaciones</dt><dd>${g.v.length}</dd>
      ${siteHas(g) ? `<dt>Conflicto</dt><dd><span>Tu sitio ya envía <span class="evn">${esc(nm(i))}</span> ${siteHas(g).kind === 'dup' ? 'con los mismos parámetros' : 'con otros parámetros'}</span></dd>` : ''}</dl></div>
    <div class="detail-in">
    ${miss.length ? callout('problem', 'Incompleto', 'No se enviará: falta ' + miss.join(', ') + ', un dato obligatorio de GA4.') : ''}
    ${ask}
    <div class="lbl" style="display:flex;align-items:center">Ubicaciones${tip('Cada ubicación lee los datos desde su propio lugar. Si una nueva lee lo mismo, se suma sola al evento activo.')}</div>
    <div class="locs">${g.v.map(vrow).join('')}</div>
    ${
      i.event
        ? `<div class="tabs2" style="align-items:center;margin-top:24px"><button class="${dataView === 'plain' ? 'on' : ''}" onclick="setView('plain')">Parámetros</button><button class="${dataView === 'dl' ? 'on' : ''}" onclick="setView('dl')" data-tip="Cómo lo recibe GTM">dataLayer</button><span class="grow"></span>${mem.length ? tip(mem.join(', ') + ': se completan con pasos anteriores (por ejemplo, al añadir al carrito).') : ''}${dataView === 'dl' ? tip('Valores de ejemplo con datos vistos en tu sitio.') : ''}</div>
      ${
        dataView === 'dl'
          ? `<pre class="dlj">${esc(JSON.stringify(sim, (k, v) => (v === UNK ? '(se lee al disparar)' : v), 2))}</pre>`
          : params.length
            ? `<div class="kv3"><div class="kh"><span>Parámetro</span><span>Ejemplo</span><span>Origen</span></div>${params.map(([k, s]) => `<div><div class="k"><span class="evn u" data-tip="${esc(paName(k))}">${esc(k)}</span></div><div class="x">${showVal(data[k])}</div><div class="v">${from(s)}</div></div>`).join('')}</div>`
            : '<p class="muted" style="font-size:13px">Sin parámetros.</p>'
      }
`
        : ''
    }
    </div>`;
  capImgs();
}
// Tras aprobar o descartar se pasa solo al siguiente de la lista.
function nextOf(k) {
  const l = visible(),
    j = l.findIndex(x => x.key === k);
  return (l[j + 1] || l[j - 1] || {}).key;
}
// Guarda la decisión de cada ubicación en el sitio del que salió. Si se eligió otro evento mientras tanto, se respeta.
async function decide(list, status, msg, next) {
  await once(async () => {
    const id = site,
      was = sel;
    for (const fp of list) await send('POST', 'status', { fp, status }, id);
    toast(msg);
    if (id === site && sel === was) sel = next;
    await refreshItems();
  }, refreshItems);
}
function act(fp, status) {
  const i = items.find(x => x.fp === fp),
    k = i && gkey(i),
    g = groups().find(x => x.key === k);
  const last = g && (status === 'approved' || status === 'rejected') && g.prop.length <= 1 && filter === 'review';
  return decide(
    [fp],
    status,
    {
      approved: 'Evento aprobado',
      rejected: 'Evento descartado',
      ignored: 'Evento descartado',
      pending: 'Evento restaurado · se volverá a analizar'
    }[status],
    last ? nextOf(k) : sel
  );
}
// Acción sobre todo el evento: aprobar las ubicaciones listas, descartar las pendientes, desactivar o restaurar.
function gAct(k, what) {
  if (readOnly()) return; // los atajos de teclado también llegan aquí
  const g = groups().find(x => x.key === k);
  if (!g) return;
  const list =
    what === 'approve' ? g.prop.filter(v => !doubt(v) && !incomplete(v)) : what === 'reject' ? g.prop : what === 'off' ? g.on : g.off;
  return decide(
    list.map(v => v.fp),
    { approve: 'approved', reject: 'rejected', off: 'rejected', restore: 'pending' }[what],
    {
      approve: 'Evento aprobado',
      reject: 'Evento descartado',
      off: 'Evento desactivado',
      restore: 'Evento restaurado · se volverá a analizar'
    }[what],
    filter !== 'all' && (what !== 'approve' || filter === 'review') ? nextOf(k) : sel
  );
}
async function choose(fp, use) {
  const i = items.find(x => x.fp === fp),
    next = nextOf(i && gkey(i)),
    id = site;
  await once(async () => {
    const was = sel;
    await send('POST', 'review', { fp, use }, id);
    await send('POST', 'status', { fp, status: 'approved' }, id);
    toast('Evento aprobado');
    if (id === site && sel === was) sel = next;
    await refreshItems();
  }, refreshItems);
}
function approveAll() {
  const ok = items.filter(i => i.status === 'proposed' && !doubt(i) && !i.sensitive && !incomplete(i)),
    rest = items.filter(i => i.status === 'proposed').length - ok.length;
  if (!ok.length) return toast('No hay eventos listos para aprobar', 1);
  const ng = new Set(ok.map(gkey)).size;
  modal(
    `Aprobar ${ng} ${ng === 1 ? 'evento' : 'eventos'}`,
    `Se enviarán a GTM.${rest ? ` ${rest} ${rest === 1 ? 'ubicación queda pendiente' : 'ubicaciones quedan pendientes'} (duda, dato sensible o incompleto).` : ''}`,
    'Aprobar',
    () =>
      decide(
        ok.map(i => i.fp),
        'approved',
        `${ng} ${ng === 1 ? 'evento aprobado' : 'eventos aprobados'}`,
        sel
      )
  );
}
// Safari no da el foco al botón que se pulsa: sin esto no se sabría a dónde devolverlo.
document.addEventListener(
  'click',
  e => {
    const b = e.target.closest('button');
    if (b && document.activeElement === document.body) b.focus({ preventScroll: true });
  },
  true
);
// Ventana sobre la página: retiene el foco, se cierra con Escape y al cerrarse lo devuelve a donde estaba. `box` es su contenido.
function dialog(box, close = () => {}) {
  const back = document.activeElement,
    m = document.createElement('div');
  m.className = 'modal';
  m.appendChild(box);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', box.querySelector('h3').textContent);
  const shut = () => {
      m.remove();
      document.removeEventListener('keydown', keys);
      if (back && back.isConnected) back.focus();
      close();
    },
    keys = e => {
      if (e.key === 'Escape') return shut();
      if (e.key !== 'Tab') return;
      const l = [...box.querySelectorAll('button,input,select,textarea,a[href]')].filter(x => !x.disabled),
        edge = e.shiftKey ? l[0] : l[l.length - 1];
      if (document.activeElement !== edge && box.contains(document.activeElement)) return;
      e.preventDefault();
      (e.shiftKey ? l[l.length - 1] : l[0]).focus();
    };
  m.onclick = e => {
    if (e.target === m || e.target.hasAttribute('data-x')) shut();
  };
  document.addEventListener('keydown', keys);
  document.body.appendChild(m);
  return shut;
}
function modal(title, body, okLabel, onOk) {
  const box = document.createElement('div');
  box.className = 'box';
  box.innerHTML = `<h3>${esc(title)}</h3><p>${body}</p><div class="row"><button class="btn" data-x>Cancelar</button><button class="btn primary" data-ok>${esc(okLabel)}</button></div>`;
  const shut = dialog(box);
  box.querySelector('[data-ok]').onclick = () => {
    shut();
    onOk();
  };
  box.querySelector('[data-ok]').focus();
}
// Elegir una opción de una lista corta.
function choice(title, text, options, onPick) {
  const box = document.createElement('div');
  box.className = 'box';
  box.innerHTML = `<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="ai-picks">${options.map(o => `<button class="ai-pick"><b>${esc(o)}</b></button>`).join('')}</div><div class="row" style="margin-top:18px"><button class="btn" data-x>Cancelar</button></div>`;
  const shut = dialog(box);
  box.querySelectorAll('.ai-pick').forEach((b, k) => (b.onclick = () => (shut(), onPick(options[k]))));
  box.querySelector('.ai-pick').focus();
}
// Atajos de teclado (para quien revisa muchos): ↑/↓ o J/K, A aprobar, D descartar.
document.addEventListener('keydown', e => {
  if (
    view !== 'events' ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '') ||
    document.querySelector('.modal')
  )
    return;
  const l = visible(),
    j = l.findIndex(x => x.key === sel),
    g = l[j];
  if (e.key === 'ArrowDown' || e.key === 'j') {
    e.preventDefault();
    l[j + 1] && pick(l[j + 1].key);
  } else if (e.key === 'ArrowUp' || e.key === 'k') {
    e.preventDefault();
    l[j - 1] && pick(l[j - 1].key);
  } else if ((e.key === 'a' || e.key === 'A') && g && g.rep.event && g.prop.some(v => !doubt(v) && !incomplete(v))) gAct(g.key, 'approve');
  else if ((e.key === 'd' || e.key === 'D') && g && g.rep.event && g.prop.length) gAct(g.key, 'reject');
});

// ===== Simulación del dataLayer =====
// Reproduce lo que haría argoz.js con lo que Argoz vio en el sitio (textos de la página, bloque del clic, filas, URL).
// Los valores son de ejemplo; en el sitio real se leen en el momento del evento. Un valor que no se puede estimar
// aquí (p. ej. lo guardado en el navegador) se marca como UNK y se muestra "se lee en el momento".
const UNK = { unk: true };
function numOf(t) {
  if (t == null) return null;
  let x = String(t).replace(/[^\d.,-]/g, '');
  if (!/\d/.test(x)) return null;
  const d = x.lastIndexOf(','),
    p = x.lastIndexOf('.');
  if (d > -1 && p > -1) x = d > p ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
  else if (p > -1 && /\.\d{3}(?!\d)/.test(x) && !/\.\d{1,2}$/.test(x)) x = x.replace(/\./g, '');
  else if (d > -1) x = /,\d{3}(?!\d)/.test(x) && !/,\d{1,2}$/.test(x) ? x.replace(/,/g, '') : x.replace(',', '.');
  const n = parseFloat(x);
  return isNaN(n) ? null : n;
}
// Un patrón que no es válido no se usa: lo propone la IA.
const regex = (pattern, flags) => {
  try {
    return new RegExp(pattern, flags);
  } catch (e) {
    return null;
  }
};
function pickFrom(texts, s) {
  const L = (texts || []).filter(x => x && x.t); // incluye el texto del propio elemento clicado, como argoz.js
  if (!L.length) return UNK;
  let v;
  if (s.pick === 'match') {
    const re = regex(s.pattern, 'i');
    if (!re) return UNK;
    for (const x of L) {
      const m = re.exec(x.t);
      if (m) {
        v = m[1] ?? m[0];
        break;
      }
    }
    if (v == null) {
      const m = re.exec(L.map(x => x.t).join(' '));
      v = m ? (m[1] ?? m[0]) : null;
    }
  } else if (s.pick === 'number') v = (L.filter(x => numOf(x.t) != null)[s.n || 0] || {}).t;
  else if (s.pick === 'index') v = (L[s.n || 0] || {}).t;
  else v = ([...L].sort((a, b) => (parseFloat(b.fs) || 0) - (parseFloat(a.fs) || 0) || (b.fw || 0) - (a.fw || 0))[s.n || 0] || {}).t;
  if (v == null) return UNK;
  return s.extract === 'number' || s.type === 'number' ? (numOf(v) ?? UNK) : String(v).trim();
}
const exampleOf = shape => {
  const m = /(\d+)\s*(d[ií]gitos|alfanum)/i.exec(shape || '');
  if (!m) return UNK;
  const n = +m[1];
  return /d[ií]g/i.test(m[2]) ? '4821937605'.repeat(3).slice(0, n) : 'C6X75IYA9K2'.repeat(3).slice(0, n);
};
function sample(s, i, depth = 0) {
  if (!s || typeof s !== 'object' || depth > 4) return UNK;
  const c = i.ctx || {};
  const v = (() => {
    switch (s.source) {
      case 'const':
        return s.value;
      case 'item':
        return pickFrom((c.item || {}).texts, s);
      case 'page':
        return pickFrom(c.view || (c.heading ? [{ t: c.heading, fs: 30 }] : []), s);
      case 'rows': {
        const re = s.match ? regex(s.match) : null;
        if (s.match && !re) return UNK;
        const rows = ((c.rows || {}).sample || []).filter(r => !re || re.test(r.map(x => x.t).join(' ')));
        return rows.length
          ? rows.map(r =>
              Object.fromEntries(Object.entries(s.of || {}).map(([k, sub]) => [k, sample(sub, { ctx: { item: { texts: r } } }, depth + 1)]))
            )
          : UNK;
      }
      case 'array':
        return (s.of || []).map(sub => Object.fromEntries(Object.entries(sub).map(([k, x]) => [k, sample(x, i, depth + 1)])));
      case 'path': {
        const seg = (c.path || '').split('/').filter(Boolean);
        if (s.pattern) {
          const re = regex(s.pattern),
            m = re && re.exec(c.path || '');
          return m ? (m[1] ?? m[0]) : UNK;
        }
        const k = s.index < 0 ? seg.length + s.index : s.index || 0;
        return seg[k] ?? UNK;
      }
      case 'url_param':
        return exampleOf(((c.query || []).find(q => q.name === s.name) || {}).shape);
      case 'url': {
        const q = (c.query || [])[0];
        return q ? exampleOf(q.shape) : UNK;
      }
      case 'section': {
        const r = items.find(x => x.ctx && x.ctx.tag === 'route' && x.ctx.path === c.path && x.section);
        return (r && r.section) || i.section || (c.path === '/' ? 'home' : 'otra');
      }
      case 'zone':
        return c.zone || 'contenido';
      case 'element':
        return s.attr ? (c[s.attr] ?? UNK) : c.text || UNK;
      case 'dom':
        return s.attr === 'value' && (s.extract === 'number' || s.type === 'number') ? 1 : UNK;
      case 'memory': {
        // lo que dejó un paso anterior del recorrido (p. ej. add_to_cart)
        const key = s.param === 'cart_items' ? 'items' : s.param;
        const prev = items.find(x => x !== i && x.params && x.params[key] && x.params[key].source !== 'memory');
        return prev ? sample(prev.params[key], prev, depth + 1) : UNK;
      }
      default:
        return UNK;
    }
  })();
  if ((v === UNK || v == null) && s.or)
    for (const alt of [].concat(s.or)) {
      const w = sample(alt, i, depth + 1);
      if (w !== UNK) return w;
    }
  return v;
}
function simData(i) {
  const def = CAT && CAT.effective && CAT.effective.events[i.event],
    ec = !!(def && def.req && def.req.length);
  const data = {};
  for (const [k, s] of Object.entries(i.params || {})) data[k] = sample(s, i);
  if (Array.isArray(data.items))
    data.items = data.items.filter(x => x && ((x.item_id != null && x.item_id !== UNK) || (x.item_name != null && x.item_name !== UNK)));
  if (
    ec &&
    /^(add_to_cart|remove_from_cart|view_item|add_to_wishlist|remove_from_wishlist|view_cart|begin_checkout|add_shipping_info|add_payment_info)$/.test(
      i.event
    ) &&
    Array.isArray(data.items)
  ) {
    const tot = data.items.reduce(
      (a, x) => a + (typeof x.price === 'number' ? x.price * (typeof x.quantity === 'number' ? x.quantity : 1) : 0),
      0
    );
    if (tot) data.value = tot;
  }
  const K = ec ? 'ecommerce' : i.rkind;
  if (!ec && CFG.source) data.source = CFG.source;
  const tpl = (CFG.template || {})[K] || (CFG.template || {}).custom || { event: '{{event}}', '{{params}}': '' };
  return fill(tpl, { '{{event}}': nm(i), '{{params}}': data, '{{ecommerce}}': data });
}
function fill(t, m) {
  if (typeof t === 'string') return t in m ? m[t] : t;
  if (!t || typeof t !== 'object') return t;
  const o = {};
  for (const k in t) o[k] = fill(t[k], m);
  return o;
}
async function refreshItems() {
  const id = site,
    fresh = await getJ('elements').catch(() => null);
  if (!fresh || id !== site) return; // sin respuesta se queda lo que se ve; de otro sitio, no se pinta
  items = fresh;
  render();
}

// ===== Catálogo del sitio (punto 5): el plan de medición, generado de los eventos activos =====
const TRIG = {
  route: 'Vista de página',
  form: 'Envío de formulario',
  scroll: 'Scroll',
  video: 'Video',
  list: 'Vista de listado',
  change: 'Cambio de filtro'
};
const trigOf = i => TRIG[(i.ctx || {}).tag] || 'Clic';
const plainFrom = s =>
  from(s)
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
// Ejemplos de la simulación (textos que Argoz vio en la página) cuando aún no llegaron valores reales del sitio.
function simVals(g, k) {
  const out = [];
  for (const v of g.v) {
    try {
      const s = simData(v),
        d = s.ecommerce || s.event_data || s;
      if (k.startsWith('items.'))
        (Array.isArray(d.items) ? d.items : []).forEach(it => {
          const x = it && it[k.slice(6)];
          if (x != null && x !== UNK && typeof x !== 'object') out.push(String(x));
        });
      else {
        const x = d[k];
        if (x != null && x !== UNK && typeof x !== 'object') out.push(String(x));
      }
    } catch (e) {}
  }
  return [...new Set(out)];
}
// Valores posibles de un parámetro en un evento (todas sus ubicaciones): fijo, lista cerrada o dinámico.
function docParam(g, k) {
  const specs = g.v.map(v => (v.params || {})[k]).filter(Boolean);
  let seen = [...new Set(g.v.flatMap(v => (v.vals || {})[k] || []))];
  if (!seen.length) seen = simVals(g, k);
  const allowed = ((CAT && CAT.effective && CAT.effective.params[k]) || {}).values;
  if (specs.length && specs.every(s => s.source === 'const'))
    return { kind: 'fijo', values: [...new Set(specs.map(s => String(s.value)))], note: '' };
  if (allowed && allowed.length) return { kind: 'lista cerrada', values: seen, note: 'Permitidos: ' + allowed.join(', ') };
  return { kind: 'dinámico', values: seen, note: specs[0] ? plainFrom(specs[0]) : '' };
}
function docRows(g) {
  const i = g.rep,
    rows = [];
  for (const k of Object.keys(i.params || {})) {
    if (k === 'items') {
      // productos: un renglón por campo del item
      const sub = (i.params.items.of && (Array.isArray(i.params.items.of) ? i.params.items.of[0] : i.params.items.of)) || {};
      for (const f of Object.keys(sub)) {
        let seen = [...new Set(g.v.flatMap(v => (v.vals || {})['items.' + f] || []))];
        if (!seen.length) seen = simVals(g, 'items.' + f);
        rows.push({
          k: 'items.' + f,
          kind: sub[f].source === 'const' ? 'fijo' : 'dinámico',
          values: sub[f].source === 'const' ? [String(sub[f].value)] : seen,
          note: plainFrom(sub[f])
        });
      }
      continue;
    }
    rows.push({ k, ...docParam(g, k) });
  }
  if (CFG.source && !((defOf(i.event) || {}).req || []).length) rows.push({ k: 'source', kind: 'fijo', values: [CFG.source], note: '' });
  return rows;
}
const docGroups = () =>
  groups()
    .filter(g => g.on.length && g.rep.event)
    .sort((a, b) => a.rep.event.localeCompare(b.rep.event));
const valsTxt = r =>
  r.values.length
    ? r.values.slice(0, 10).join(' | ') + (r.values.length > 10 ? ' | …' : '')
    : r.kind === 'dinámico'
      ? 'aún sin ejemplos'
      : '—';
let CHANGES = [];
async function rDocs() {
  const gs = docGroups();
  $('content').innerHTML = `<div class="page">
    <div class="head"><h2>Catálogo${tip('El plan de medición de este sitio: qué eventos están activos, dónde se disparan y qué valores envían. Se actualiza solo.')}</h2></div>
    ${
      gs.length
        ? gs
            .map(g => {
              const i = g.rep,
                def = defOf(i.event) || {},
                paths = [...new Set(g.on.map(v => (v.ctx || {}).path || '/'))],
                trig = [...new Set(g.on.map(trigOf))];
              return `<div class="card doc"><div class="doc-h"><span class="evn">${esc(nm(i))}</span>${siteHas(g) ? dupBadge(siteHas(g)) : ''}<span class="badge">${def.conversion ? 'Conversión' : (def.req || []).length ? 'Ecommerce' : 'Interacción'}</span><span class="grow"></span><span class="muted" style="font-size:13px">${g.on.length} ${g.on.length === 1 ? 'ubicación' : 'ubicaciones'}</span></div>
        <div class="doc-m"><span>${esc(evDesc(i.event))}</span><span><b>Dispara:</b> ${esc(trig.join(', '))}${i.confirm ? ' · solo si se confirma' : ''}</span><span><b>Dónde:</b> <span class="mono">${esc(paths.join('  '))}</span></span></div>
        <div class="doc-t">${
          docRows(g)
            .map(
              r =>
                `<div><span class="evn">${esc(r.k)}</span><span class="vals">${esc(valsTxt(r))}</span><span class="kind" ${r.note ? `data-tip="${esc(r.note)}"` : ''}>${esc(r.kind)}${r.kind === 'dinámico' && r.note ? ' · ' + esc(r.note.toLowerCase()) : ''}</span></div>`
            )
            .join('') || '<div><span class="muted">Sin parámetros</span></div>'
        }</div></div>`;
            })
            .join('')
        : '<div class="empty"><b>Aún no hay eventos activos</b>Aprueba eventos en Eventos y aparecerán aquí documentados.</div>'
    }
    <div class="card"><div class="card-h"><h3>Historial${tip('Qué se añadió o cambió en el plan y cuándo.')}</h3></div><div class="card-b" id="chg"><span class="muted">Cargando…</span></div></div>
  </div>`;
  const id = site,
    el = $('chg'),
    list = await getJ('changes').catch(() => null);
  if (id !== site || !el.isConnected) return;
  if (!list) return (el.innerHTML = '<span class="muted">No se pudo cargar. Vuelve a entrar en esta vista para reintentarlo.</span>');
  CHANGES = list;
  el.innerHTML = CHANGES.length
    ? `<div class="chg">${CHANGES.slice(0, 20)
        .map(
          c =>
            `<div><span class="muted">${new Date(c.t).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><span>${c.event ? `<span class="evn">${esc(c.event)}</span> · ` : ''}${esc(c.action.charAt(0).toUpperCase() + c.action.slice(1))}${c.detail ? ` <span class="muted">· ${esc(c.detail)}</span>` : ''}${c.by ? ` <span class="muted">· ${esc(c.by)}</span>` : ''}</span></div>`
        )
        .join('')}</div>`
    : '<span class="muted">Sin cambios registrados todavía.</span>';
}
// Una hoja de cálculo ejecuta lo que empieza por = + - @: un apóstrofo delante lo deja en texto. Un número se queda como está.
const cell = x => {
  const t = String(x || '');
  return /^[=+\-@\t\r]/.test(t) && !/^-\d+([.,]\d+)?$/.test(t) ? "'" + t : t;
};
// Exportar el plan (Markdown para compartir / CSV para hoja de cálculo).
function docExport(fmt) {
  const gs = docGroups();
  if (!gs.length) return toast('No hay eventos activos para exportar', 1);
  let out;
  if (fmt === 'md')
    out =
      `# Plan de medición · ${site}\n\n` +
      gs
        .map(g => {
          const i = g.rep;
          return (
            `## ${nm(i)}\n${evDesc(i.event)}\n\n- Dispara: ${[...new Set(g.on.map(trigOf))].join(', ')}\n- Dónde: ${[...new Set(g.on.map(v => (v.ctx || {}).path || '/'))].join(', ')}\n\n| Parámetro | Valores | Tipo |\n|---|---|---|\n` +
            docRows(g)
              .map(
                r => `| ${r.k} | ${valsTxt(r).replace(/\|/g, '\\|')} | ${r.kind}${r.note && r.kind === 'dinámico' ? ' · ' + r.note : ''} |`
              )
              .join('\n')
          );
        })
        .join('\n\n') +
      '\n';
  else
    out =
      'evento,parametro,valores,tipo,origen,ubicaciones\n' +
      gs
        .flatMap(g =>
          docRows(g).map(r =>
            [nm(g.rep), r.k, valsTxt(r), r.kind, r.note, [...new Set(g.on.map(v => (v.ctx || {}).path || '/'))].join(' ')]
              .map(x => '"' + cell(x).replace(/"/g, '""') + '"')
              .join(',')
          )
        )
        .join('\n') +
      '\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([out], { type: fmt === 'md' ? 'text/markdown' : 'text/csv' }));
  a.download = `plan-${site}.${fmt}`;
  a.click();
  toast('Archivo descargado');
}

// ===== Páginas =====
function rPages() {
  const sec = {};
  items.forEach(i => {
    if (i.ctx && i.ctx.tag === 'route' && i.section) sec[i.ctx.path] = i.section;
  });
  const seen = new Set(PAGES.paths.map(p => p.path));
  const rows = PAGES.paths
    .map(p => ({ pattern: p.path, n: p.elements }))
    .concat(PAGES.rules.filter(r => !seen.has(r.pattern)).map(r => ({ pattern: r.pattern, n: null })));
  const rule = p => PAGES.rules.find(r => r.pattern === p) || {};
  const sw = (p, f, on) =>
    `<label class="sw"><input type="checkbox" ${on ? 'checked' : ''} data-p="${esc(p)}" onchange="toggle(this.dataset.p,'${f}',this.checked)"><span></span></label>`;
  $('content').innerHTML = `<div class="page">
    <div class="head"><h2>Páginas${tip('Todas se miden por defecto. Desactiva las que no quieras medir.')}</h2></div>
    <div class="card"><table><thead><tr><th>Página</th>${Object.keys(sec).length ? '<th>Tipo</th>' : ''}<th style="width:90px">Medir</th></tr></thead>
    <tbody>${rows.map(x => `<tr><td><span class="mono" style="font-size:13px">${esc(x.pattern)}</span></td>${Object.keys(sec).length ? `<td>${sec[x.pattern] ? `<span class="badge">${esc(SEC[sec[x.pattern]] || sec[x.pattern])}</span>` : '<span class="muted">—</span>'}</td>` : ''}<td>${sw(x.pattern, 'track', !rule(x.pattern).ignore)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">Sin páginas.</td></tr>'}</tbody></table>
    </div></div>`;
}
async function savePages(rules) {
  const id = site;
  await once(
    async () => {
      await send('PUT', 'pages', { rules }, id);
      toast('Ajuste guardado');
      const fresh = await getJ('pages', id);
      if (id !== site) return;
      PAGES = fresh;
      if (view === 'pages') keeping(rPages);
    },
    () => view === 'pages' && !loading && keeping(rPages)
  );
}
function toggle(p, f, v) {
  const old = PAGES.rules.find(x => x.pattern === p) || { pattern: p },
    r = { ...old, ...(f === 'track' ? { ignore: !v } : { [f]: v }) };
  return savePages(
    PAGES.rules
      .filter(x => x.pattern !== p)
      .concat(r)
      .filter(x => x.priority || x.watch || x.ignore)
  );
}

// ===== Catálogo =====
const GROUPS = [
  ['ecommerce', 'Ecommerce', 'Estándar GA4. No editable.'],
  ['ga4', 'GA4', 'Recomendados por Google.'],
  ['custom', 'Interacciones', ''],
  ['saas', 'SaaS', ''],
  ['additional', 'Otros', ''],
  ['argoz', 'Lectura', ''],
  ['site', 'Personalizados', '']
];
function rCatalog() {
  if (!CAT || !CAT.effective) {
    $('content').innerHTML = '<div class="page"><div class="empty">Cargando…</div></div>';
    return;
  }
  const all = Object.values(CAT.effective.events),
    u = used();
  if (catTab === 'used' && !u.size) catTab = 'all';
  const tabs = [
    ['used', 'En uso', u.size],
    ['all', 'Todos', all.length]
  ];
  $('content').innerHTML = `<div class="page">
    <div class="head"><h2>Knowledge${tip('Eventos y parámetros que Argoz puede usar en cualquier sitio. Lo que no esté aquí no se mide.')}</h2></div>
    <div class="cat-bar"><div class="ltabs">${tabs.map(([g, t, c]) => `<button class="${catTab === g ? 'on' : ''}" onclick="catTab='${g}';render()">${t}<span class="cnt">${c}</span></button>`).join('')}</div>
    <select class="input" style="margin-bottom:6px" onchange="catGroup=this.value;rCatList()" aria-label="Grupo"><option value="all">Todos los grupos</option>${GROUPS.filter(
      ([g]) => all.some(e => e.group === g)
    )
      .map(([g, t]) => `<option value="${g}" ${catGroup === g ? 'selected' : ''}>${t}</option>`)
      .join('')}</select>
    <div class="search" style="max-width:220px">${ic('search')}<input class="input" placeholder="Buscar" value="${esc(catQuery)}" oninput="catQuery=this.value;rCatList()"></div></div>
    <div id="catList"></div></div>`;
  rCatList();
}
// Eventos del catálogo que este sitio ya usa (pendientes o activos).
const used = () =>
  new Set(
    items
      .filter(i => i.event && ['proposed', 'approved', 'healed'].includes(i.status))
      .map(i => defOf(i.event))
      .filter(Boolean)
  );
function rCatList() {
  const q = catQuery.toLowerCase(),
    u = used();
  const l = Object.entries(CAT.effective.events).filter(
    ([k, e]) =>
      (catTab === 'all' || u.has(e)) &&
      (catGroup === 'all' || e.group === catGroup) &&
      (!q || (k + ' ' + (e.desc || '')).toLowerCase().includes(q))
  );
  const gname = g => (GROUPS.find(x => x[0] === g) || [null, g])[1];
  $('catList').innerHTML = l.length
    ? `<div class="card">${l.map(([k, e]) => `<div class="cat-ev"><div class="m"><b class="evn">${esc(k)}</b><div>${esc(e.desc || '')}</div></div>${u.has(e) && catTab === 'all' ? '<span class="badge green">En uso</span>' : ''}${e.conversion ? '<span class="badge">Conversión</span>' : ''}<span class="badge">${esc(gname(e.group))}</span></div>`).join('')}</div>`
    : `<div class="empty"><b>Sin resultados</b></div>`;
}

// ===== Ajustes =====
function chatCard() {
  return `<div class="card"><div class="card-h"><h3>ChatGPT${tip('Argoz analiza tu sitio con tu cuenta de ChatGPT.')}</h3></div><div class="card-b">
      <div class="cg-row"><span class="dot ${CG.connected && CG.plan ? 'green' : ''}"></span><span>${CG.connected ? 'Conectado' + (CG.email ? ' como <b>' + esc(CG.email) + '</b>' : '') : 'Desconectado'}</span><span class="grow"></span>${CG.connected ? '<button class="btn ghost danger" onclick="cgOff()">Desconectar</button><button class="btn" onclick="cgStart()">Reconectar</button>' : '<button class="btn primary" onclick="cgStart()">Conectar</button>'}
</div>
      ${CG.connected && !CG.plan ? callout('problem', 'Plan', 'Argoz necesita un plan de ChatGPT que permita usarlo desde otras aplicaciones.') : ''}
      ${CG.paused_until > Date.now() ? callout('info', 'Pausado', 'Se alcanzó el límite de uso. Vuelve a las ' + new Date(CG.paused_until).toLocaleTimeString() + '.') : ''}
      ${CG.error ? callout('problem', 'Error', CG.error) : ''}
      ${
        cgConnecting
          ? `<div style="margin-top:16px"><ol class="steps"><li>Inicia sesión en la pestaña de ChatGPT.</li><li>Verás una página que no carga. Es normal.</li><li>Pega aquí su dirección:</li></ol>
        <div style="display:flex;gap:8px"><input id="cgUrl" class="input" style="flex:1" placeholder="http://127.0.0.1:1455/auth/callback?code=…"><button class="btn primary" onclick="cgFinish()">Completar</button><button class="btn ghost" onclick="cgConnecting=false;reSettings()">Cancelar</button></div></div>`
          : ''
      }
    </div></div>`;
}
function drawInstall(done) {
  const box = $('installCard');
  if (!box) return;
  const ua = navigator.userAgent;
  box.innerHTML =
    done === true
      ? 'Listo: ábrela desde su icono.'
      : installer
        ? '<div class="set-row"><span>Ábrela con un clic, sin escribir la dirección.</span><span class="grow"></span><button class="btn primary" onclick="install()">Instalar</button></div>'
        : /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
          ? 'Pulsa <b>Compartir</b> y después <b>Añadir a pantalla de inicio</b>.'
          : /Firefox/.test(ua)
            ? 'Abre esta página en Chrome o Edge para poder instalarla.'
            : /Macintosh/.test(ua) && !/Chrome/.test(ua)
              ? 'En el menú de Safari, elige <b>Archivo</b> y después <b>Añadir al Dock</b>.'
              : 'Si ya la instalaste, ábrela desde su icono. Si no, busca <b>Instalar</b> en la barra de direcciones o en el menú del navegador.';
}
async function install() {
  const ask = installer;
  installer = null; // cada diálogo se puede mostrar una sola vez
  if (ask) await ask.prompt();
  drawInstall();
}
// Al volver a pintarse no se pierde lo que se está escribiendo. `saved` es el campo que se acaba de guardar: ese muestra lo guardado.
const TYPED = ['ga4', 'hook', 'frames', 'cgUrl', 'aiKey', 'aiUrl', 'aiModel'];
function rSettings(saved) {
  const typed = TYPED.filter(id => id !== saved && $(id) && $(id).value !== $(id).defaultValue).map(id => [id, $(id).value]);
  Promise.resolve().then(() => drawInstall()); // cuando ya esté pintada la tarjeta
  if (ME) loadAccess().then(() => drawDevices()); // la tarjeta Acceso se completa sola
  const snip = `<script src="${location.origin}/argoz.js" data-site="${site}" async><\/script>`;
  $('content').innerHTML = `<div class="page">
    <div class="head"><h2>Ajustes</h2></div>
    ${boss() ? chatCard() + aiCard() : ''}

    <div class="card"><div class="card-h"><h3>Instalación${tip('Se instala una sola vez. Para probarlo, abre tu sitio con ?argoz_debug=1 y verás lo que Argoz detecta.')}</h3></div><div class="card-b">
      ${(() => {
        const s = HEALTH.install || {},
          live = s.last && Date.now() - s.last < 864e5;
        return `<dl class="meta" style="margin:0 0 16px"><dt>Estado</dt><dd><span class="dot ${live ? 'green' : s.last ? 'amber' : ''}"></span>${live ? 'Activo' : s.last ? 'Inactivo' : 'Sin instalar'}</dd>${s.last ? `<dt>Última señal</dt><dd>${ago(s.last)}</dd>` : ''}${s.origin ? `<dt>Sitio</dt><dd>${esc(s.origin)}</dd>` : ''}</dl>`;
      })()}
      ${
        (HEALTH.origins || []).length
          ? `<div class="lbl" style="display:flex;align-items:center">Dominios${tip('Dominios desde los que llegan señales. Marca como pruebas los de staging o preview: no se usarán para clasificar ni para la salud. Para que tus propias visitas no cuenten, abre tu sitio una vez con ?argoz_internal=1 (y ?argoz_internal=0 para volver).')}</div>
      <div class="locs" style="margin-bottom:18px">${HEALTH.origins.map(o => `<div class="loc"><div class="loc-m"><div class="loc-t"><span class="mono">${esc(o.origin)}</span></div><div class="loc-s">Última señal ${ago(o.last)}</div></div><label class="set-row" style="gap:8px;font-size:13px"><span class="muted">Pruebas</span><span class="sw"><input type="checkbox" ${(CFG.test_origins || []).includes(o.origin) ? 'checked' : ''} data-o="${esc(o.origin)}" onchange="setTest(this.dataset.o,this.checked)"><span></span></span></label></div>`).join('')}</div>`
          : ''
      }
      <div class="tabs2"><button class="${inst === 'gtm' ? 'on' : ''}" onclick="inst='gtm';reSettings()">Google Tag Manager</button><button class="${inst === 'code' ? 'on' : ''}" onclick="inst='code';reSettings()">Código</button></div>
      ${
        inst === 'gtm'
          ? '<ol class="steps"><li>Crea una etiqueta <b>HTML personalizado</b>.</li><li>Pega el script:</li></ol>'
          : '<ol class="steps"><li>Pega el script antes de <span class="mono">&lt;/head&gt;</span> en todas las páginas:</li></ol>'
      }
      <div class="code"><code>${esc(snip)}</code><button class="btn sm" onclick="copySnip()">Copiar</button></div>
      ${inst === 'gtm' ? '<ol class="steps" start="3" style="margin-top:14px"><li>Activador: <b>All Pages</b>. Publica.</li></ol>' : ''}</div></div>

    ${ME && !matchMedia('(display-mode: standalone)').matches ? `<div class="card"><div class="card-h"><h3>Argoz como app${tip('Su propio icono y su ventana, sin escribir la dirección. Se actualiza sola y puedes quitarla cuando quieras.')}</h3></div><div class="card-b" id="installCard"></div></div>` : ''}
    ${ME ? `<div class="card"><div class="card-h"><h3>Acceso${tip('Los dispositivos con los que entras. Ninguna contraseña: cada uno guarda su propia llave.')}</h3></div><div class="card-b" id="accessCard"><span class="muted">Cargando…</span></div></div>` : ''}
    <div class="card"><div class="card-h"><h3>Exportar${tip('Descarga un archivo con una etiqueta GA4 por cada evento activo. En GTM: Administrar → Importar contenedor → Combinar.')}</h3></div><div class="card-b">
      <div class="set-row"><label for="ga4" class="muted">ID de GA4</label><input id="ga4" class="input" placeholder="G-XXXXXXXXXX" value="${esc(localStorage.getItem('argoz_ga4_' + site) || '')}" style="width:200px"><button class="btn primary" onclick="exportGTM()">Descargar archivo</button></div></div></div>

    <div class="card"><div class="card-h"><h3>Avisos${tip('Un mensaje en Slack, Discord u otro servicio cuando un evento activo deja de aparecer en tu sitio. Se revisa cada 10 minutos y avisa una vez por caída.')}</h3></div><div class="card-b">
      ${HOOK.error ? callout('problem', 'No se pudo avisar', HOOK.error) : ''}
      ${
        HOOK.host
          ? `<div class="set-row"><span class="dot ${HOOK.error ? 'red' : 'green'}"></span><span class="grow">Avisa en <b>${esc(HOOK.host)}</b></span><button class="btn ghost danger" onclick="saveHook('')">Quitar</button><button class="btn" onclick="testHook()">Enviar prueba</button></div>`
          : `<label for="hook" class="lbl">Dirección del webhook</label>
      <div class="set-row"><input id="hook" class="input grow" type="url" autocomplete="off" placeholder="https://hooks.slack.com/services/…"><button class="btn primary" onclick="saveHook($('hook').value.trim())">Guardar</button></div>`
      }</div></div>

    <div class="card"><div class="card-h"><h3>Duplicados${tip('Qué hace Argoz cuando el sitio ya envía el mismo evento por su cuenta.')}</h3></div><div class="card-b">
      <div class="set-row"><label for="dup" class="grow">Si el sitio ya envía el evento</label><select id="dup" class="input" onchange="saveCfgPatch({duplicate_policy:this.value})">${[
        ['skip', 'No repetirlo'],
        ['adopt', 'Usar el del sitio'],
        ['replace', 'Enviar el de Argoz']
      ]
        .map(([k, l]) => `<option value="${k}" ${k === dupPolicy() ? 'selected' : ''}>${l}</option>`)
        .join('')}</select></div>
      <p class="muted" style="margin:10px 0 0;font-size:13px">${{ skip: 'Argoz no envía el suyo si el del sitio acaba de salir con los mismos parámetros.', adopt: 'Argoz no envía el suyo aunque cambien los parámetros, y usa los datos del sitio para completar los pasos siguientes.', replace: 'Argoz siempre envía el suyo. Desactiva el del sitio para no contarlo dos veces.' }[dupPolicy()]}</p></div></div>

    <div class="card"><div class="card-h"><h3>Iframes${tip('Dominios de iframes en los que confías. Argoz puede leer datos de sus mensajes (siempre con aprobación manual) y, si el iframe también tiene el script, recibir sus eventos. En ese caso añade además el dominio de la página principal.')}</h3></div><div class="card-b">
      <label for="frames" class="lbl">Dominios permitidos, uno por línea</label>
      <textarea id="frames" class="input" rows="3" style="width:100%;height:84px;min-height:0;padding:8px 10px" placeholder="https://pagos.ejemplo.com">${esc((CFG.allowed_frame_origins || []).join('\n'))}</textarea>
      <div class="set-row" style="margin-top:10px"><button class="btn" onclick="saveFrames()">Guardar</button></div></div></div>

    <div class="card"><div class="card-h"><h3>Consentimiento${tip('Argoz respeta el consentimiento de cookies del sitio (Consent Mode de Google, OneTrust, Cookiebot). Sin consentimiento de analítica no guarda la memoria del embudo ni envía ejemplos de valores; los eventos al dataLayer siguen, y GTM aplica el consentimiento a sus etiquetas.')}</h3></div><div class="card-b">
      <div class="set-row"><label class="sw"><input type="checkbox" id="cstrict" ${CFG.consent_strict ? 'checked' : ''} onchange="saveCfgPatch({consent_strict:this.checked},this.checked?'Consentimiento estricto activado':'Consentimiento estricto desactivado')"><span></span></label><span class="grow">Exigir consentimiento explícito${tip('Si el sitio no usa un gestor de consentimiento reconocible, se asume que no hay consentimiento.')}</span></div></div></div>

    <div class="card"><div class="card-h"><h3>Autoaprobación${tip('Aprueba sola los eventos en los que la IA está muy segura. Nunca se aprueban solos: conversiones, datos sensibles, eventos con duda o incompletos.')}</h3></div><div class="card-b">
      <div class="set-row"><label class="sw"><input type="checkbox" id="auto" ${CFG.auto_approve ? 'checked' : ''} onchange="saveAuto()"><span></span></label><span class="grow">Activar</span>
        <label for="thr" class="muted">Seguridad mínima${tip('Confianza de la IA en su propuesta. A mayor valor, menos eventos se aprueban solos.')}</label><select id="thr" class="input" onchange="saveAuto()" ${CFG.auto_approve ? '' : 'disabled'}>${[80, 85, 90, 95].map(v => `<option value="${v}" ${v === Math.round((CFG.auto_threshold || 0.9) * 100) ? 'selected' : ''}>${v}%</option>`).join('')}</select></div></div></div>
  </div>`;
  for (const [id, value] of typed) if ($(id)) $(id).value = value;
}
const reSettings = saved => view === 'settings' && !loading && keeping(() => rSettings(saved));
async function saveCfgPatch(patch, msg, saved) {
  const id = site;
  await once(async () => {
    await send('PUT', 'config', patch, id);
    toast(msg || 'Ajuste guardado');
    if (id !== site) return;
    CFG = { ...CFG, ...patch };
    reSettings(saved);
  }, reSettings);
}
// Webhook de avisos: la dirección no vuelve al navegador, solo el servicio al que avisa.
async function saveHook(url) {
  if (!url && !HOOK.host) return toast('Pega la dirección del webhook', true);
  const id = site;
  await once(async () => {
    const r = await send('PUT', 'webhook', { url }, id);
    toast(url ? 'Avisos activados. Envía una prueba.' : 'Avisos desactivados');
    if (id !== site) return;
    HOOK = r;
    reSettings('hook');
  });
}
async function testHook() {
  const id = site;
  await once(async () => {
    const r = await send('POST', 'webhook', {}, id);
    toast('Mensaje enviado: revisa el canal');
    if (id !== site) return;
    HOOK = r;
    reSettings();
  });
}
function saveFrames() {
  const l = $('frames')
      .value.split(/\s+/)
      .filter(Boolean)
      .map(x => {
        try {
          return new URL(x).origin;
        } catch (e) {
          return x;
        }
      }),
    bad = l.find(x => !/^https?:\/\/[\w.-]+(:\d+)?$/.test(x));
  if (bad) return toast('No es un dominio válido: ' + bad, true);
  return saveCfgPatch({ allowed_frame_origins: [...new Set(l)] }, 'Dominios guardados', 'frames');
}
function setTest(o, on) {
  const l = new Set(CFG.test_origins || []);
  on ? l.add(o) : l.delete(o);
  return saveCfgPatch({ test_origins: [...l] }, on ? 'Marcado como dominio de pruebas' : 'Ya no es dominio de pruebas');
}
function saveAuto() {
  const on = $('auto').checked;
  return saveCfgPatch(
    { auto_approve: on, auto_threshold: +$('thr').value / 100 },
    on ? 'Aprobación automática activada' : 'Aprobación automática desactivada'
  );
}
function copySnip() {
  navigator.clipboard.writeText(document.querySelector('.code code').textContent);
  toast('Script copiado');
}

// ===== Exportar a Google Tag Manager =====
// Genera un contenedor para importar en GTM (Administrar → Importar contenedor → Combinar): una variable con el ID de GA4,
// variables de capa de datos por parámetro, un activador y una etiqueta de evento GA4 por cada evento activo.
// Lee la plantilla del sitio (p. ej. event: atm_event + event_name + event_data) para que coincida con lo que envía Argoz.
function gtmContainer(ga4) {
  const active = items.filter(i => i.event && (i.status === 'approved' || i.status === 'healed'));
  const byName = {};
  for (const i of active) {
    const n = nm(i);
    byName[n] = byName[n] || { i, params: new Set() };
    Object.keys(i.params || {}).forEach(k => byName[n].params.add(k));
  }
  let id = 1;
  const nid = () => String(id++),
    V = [],
    T = [],
    G = [],
    vars = {};
  const P = (type, key, value) => ({ type, key, value: String(value) });
  const dlv = path =>
    vars[path] ||
    (V.push({
      variableId: nid(),
      name: 'dlv - ' + path,
      type: 'v',
      parameter: [P('INTEGER', 'dataLayerVersion', 2), P('BOOLEAN', 'setDefaultValue', false), P('TEMPLATE', 'name', path)]
    }),
    (vars[path] = '{{dlv - ' + path + '}}'));
  V.push({ variableId: nid(), name: 'Argoz - GA4 ID', type: 'c', parameter: [P('TEMPLATE', 'value', ga4)] });
  for (const [name, { i, params }] of Object.entries(byName)) {
    const def = defOf(i.event) || {},
      ec = !!(def.req && def.req.length),
      K = ec ? 'ecommerce' : i.rkind;
    const tpl = (CFG.template || {})[K] || (CFG.template || {}).custom || { event: '{{event}}' };
    const nameKey = Object.keys(tpl).find(k => k !== 'event' && tpl[k] === '{{event}}');
    const dataKey = Object.keys(tpl).find(k => tpl[k] === '{{params}}');
    const evKey = tpl.event === '{{event}}' ? name : tpl.event;
    const filter = nameKey
      ? [{ type: 'EQUALS', parameter: [P('TEMPLATE', 'arg0', dlv(nameKey)), P('TEMPLATE', 'arg1', name)] }]
      : undefined;
    const trig = {
      triggerId: nid(),
      name: 'Argoz - ' + name,
      type: 'CUSTOM_EVENT',
      customEventFilter: [{ type: 'EQUALS', parameter: [P('TEMPLATE', 'arg0', '{{_event}}'), P('TEMPLATE', 'arg1', evKey)] }]
    };
    if (filter) trig.filter = filter;
    T.push(trig);
    const parameter = [P('TEMPLATE', 'eventName', name), P('TEMPLATE', 'measurementIdOverride', '{{Argoz - GA4 ID}}')];
    if (ec) parameter.push(P('BOOLEAN', 'sendEcommerceData', true), P('TEMPLATE', 'getEcommerceDataFrom', 'dataLayer'));
    else {
      const ps = [...params].concat(CFG.source ? ['source'] : []);
      if (ps.length && dataKey)
        parameter.push({
          type: 'LIST',
          key: 'eventSettingsTable',
          list: ps.map(k => ({
            type: 'MAP',
            map: [P('TEMPLATE', 'parameter', k), P('TEMPLATE', 'parameterValue', dlv(dataKey + '.' + k))]
          }))
        });
    }
    G.push({
      tagId: nid(),
      name: 'GA4 - ' + name,
      type: 'gaawe',
      parameter,
      firingTriggerId: [trig.triggerId],
      tagFiringOption: 'ONCE_PER_EVENT'
    });
  }
  return {
    exportFormatVersion: 2,
    exportTime: new Date().toISOString().slice(0, 19).replace('T', ' '),
    containerVersion: { name: 'Argoz - ' + site, tag: G, trigger: T, variable: V }
  };
}
function exportGTM() {
  const ga4 = ($('ga4').value || '').trim().toUpperCase();
  if (!/^G-[A-Z0-9]{4,}$/.test(ga4)) {
    $('ga4').focus();
    return toast('ID de GA4 no válido: debe empezar con G-', 1);
  }
  localStorage.setItem('argoz_ga4_' + site, ga4);
  const c = gtmContainer(ga4),
    n = c.containerVersion.tag.length;
  if (!n) return toast('No hay eventos activos para exportar', 1);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(c, null, 2)], { type: 'application/json' }));
  a.download = 'argoz-gtm-' + site + '.json';
  a.click();
  toast(`Archivo descargado · ${n} ${n === 1 ? 'etiqueta' : 'etiquetas'}`);
}
// "hace 3 min"
const ago = t => {
  const m = Math.round((Date.now() - t) / 6e4);
  return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`;
};

// ===== ChatGPT =====
async function cgLoad() {
  // La IA es de toda la instalación: solo la ve y la cambia el propietario.
  if (!boss()) {
    CG = { connected: true, plan: true };
    document.querySelector('.side .ai').classList.add('hide');
    return;
  }
  [CG, AI] = await Promise.all(['/api/chatgpt/status', '/api/ai'].map(p => call(p).catch(e => ({ error: e.message }))));
  $('aiDot').className = 'dot ' + (CG.connected && CG.plan ? (CG.error || CG.paused_until > Date.now() ? 'amber' : 'green') : '');
  const m = (CG.models || []).find(x => x.slug === CG.model);
  $('aiTxt').textContent = CG.connected
    ? CG.paused_until > Date.now()
      ? 'En pausa'
      : 'Conectado' + (m ? ' · ' + m.name : '')
    : 'Desconectado';
  // Si responde la clave de otro proveedor, la barra lateral lo dice.
  $('aiName').textContent = AI.active === 'key' ? AI.name : 'ChatGPT';
  if (AI.active !== 'key') return;
  $('aiDot').className = 'dot green';
  $('aiTxt').textContent = AI.model;
}

// ===== Conecta tu IA: asistente para usar la clave de otro proveedor, junto a ChatGPT =====
// Qué se lee en cada tarjeta, dónde se crea la clave, qué botón se pulsa allí y qué pide antes. Revisado en su documentación el 2026-12-26.
const AI_HELP = {
  anthropic: [
    'La IA de Anthropic',
    'https://platform.claude.com/keys/api-keys',
    'Pulsa «Create key». Si pregunta dónde la usarás, elige «Somewhere else».',
    'Puede pedirte añadir saldo.'
  ],
  openai: [
    'La empresa de ChatGPT, con pago por uso',
    'https://platform.openai.com/api-keys',
    'Crea una clave nueva.',
    'Pide verificar tu teléfono y puede pedirte añadir saldo. Es aparte de tu plan de ChatGPT.'
  ],
  gemini: ['La IA de Google', 'https://aistudio.google.com/apikey', 'Pulsa «Create API key».', 'Tiene un nivel gratuito.'],
  openrouter: ['Muchas IA con una sola clave', 'https://openrouter.ai/keys', 'Crea una clave y ponle un nombre.', 'Necesita saldo.'],
  mistral: [
    'IA europea',
    'https://console.mistral.ai/api-keys',
    'Pulsa «New key» y ponle un nombre.',
    'Necesita un plan con acceso a la API.'
  ],
  deepseek: ['De bajo coste', 'https://platform.deepseek.com/api_keys', 'Crea una clave nueva.', 'Necesita saldo.'],
  groq: ['Respuestas muy rápidas', 'https://console.groq.com/keys', 'Crea una clave nueva.', 'Tiene un plan gratuito.'],
  xai: ['La IA de xAI', 'https://console.x.ai/team/default/api-keys', 'Crea una clave nueva.', 'Necesita saldo.'],
  custom: ['Un servicio propio o de tu empresa']
};
// Un error de la IA, dicho con lo que hay que hacer.
function aiWhy(error) {
  const status = (/^LLM (\d+)/.exec(error) || [])[1];
  return (
    {
      401: 'La clave ya no funciona. Quítala y pega una nueva.',
      402: 'Tu cuenta no tiene saldo. Añádelo en la web del proveedor y vuelve a probar.',
      403: 'La clave no tiene permiso o llegó a su tope de gasto. Revísala en la web del proveedor.',
      404: 'Ese modelo no está disponible. Elige otro en Opciones avanzadas.',
      429: 'Tu cuenta no tiene saldo o llegó a su límite. Revísalo en la web del proveedor y vuelve a probar.'
    }[status] || 'La IA no respondió bien. Vuelve a probar o elige otro modelo en Opciones avanzadas.'
  );
}
const aiPut = (method, body) => call('/api/ai', { method, body: JSON.stringify(body) }).catch(e => ({ error: e.message }));

function aiCard() {
  const head = `<div class="card" id="aiCard"><div class="card-h"><h3>Conecta tu IA${tip('Usa otra IA además de ChatGPT o en su lugar. El uso se cobra en tu cuenta de ese proveedor, y los textos de tu sitio que hacen falta para clasificar se envían allí, ya sin datos personales.')}</h3></div><div class="card-b">`;
  return head + (AI.provider ? aiConnected() : aiNew ? aiForm() : aiChoose()) + '</div></div>';
}
// Paso 1: elegir.
function aiChoose() {
  const pick = (action, title, text, cls = '') =>
    `<button class="ai-pick ${cls}" onclick="${action}"><b>${esc(title)}</b><span>${esc(text)}</span></button>`;
  return `${AI.lost ? callout('problem', 'Conecta tu IA otra vez', 'La clave de cifrado cambió y la que había ya no se puede leer.') : ''}
    <p class="ai-step">Paso 1 de 3 · Elige tu IA</p>
    <div class="ai-picks">${CG.connected ? '' : pick('cgStart()', 'Usar mi cuenta de ChatGPT', 'Sin clave: solo inicias sesión', 'main')}${(AI.providers || []).map(p => pick(`aiPick('${esc(p.id)}')`, p.name, (AI_HELP[p.id] || [''])[0])).join('')}</div>`;
}
// Pasos 2 y 3: conseguir la clave y pegarla.
function aiForm() {
  const name = (AI.providers.find(p => p.id === aiNew) || {}).name,
    [, url, how, needs] = AI_HELP[aiNew] || [];
  return `<div class="set-row"><b class="grow">${esc(name)}</b><button class="btn ghost" onclick="aiPick('')">Elegir otra</button></div>
    ${
      url
        ? `<p class="ai-step">Paso 2 de 3 · Consigue tu clave</p>
    <ol class="steps"><li>Abre la página de claves e inicia sesión.</li><li>${esc(how)}</li><li>Copia la clave entera. Suele mostrarse una sola vez.</li></ol>
    <div class="set-row ai-get"><a id="aiGet" class="btn" href="${url}" target="_blank" rel="noopener noreferrer">Abrir la página de claves</a><span class="muted">${esc(needs)}</span></div>`
        : `<p class="ai-step">Paso 2 de 3 · Escribe su dirección</p>
    <label for="aiUrl" class="lbl">Dirección de la API</label><input id="aiUrl" class="input" style="width:100%" type="url" autocomplete="off" placeholder="https://ia.ejemplo.com/v1">`
    }
    <p class="ai-step">Paso 3 de 3 · Pégala aquí</p>
    <form class="set-row" onsubmit="event.preventDefault();aiConnect()"><input id="aiKey" class="input grow" type="password" autocomplete="off" aria-label="Clave de ${esc(name)}" aria-describedby="aiCost"><button id="aiGo" class="btn primary">Conectar</button></form>
    <p id="aiCost" class="muted">Para comprobar que funciona, Argoz clasifica un botón de ejemplo. Esa prueba cuesta muy poco, pero se cobra en tu cuenta.</p>
    <div id="aiMsg" role="alert"></div>`;
}
// Ya hay clave: cómo fue la prueba, y lo que se puede cambiar.
function aiConnected() {
  const failed = aiProof && aiProof.error;
  const proof = !AI.model
    ? callout('action', 'Falta elegir un modelo', 'Elige uno de la lista y pulsa Guardar.')
    : !aiProof
      ? ''
      : failed
        ? callout('problem', 'Tu IA todavía no funciona', aiWhy(failed))
        : callout(
            'info',
            'Listo, tu IA funciona',
            `Ha clasificado un botón de ejemplo: «${aiProof.text}» → ${aiProof.event}.${AI.active === 'chatgpt' ? ' ChatGPT sigue respondiendo primero; puedes cambiarlo abajo.' : ''}`
          );
  return `<div class="set-row"><span class="dot ${AI.model && !failed ? 'green' : 'amber'}"></span><span class="grow"><b>${esc(AI.name)}</b>${AI.provider === 'custom' ? ' · ' + esc(AI.host) : ''}</span>${AI.model ? '<button id="aiTry" class="btn" data-tip="Hace una petición real, que se cobra en tu cuenta" onclick="aiTest()">Probar</button>' : ''}<button class="btn ghost danger" onclick="aiOff()">Quitar</button></div>
      <div id="aiMsg" role="status" tabindex="-1">${proof}</div>
      ${
        CG.connected
          ? `<div class="set-row" style="margin-top:14px"><label for="aiFirst" class="grow">Usar primero${tip('Si el primero no está disponible, por ejemplo por el límite del plan, responde el otro.')}</label><select id="aiFirst" class="input" onchange="aiSave({ first: this.value }, 'Orden guardado')">${[
              ['chatgpt', 'ChatGPT'],
              ['key', AI.name]
            ]
              .map(([k, l]) => `<option value="${k}" ${k === AI.first ? 'selected' : ''}>${esc(l)}</option>`)
              .join('')}</select></div>`
          : ''
      }
      <details class="ai-more" ${AI.model && !failed ? '' : 'open'}><summary>Opciones avanzadas</summary>
      <label for="aiModel" class="lbl">Modelo</label>
      <div class="set-row"><input id="aiModel" class="input grow" list="aiModels" autocomplete="off" placeholder="Elige o escribe un modelo" value="${esc(AI.model || '')}" onfocus="aiList()"><button class="btn ${AI.model ? '' : 'primary'}" onclick="aiSave({ model: $('aiModel').value.trim() }, 'Modelo guardado')">Guardar</button></div>
      <datalist id="aiModels">${aiModels.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</datalist></details>`;
}
function aiPick(id) {
  if ($('aiKey')) $('aiKey').value = ''; // la clave escrita era para otro proveedor
  aiNew = id;
  reSettings('aiUrl');
  const next = id ? $('aiGet') || $('aiUrl') : document.querySelector('.ai-pick');
  if (next) next.focus();
}
async function aiSave(patch, msg) {
  await once(async () => {
    await call('/api/ai', { method: 'PUT', body: JSON.stringify(patch) });
    if (patch.first === undefined) aiProof = null;
    await cgLoad();
    toast(msg);
    reSettings('aiModel');
  }, reSettings);
}
// Guarda la clave (se comprueba al guardarla) y la prueba. Si no vale, la casilla se queda como está para corregirla.
async function aiConnect() {
  const key = $('aiKey').value.trim(),
    url = $('aiUrl') ? $('aiUrl').value.trim() : undefined,
    fail = text => ($('aiMsg').innerHTML = callout('problem', 'No se pudo conectar', text));
  if (!key) {
    $('aiKey').focus();
    return fail('Pega aquí tu clave.');
  }
  const btn = $('aiGo');
  btn.disabled = true;
  btn.textContent = 'Comprobando…';
  const r = await aiPut('PUT', { provider: aiNew, key, url });
  if (r.error) {
    if (!btn.isConnected) return toast(r.error, true); // se fue a otra vista mientras tanto
    btn.disabled = false;
    btn.textContent = 'Conectar';
    return fail(r.error);
  }
  if (r.provider !== aiNew) toast('Esa clave es de ' + r.name + ': se conectó con ese proveedor');
  aiNew = '';
  aiModels = r.models || [];
  aiProof = r.model ? await aiPut('POST') : null;
  await aiShow();
}
async function aiTest() {
  const btn = $('aiTry');
  btn.disabled = true;
  btn.textContent = 'Probando…';
  aiProof = await aiPut('POST');
  await aiShow();
}
async function aiShow() {
  await cgLoad();
  if (view !== 'settings') return;
  reSettings();
  if ($('aiMsg')) $('aiMsg').focus();
}
// La lista de modelos se pide al ir a cambiarlo, no en cada visita.
async function aiList() {
  if (aiModels.length) return;
  const r = await call('/api/ai_models').catch(() => null);
  if (!Array.isArray(r)) return;
  aiModels = r;
  $('aiModels').innerHTML = r.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
}
async function aiOff() {
  if (!confirm('¿Quitar la clave de ' + AI.name + '?')) return;
  aiModels = [];
  await aiSave({ provider: null }, 'Clave quitada');
}
async function cgStart() {
  await once(async () => {
    const { url } = await call('/api/chatgpt/start', { method: 'POST' });
    window.open(url, '_blank', 'noopener');
    cgConnecting = true;
    reSettings();
  });
}
async function cgFinish() {
  await once(async () => {
    await call('/api/chatgpt/finish', { method: 'POST', body: JSON.stringify({ url: $('cgUrl').value }) });
    cgConnecting = false;
    await cgLoad();
    toast('ChatGPT conectado');
    render();
  });
}
async function cgOff() {
  if (!confirm('¿Desconectar ChatGPT?' + (AI.model ? '' : ' Se detendrá el análisis.'))) return;
  await once(async () => {
    await call('/api/chatgpt/disconnect', { method: 'POST' });
    await cgLoad();
    toast('ChatGPT desconectado');
    render();
  });
}

// ===== Carga =====
async function loadAll() {
  const turn = ++loads,
    id = site;
  loading = true;
  failed = false;
  sel = null;
  items = [];
  phoneDetail = false;
  [CFG, CAT, PAGES, HEALTH, HE, HOOK] = [{}, null, { rules: [], paths: [] }, {}, {}, {}];
  render();
  const [list, cfg, cat, pages, health, he, caps, hook] = await Promise.all(
    ['elements', 'config', 'catalog', 'pages', 'health', 'health_events', 'captures', 'webhook'].map(p => getJ(p, id).catch(() => null))
  );
  if (turn !== loads) return; // se eligió otro sitio mientras tanto
  // Sin lo imprescindible no se pinta nada: guardar encima de unos ajustes que no llegaron borraría los que hay.
  failed = !Array.isArray(list) || !cfg || !cat || !pages;
  if (!failed) {
    [items, CFG, CAT, PAGES, HEALTH, HE, HOOK] = [list, cfg, cat, pages, health || {}, he || {}, hook || {}];
    CAPS = new Set(Array.isArray(caps) ? caps : []);
    loading = false;
  }
  render();
}
// Los sitios que puede ver quien entró, agrupados por cliente. Devuelve la respuesta si falló.
async function loadSites() {
  const r = await F('/api/sites').catch(() => null);
  if (!r || !r.ok) return r || { status: 0 };
  SITES = await r.json();
  if (!Array.isArray(SITES)) SITES = [];
  drawSites();
}
function drawSites() {
  const option = x => `<option value="${esc(x.id)}" ${x.id === site ? 'selected' : ''}>${esc(x.name || x.id)}</option>`,
    clients = [...new Set(SITES.map(x => x.client || ''))].sort((a, b) => !a - !b || a.localeCompare(b));
  $('siteSel').innerHTML = $('crumbSel').innerHTML = clients
    .map(c => {
      const list = SITES.filter(x => (x.client || '') === c)
        .map(option)
        .join('');
      return clients.length > 1 || c ? `<optgroup label="${esc(c || 'Sin asignar')}">${list}</optgroup>` : list;
    })
    .join('');
}
// Sin acceso a la API se dice qué falta, en lugar de quedarse cargando.
function blocked(status) {
  const [title, text] =
    status === 503
      ? ['Falta activar Argoz', 'Quien lo instaló tiene que crear tu enlace con «npm run access». Ábrelo para quedar como propietario.']
      : ['No se pudo conectar con Argoz', 'Vuelve a intentarlo en un momento.'];
  $('content').innerHTML =
    `<div class="empty" role="alert"><b>${title}</b><p>${text}</p><button class="btn primary" onclick="location.reload()">Reintentar</button></div>`;
}
(async () => {
  if (DEMO) {
    await loadScript('/dashboard-demo.js');
    $('demoTag').classList.remove('hide');
  }
  if (!DEMO) {
    const r = await fetch('/api/auth/state').catch(() => null);
    if (!r || !r.ok) return blocked(r && r.status);
    const st = await r.json();
    ME = st.user;
    if (inviteLink) {
      await loadAccess();
      return showInvite(inviteLink);
    }
    if (!st.open && (accessLink || !ME)) {
      await loadAccess();
      return showAccess(st, accessLink);
    }
  }
  if (ME && ME.role === 'owner') {
    await loadAccess();
    await loadScript('/team.js');
    VIEWS.splice(4, 0, ['team', 'Equipo']);
  }
  const failed = await loadSites();
  if (failed) return blocked(failed.status);
  if (!SITES.length && !boss())
    return ($('content').innerHTML =
      '<div class="empty" style="padding-top:140px"><b>Aún no tienes proyectos</b><p>Pide a quien te invitó que te asigne uno.</p></div>');
  if (readOnly()) new MutationObserver(lock).observe(document.querySelector('.main'), { childList: true, subtree: true });
  if (!site || !SITES.some(x => x.id === site)) site = (SITES[0] && SITES[0].id) || 'demo';
  drawSites();
  if (!VIEWS.some(v => v[0] === view)) view = 'events';
  await cgLoad();
  await loadAll();
})();
