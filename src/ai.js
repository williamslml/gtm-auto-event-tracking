// Proveedor de IA, auto-reparación y clasificación por lotes.
import { flag, anyPath, readJson, trace } from './pages.js';
import { askChatGPT, ready as chatgptReady, modelJson, AI_MS } from './chatgpt.js';
import { catalogFor, catalogPrompt, enforce, STD_EVENTS, ITEM_FIELDS as GA4_ITEMS, SECTIONS } from './catalog.js';
const NAME = /^[a-z][a-z0-9_]{0,39}$/;
export const SENS = /"source":"(storage|cookie|message)"/;
const slug = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 25) || 'item';

const SYSTEM = cat => `You classify web interactions for analytics tagging. Reply ONLY JSON:
{"event":"<a name from the EVENT CATALOG> or 'ignore'","params":{...},"confidence":0-1,"reason":"short, written in Spanish","conversion":true|false,"section":"<page type, ONLY for element.tag route>"}
For every PAGE (element.tag "route"), ALWAYS return "section" = the page type, one of: ${SECTIONS.join(', ')} (decide from what the page shows, not from its URL name), even when the event is "ignore".
${catalogPrompt(cat)}
CATALOG RULES: "event" MUST be one of the catalog names; if no catalog event fits what this element really does, return "ignore" (never invent names, never stretch an event to cover something else). Params MUST be among that event's listed params (custom params only with their allowed values). Ecommerce events follow GA4 exactly: required params present, items[] only with GA4 item fields.
"conversion" = true only if this event means a business result happened (lead sent, sign-up done, purchase, booking, subscription...), false for interactions (clicks, views, selections, attempts like form_send).
If conversion is true for a CLICK/SUBMIT (not a page), also return "success_text": a short case-insensitive regex built from the words of the SUCCESS message seen in outcome.added (e.g. "te sumamos|revisa tu correo"), that would not match an error/validation message. Many backends answer HTTP 200 even on failure, so this visible text is the real proof. Omit it if no success message was seen.
Param recipe = where to READ a value in the page (never write values). Each param is a flat object with a "source" key. FORMAT ONLY (invented names, do not copy them):
{"param_a":{"source":"dom","selector":"#some-id h3","fallbacks":["h3"]},"param_b":{"source":"jsonld","path":"offers.price","type":"number"},"param_c":{"source":"const","value":"x"}}
Only add params that carry real information for this element; an empty params object is fine.
Sources and their keys: const{value}, item{pick:"prominent|number|match|index",n?,pattern?,extract?}, page{same keys as item}, rows{of:{param:recipe}}, element{attr?} (the clicked element itself: its text, or one of its attributes listed in element.data), dom{selector,near?:true,attr?,extract?:"number",fallbacks?:[]}, meta{name}, jsonld{path}, global{path}, url_param{name}, storage{store:"local|session",key,path?}, cookie{name}, message{path,origin?}, array{of:[{param:recipe}]}.
Prefer stable selectors (id, data-*, aria-*).
Sites are built with anything (Elementor, React/TypeScript builds with hashed classes, nested divs): do NOT rely on classes, attributes or semantic tags existing.
When element.item exists, the clicked element sits inside a repeated block (card/row/tile; item.twins = how many similar blocks). item.texts lists that block's visible texts in order with font size (fs), weight (fw), num (has digits) and self (text of the clicked element itself).
For values of that block, ALWAYS use source "item" (works without any selector): {"source":"item","pick":"prominent","n":0} = n-th most prominent text by font size then weight (0 = biggest; check item.texts: the price may be bigger than the title); prefer prominence ranks over positions, since badges/labels shift positions between blocks; {"source":"item","pick":"number","n":0} = n-th text containing digits (careful: titles like "4 clases" also contain digits; for prices prefer the prominence rank or a match pattern that only fits the price format seen in item.texts); {"source":"item","pick":"match","pattern":"regex"} = first text matching your regex (capture group 1 if present); {"source":"item","pick":"index","n":2} = n-th text. Add "extract":"number" for numeric values.
Page-level values without selectors: {"source":"page","pick":"prominent|number|match|index",...} works like item but over the whole visible page (element.view shows its most prominent texts and texts with numbers). Use it for order numbers, totals, product names on a detail page, booking summaries; "match" with a capture group is the most reliable, e.g. {"source":"page","pick":"match","pattern":"pedido[^\\w]*([A-Z0-9-]{3,})"}.
Pages often have SEVERAL repeated groups (order lines, but also summary boxes like number/date/total, menus, related items): element.rows.groups lists the candidates with a sample of their first row. ALWAYS add "match":"<regex>" to a rows recipe with something every wanted row contains and the other groups do not (e.g. "×\\\\s*\\\\d+" for order lines, "\\\\$" for product rows). Inside a row, name and quantity may share one text ("Mat Pro 6 mm × 3"): capture the parts with match groups, e.g. item_name {"source":"item","pick":"match","pattern":"^(.*?)\\\\s*×"}, quantity {"source":"item","pick":"match","pattern":"×\\\\s*(\\\\d+)","extract":"number"}. GA4 price is the UNIT price: if a row only shows the line subtotal, omit price rather than using the subtotal.
Lists of products/lines (cart, order summary): element.rows (if present) describes the page's repeated rows (count and 2 sample rows with their texts). For items[] use {"source":"rows","of":{"item_name":{"source":"item","pick":"prominent"},"price":{"source":"item","pick":"match","pattern":"...","extract":"number"},"quantity":{...}}}: inside "of", source "item" refers to each row.
Values can live ANYWHERE: visible text, the URL query (element.query: names + value shape, e.g. {"name":"order","shape":"4 dígitos"}), the #hash, path segments (/checkout/order-received/5025/ → normalized path shows :id), JSON-LD, storage, cookies. Sources for the URL: url_param{name} (query or #hash param), path{index} (segment position, negative = from the end) or path{pattern} (regex with capture group), url{pattern} (regex over path+query+hash).
FALLBACK CHAIN: any param recipe may add "or":[recipe,...] tried in order when the main source gives nothing. Use it for critical params, especially ids and totals, e.g. "transaction_id":{"source":"page","pick":"match","pattern":"pedido[^\\d]*(\\d+)","or":[{"source":"url_param","name":"order"},{"source":"path","index":-1},{"source":"storage","store":"session","key":"last_order","path":"id"}]}. Only list sources that the context shows actually exist.
APPROVED EXAMPLES: input.approved_examples (if any) are recipes a PERSON approved for similar situations, maybe on other sites with different HTML. They show the naming, the params worth capturing, the sources that worked (item/page/rows/memory/url…) and how the conversion was confirmed. Follow their approach when the situation really matches (same kind of action and outcome), adapting patterns and sources to THIS element's texts; never copy their literal values, and ignore them if the situation differs.
SITE CONTEXT: input.site_events lists events this site already has (name + param names). Reuse their names for the same behavior, and remember that values captured by earlier events of the same visitor can be read later with memory (e.g. a booking can take date/time/service from select_date/select_time/select_service: {"source":"memory","param":"date"}), always with "or" to the page as fallback.
RELATION: input.relation.reached_after lists the actions that led to THIS page (and how they were classified); input.relation.leads_to_page tells the page THIS action lands on and how it was classified. Exactly one of the pair is the conversion: if the action is an attempt (form_send) and the page shows the result, the PAGE is the conversion (e.g. sign_up, generate_lead, purchase), even if its URL/title say nothing. Never leave both as non-conversions when the page confirms success.
Funnel memory: {"source":"memory","param":"value|currency|items|coupon|cart_items|<any param>","event"?:"<event name>"} reads the most recent value captured by EARLIER events (any event) of the same visitor session (add_to_cart → view_cart → begin_checkout → purchase; cart_items = cart accumulated from add_to_cart). At runtime, required ecommerce fields of later steps (view_cart, begin_checkout, add_shipping_info, add_payment_info, purchase) that are missing on the page are completed from memory automatically (never transaction_id). Always prefer what the page shows; memory is the fallback.
Site storage: element.stores lists the site's localStorage/sessionStorage keys with the SHAPE of their JSON (no values) and cookie names. Sources storage{store:"local|session",key,path} and cookie{name} can read them at event time but require manual approval; use them only when the value is not visible on the page (e.g. a cart or order object kept in storage).
Messages from embedded widgets: {"source":"message","path":"data.total","origin"?:"https://host"} reads a value from the last message sent by an iframe of input.site.frame_origins (paths come from the shapes in outcome.ext). Only when the value is nowhere on the page and that origin is listed; it always requires manual approval.
NAME LIMIT: if input.site.only_events exists, the site reached its limit of event names: use one of those names or "ignore".
Site facts: input.site.currency is THE currency of this site; for currency always use {"source":"const","value":<that code>} when it is known.
Use source "element" (optionally attr from element.data) only for the clicked element's own text/attribute, and dom selectors only for page-level values (e.g. page h1) and only if stable; NEVER long nth-of-type chains or hashed classes. Ecommerce events (add_to_cart, begin_checkout, purchase...) use params currency, value, items(array of item_id,item_name,price,quantity), purchase also transaction_id.
Use "ignore" for decorative elements and for anything the catalog does not cover.
Option groups: element.group (count, options) means the click was on ONE of several sibling buttons of the same kind (days, hours, sizes, colors, tabs, share icons, filters). They all share this recipe: use the catalog event for that kind of choice (if any) and read the chosen option with {"source":"element"}; never hard-code one option.
Other non-click signals (element.tag): "scroll" (text = depth reached, e.g. "75%", on a page type; useful for content reading such as articles, usually ignore on short pages), "video" (text = start | progress N% | complete; media = video label; the element is the video), "frame" (the user started interacting with an iframe: host, title; e.g. an embedded video, map, booking or payment widget — its inside is invisible), "change" (a select/radio/checkbox/range changed: text = field label, choice = chosen option; e.g. filters, variants, plan toggles; read the choice with {"source":"element"}), "list" (a repeated list came into view: rows; e.g. view_item_list / search results). Map them to the catalog event that matches (scroll, video_*, view_item_list…) or ignore them.
If element.tag is "route" it is a PAGE LOAD, not a click. Fields: path (normalized), title, heading (h1), types (JSON-LD @types), og (og:type), from (text of the action that led here, may be empty), view (the most prominent visible texts of the page, in reading order, with font size: what a person sees), query (NAMES of the URL parameters present; values are never sent).
PARAMS WITH ANALYTIC VALUE (only among the params the catalog lists for the chosen event): once you know what happened, fill the params a marketer would want in reports, read from the page at event time, never invented:
- what was chosen or converted: plan/product/service/option name, price/value, quantity (from item, element, or url_param when query contains a matching name such as "plan", "producto", "servicio", "id");
- the kind of conversion as a short const in snake_case (e.g. lead_type, form_name, signup_method) when it adds meaning;
- the step that led here when useful: a const describing the origin, not the raw text.
Do NOT add page_location, page_title, URL or referrer (GA4 already collects them), timestamps, or anything personal (names, emails, phones, free text typed by the user). There is no fixed number of params: some events need none, others several (e.g. a booking: service, date, time, price; a purchase: id, value, currency, items, coupon, shipping). Add every param that carries real information, nothing weaker.
FIXED vs DYNAMIC: use "const" ONLY for facts that never change for this element (a category label you name: lead_type, form_name, method). Anything that varies between users, clicks, products, dates or orders (names, prices, quantities, dates, times, ids, chosen options) MUST be read at event time (item, page, rows, element, url_param, path, url, storage, memory), never hard-coded from what you saw once.
Several outcomes: input.outcomes_seen lists different results observed for the SAME action (e.g. a success and an error). Classify the action by what it achieves when it succeeds; success_text must match ONLY the success message, never the error one.
NAMING (always catalog names): form_send is ONLY for a submit that leads to a SEPARATE confirmation page (that page is the conversion). If the success is confirmed on the same page (message, dialog, toast), the submit IS the conversion: use the catalog event of what it achieves (e.g. generate_lead, sign_up, or a custom catalog conversion) with conversion=true. A button that only opens a form or dialog is not a conversion: use a matching catalog event or ignore it.
Avoid double counting: a click that only scrolls or opens part of the same page (outcome without navigation, network request or dialog; href starting with "#") is not a conversion. If a form submit leads to a confirmation page, the confirmation page is the reliable conversion; name the form submit as an attempt (form_send) or reuse the same name only if no confirmation page exists.
Every site is different: decide from this context only, never assume the site is a shop.
PERSONAL DATA: never use a person's name, address, document id (RUT/DNI), email or phone as a parameter value, not even from a confirmation page ("Gracias, Juan"); texts already show them as [nombre], [dirección], [id], [email], [phone] — never read those.
CART CHANGES: outcome.row compares the clicked row before/after (its numbers, whether it disappeared, how many rows). In a cart or mini-cart, a click that removes the row or lowers its quantity is remove_from_cart (quantity: the row's quantity for a removal, {"source":"const","value":1} for a single "−" click); one that raises it is add_to_cart (quantity 1 per "+" click). Read item_name and price from the clicked row (source item).
WIDGETS AND POPUPS: outcome.ext lists messages from embedded widgets (iframes: forms, calendars, chats) with their shape only, and popup windows (social login). A widget message whose keys/values mean "submitted/booked/completed" is the success of that widget's form; returning from a login popup and then seeing the account is login (or sign_up if the page says it is a new account).
STEPS WITHOUT URL CHANGE: element.step means the main title changed while the URL stayed the same (single-page checkout, wizard): classify it as that step (begin_checkout, add_shipping_info, add_payment_info, form_step…) using the title and the visible content.
Many sites ignore good practices: URLs, titles and ids are often meaningless or misleading (/p/4821, /form-ok-2, "Página 3", a confirmation shown on the same URL or in a popup). NEVER decide from the path or title name alone. The evidence is what a person SEES (view, heading, outcome.added texts, dialogs) and what HAPPENED (from = the action that led here, outcome.net = requests sent and their status, outcome.url/landed = navigation after the action). A conversion is confirmed by that evidence, e.g. a submit followed by a 2xx request and/or a visible confirmation message, wherever it appears. Return an event only when the page itself has analytic value, e.g. a detail page of the site's main content (product, property, course, vehicle, article...) or a confirmation/success page reached after a conversion (order, lead, sign-up, booking, quote, subscription, payment, download...). Use the catalog event for that conversion (standard or custom); if none fits, ignore. Use ecommerce kind only when the page really exposes order/product data. Return "ignore" for ordinary pages (home, listings without value, legal, blog index, search) and never return page_view (GTM already sends it).`;

export async function ask(env, system, user) {
  const r = await fetch(env.LLM_URL || 'https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(AI_MS),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.LLM_KEY },
    body: JSON.stringify({ model: env.LLM_MODEL || 'gpt-4o-mini', response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(user) }] })
  });
  if (!r.ok) throw new Error('LLM ' + r.status);
  return modelJson((await r.json()).choices[0].message.content);
}

// SOLO PARA PRUEBAS sin LLM (AI_MOCK=1): reglas simples. Sustituye por un LLM real.
function mock(c, o) {
  const t = (c.text || '').toLowerCase(), h = c.href || '', f = c.fields || '';
  const nb = c.neighbors || [], pn = nb.find(n => /\d[.,]\d{2}/.test(n.text) && /[€$]|eur|usd/i.test(n.text)), hn = nb.find(n => /(^|>)h1/.test(n.sel));
  const dlg = ((o && o.added) || []).some(a => a.role === 'dialog');
  const cur = /\$|usd/i.test(pn?.text || '') ? 'USD' : 'EUR';
  if (c.tag === 'route') {
    if ((c.types || []).includes('Product')) return { event: 'view_item', kind: 'ecommerce', confidence: .8, reason: 'mock: página con JSON-LD Product',
      params: { currency: { source: 'jsonld', path: 'offers.priceCurrency' }, value: { source: 'jsonld', path: 'offers.price', type: 'number' },
        items: { source: 'array', of: [{ item_name: { source: 'jsonld', path: 'name' }, price: { source: 'jsonld', path: 'offers.price', type: 'number' } }] } } };
    if (/gracias|thank|success|confirm/i.test(c.path + ' ' + c.title + ' ' + c.heading)) return { event: c.from ? 'conversion_' + slug(c.from) : 'conversion', kind: 'custom', params: {}, confidence: .5, reason: 'mock: página de confirmación' };
    return { event: 'ignore', kind: 'custom', params: {}, confidence: .5, reason: 'mock: route' };
  }
  if (h === 'tel:' || h === 'mailto:') return { event: 'contact', kind: 'standard', params: { method: { source: 'const', value: h === 'tel:' ? 'phone' : 'email' } }, confidence: .8 };
  if (/\.(pdf|zip|docx?|xlsx?)$/i.test(h)) return { event: 'file_download', kind: 'standard', params: { file_name: { source: 'const', value: h.split('/').pop() } }, confidence: .8 };
  if (c.tag === 'form') return { event: /password/.test(f) ? 'sign_up' : /email/.test(f) ? 'generate_lead' : 'submit_form', kind: 'standard', params: { form_id: { source: 'const', value: c.formId || '' } }, confidence: .75 };
  if (/a[ñn]ad|agregar|add to (cart|bag)|carrito/.test(t)) return { event: 'add_to_cart', kind: 'ecommerce', confidence: .9, reason: 'mock',
    params: { currency: { source: 'const', value: cur }, value: { source: 'dom', selector: pn ? pn.sel : 'body', extract: 'number' },
      items: { source: 'array', of: [{ item_name: { source: 'dom', selector: hn ? hn.sel : 'h1' }, price: { source: 'dom', selector: pn ? pn.sel : 'body', extract: 'number' }, quantity: { source: 'const', value: 1 } }] } } };
  if (/checkout|finalizar|pagar|comprar/.test(t)) return { event: 'begin_checkout', kind: 'ecommerce', params: {}, confidence: .5 };
  return { event: (dlg ? 'open_' : 'click_') + slug(t || h), kind: 'custom', params: {}, confidence: .4 };
}

// Huella de plantilla para páginas: tipos de contenido (JSON-LD que no sea de todo el sitio, u og:type distinto de website)
// indican una página de detalle; entonces el último segmento (el slug) no cuenta y /producto/a ≈ /producto/b.
const SITEWIDE = new Set(['WebSite', 'WebPage', 'Organization', 'Corporation', 'LocalBusiness', 'BreadcrumbList', 'SiteNavigationElement', 'SearchAction', 'ImageObject', 'Person', 'ReadAction', 'EntryPoint']);
const routeTok = c => {
  const s = (c.path || '/').split('/').filter(Boolean), ty = c.types || [];
  const detail = s.length > 1 && (ty.some(t => !SITEWIDE.has(t)) || (c.og && c.og !== 'website'));
  return new Set(['route', 'n:' + s.length, ...(detail ? s.slice(0, -1) : s).map((x, i) => i + ':' + x), ...ty.map(t => 't:' + t), c.og ? 'og:' + c.og : ''].filter(Boolean));
};
// Normaliza recetas al formato que lee argoz.js ({source:'dom',selector:...}). Algunos modelos escriben {dom:{selector:...}}.
const SOURCES = ['const', 'section', 'zone', 'item', 'page', 'rows', 'memory', 'path', 'url', 'element', 'dom', 'meta', 'jsonld', 'global', 'url_param', 'storage', 'cookie', 'message', 'array', 'selected'];
function normParams(params) {
  const out = {};
  for (const [k, v] of Object.entries(params && typeof params === 'object' ? params : {})) {
    if (!v || typeof v !== 'object') continue;
    let r = v;
    if (!r.source) { const s = Object.keys(r).find(x => SOURCES.includes(x)); if (!s) continue; r = { source: s, ...(typeof r[s] === 'object' ? r[s] : { value: r[s] }) }; }
    if (!SOURCES.includes(r.source)) continue;
    if (r.source === 'array') r = { ...r, of: (Array.isArray(r.of) ? r.of : [r.of]).filter(Boolean).map(normParams) };
    if (r.source === 'rows') r = { ...r, of: normParams(Array.isArray(r.of) ? Object.assign({}, ...r.of) : r.of) };   // una receta por fila
    if (r.or) { const alt = Object.values(normParams(Object.fromEntries((Array.isArray(r.or) ? r.or : [r.or]).map((x, i) => [i, x])))); if (alt.length) r = { ...r, or: alt }; else { const { or, ...rest } = r; r = rest; } }
    out[k] = r;
  }
  return out;
}

// Eventos con items[] (esquema GA4): si la IA deja campos de item sueltos o parte un item en varios, se reordena.
const ITEM_EVENTS = Object.entries(STD_EVENTS).filter(([, e]) => e.params.includes('items')).map(([k]) => k);
const ITEM_FIELDS = GA4_ITEMS;   // campos de items[] de GA4 (catalog.js)
function shapeItems(event, p) {
  if (!ITEM_EVENTS.includes(event)) return p;
  const out = { ...p };
  if (out.items && out.items.source === 'array' && out.items.of.length > 1 && out.items.of.every(o => Object.keys(o).every(k => ITEM_FIELDS.includes(k))))
    out.items = { ...out.items, of: [Object.assign({}, ...out.items.of)] };          // [{item_name},{price}] → [{item_name, price}]
  const loose = Object.keys(out).filter(k => ITEM_FIELDS.includes(k) && k !== 'coupon');
  if (!out.items && loose.length) { out.items = { source: 'array', of: [Object.fromEntries(loose.map(k => [k, out[k]]))] }; loose.forEach(k => delete out[k]); }
  return out;
}

// ---- Validación de recetas ----
const REQ = Object.fromEntries(Object.entries(STD_EVENTS).filter(([, e]) => e.req?.length).map(([k, e]) => [k, e.req]));   // obligatorios GA4
const BADSEL = /nth-(of-type|child)|(\s*>\s*\S+){3,}|__[a-z0-9]{4,}\b|\bcss-[a-z0-9]+|\bsc-[a-z]/i;   // rutas posicionales largas o clases con hash
function walkParams(p, fn) { for (const [k, v] of Object.entries(p || {})) { fn(k, v); if (v?.source === 'rows') walkParams(v.of, fn); if (v?.source === 'array') (v.of || []).forEach(o => walkParams(o, fn)); } }
function itemObjs(items) { return !items ? [] : items.source === 'rows' ? [items.of || {}] : items.source === 'array' ? (items.of || []) : []; }
// Problemas que se le devuelven a la IA para un segundo intento.
// Textos que vio la IA (bloque, filas, página, resultado): sirven para detectar valores "fijos" que en realidad son dinámicos.
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
function seenTexts(ctx, out) {
  const t = [ctx?.text, ctx?.heading, ctx?.title, ctx?.choice, ctx?.media];
  (ctx?.item?.texts || []).forEach(x => t.push(x.t)); (ctx?.view || []).forEach(x => t.push(x.t));
  (ctx?.rows?.sample || []).flat().forEach(x => t.push(x.t)); (ctx?.neighbors || []).forEach(x => t.push(x.text));
  (Array.isArray(out) ? out : [out]).forEach(o => (o?.added || []).forEach(x => t.push(x.text)));
  return t.filter(Boolean).map(norm).filter(x => x.length >= 2);
}
// ¿El parámetro fija un valor dinámico? (const que aparece en pantalla, o un patrón cuyo grupo capturado —o el patrón entero
// si no tiene grupo— es literalmente un texto visible: "(Mat Pro 6 mm)", "1203", "(Reformer|Mat|Privada)").
// Los textos FUERA del grupo ("Número del pedido:\s*(\d+)") son etiquetas, y esas sí están bien.
function hardcoded(v, seen) {
  const hit = n => n.length >= 2 && seen.some(s => s === n || (n.length >= 4 && s.includes(n)));
  if (v?.source === 'const') return hit(norm(v.value));
  if (v?.pattern && /^(page|item|path|url)$/.test(v.source)) {
    const g = String(v.pattern).match(/\((?!\?)([^()]*)\)/), target = g ? g[1] : String(v.pattern);
    const parts = target.replace(/\\[sdwbSDWB]|[\^$.*+?{}[\]]|\\./g, ' ').split('|').map(x => norm(x)).filter(x => x.length >= 3);
    return parts.some(hit);
  }
  return false;
}
function problems(r, ctx, out0) {
  const p = normParams(r.params), out = [], seen = seenTexts(ctx, out0);
  walkParams(p, (k, v) => {
    if (k === 'currency' || !hardcoded(v, seen)) return;
    // Un número o texto fijado que aparece en pantalla (precio, nombre, fecha, hora, id) cambia entre usuarios: debe leerse.
    out.push(`param "${k}" hard-codes a value visible on the page (${JSON.stringify(v.value ?? v.pattern)}), which changes between products/clicks/orders; read it generically at event time (a pattern that captures ANY value, item/rows/element/url_param/path/memory) instead`);
  });
  // Prueba en seco: se aplica la receta a los textos capturados (bloque del clic / página) y se mira si el resultado tiene sentido.
  const dry = (k, v) => {
    if (!v || !['item', 'page'].includes(v.source)) return;
    const pool = (v.source === 'item' ? (ctx?.item?.texts || []).filter(x => v.self || !x.self) : (ctx?.view || [])).map(x => ({ t: x.t, fs: x.fs || 0, fw: x.fw || 400 }));
    if (!pool.length) return;
    let res;
    if (v.pick === 'prominent') res = pool.slice().sort((a, b) => b.fs - a.fs || b.fw - a.fw)[v.n || 0]?.t;
    else if (v.pick === 'index') res = pool[v.n || 0]?.t;
    else if (v.pick === 'number') res = pool.filter(x => /\d/.test(x.t))[v.n || 0]?.t;
    else return;   // los patrones se prueban en el navegador
    const nameLike = /(^|_)(name|title|id|brand|category|variant)$/.test(k), numLike = /(^|_)(value|price|quantity|amount|count|qty)$/.test(k);
    if (res == null) out.push(`param "${k}": ${v.pick}${v.n ? ' n=' + v.n : ''} finds nothing in the captured texts`);
    else if (nameLike && !nameOK(res)) out.push(`param "${k}" would read "${res}" (no letters) — pick the text that is actually the name (check fs/fw and order in the texts)`);
    else if (numLike && !/\d/.test(res)) out.push(`param "${k}" would read "${res}" (no digits) — pick the text with the number`);
  };
  walkParams(p, dry);
  // Catálogo: parámetros permitidos para el evento y valores permitidos de los parámetros propios.
  const ce = ctx?.__cat?.events?.[r.event];
  if (ce) for (const [k, v] of Object.entries(p)) {
    if (!ce.params.includes(k)) out.push(`param "${k}" is not in the catalog for ${r.event}; allowed params: ${ce.params.join(', ') || '(none)'}`);
    const vals = ctx.__cat.params[k]?.values;
    if (vals && v?.source === 'const' && !vals.includes(String(v.value))) out.push(`param "${k}" must be one of: ${vals.join(', ')}`);
  }
  // Almacenamiento/cookies: último recurso (exigen aprobación manual). Si el valor existe en memoria del embudo o en la página, se usa eso.
  const memParams = new Set((ctx?.__known || []).flatMap(k => k.params));
  walkParams(p, (k, v) => { if (!['storage', 'cookie'].includes(v?.source)) return;
    if (/\d{3,}/.test(v.key || v.name || '')) out.push(`param "${k}" reads storage key "${v.key || v.name}", which contains an id of ONE visit; never hard-code ids in keys`);
    else if (memParams.has(k)) out.push(`param "${k}" is already captured by an earlier event (input.site_events): read it with {"source":"memory","param":"${k}"} instead of storage (storage needs manual approval)`); });
  for (const [k, v] of Object.entries(p)) if (v?.source === 'rows' && k !== 'items') out.push(`param "${k}" uses rows (a list of ALL rows) for a single value; read the chosen value instead (element, item, page, or memory of an earlier event such as select_* — see input.site_events)`);
  if (ctx?.rows && REQ[r.event] && p.items?.source === 'array' && JSON.stringify(p.items).includes('"page"')) out.push('the page has repeated rows (element.rows): build items with {"source":"rows","of":{...}} so every line is captured, not a fixed array');
  walkParams(p, (k, v) => { if (v?.source === 'dom' && BADSEL.test(v.selector || '')) out.push(`param "${k}" uses a fragile selector "${v.selector}"; use item/page/rows sources instead`); });
  for (const o of itemObjs(p.items)) for (const k of Object.keys(o)) if (!ITEM_FIELDS.includes(k)) out.push(`items field "${k}" is not a GA4 item field (${ITEM_FIELDS.join(', ')})`);
  const later = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/.test(r.event);   // la memoria del embudo completa value/items/currency
  if (REQ[r.event]) for (const f of REQ[r.event]) if (!(later && f !== 'transaction_id') && !(f in p) && !(f === 'items' && ITEM_FIELDS.some(k => k in p))) out.push(`${r.event} requires "${f}" (GA4); read it from the page (item/page/rows), the URL or memory — if it truly cannot be read, answer "ignore"`);
  return out;
}
// Limpieza final (determinista): quita lo inválido y fija la moneda del sitio.
// Corrección determinista con los textos capturados: si un nombre leería un texto sin letras ("$") o un precio uno sin números,
// se apunta al texto más destacado que sí cumple. Dentro de filas (rows) se usa una fila de muestra.
const nameOK = t => { const l = (String(t).match(/[a-zà-ÿ]/gi) || []).length, d = (String(t).match(/[0-9]/g) || []).length; return l >= 3 && l > d; };
const prom = (a, b) => (b.fs || 0) - (a.fs || 0) || (b.fw || 400) - (a.fw || 400);
function fixPick(k, v, pool) {
  if (!v || !['item', 'page'].includes(v.source) || !['prominent', 'index', 'number'].includes(v.pick) || !pool.length) return v;
  const list = pool.filter(x => v.self || !x.self);
  const ordered = v.pick === 'prominent' ? list.slice().sort(prom) : v.pick === 'number' ? list.filter(x => /\d/.test(x.t)) : list;
  const cur = ordered[v.n || 0]?.t;
  const nameLike = /(^|_)(name|title|brand|category|variant)$/.test(k), numLike = /(^|_)(value|price|amount)$/.test(k);
  const best = test => { const s = list.slice().sort(prom), i = s.findIndex(x => test(x.t)); return i < 0 ? v : { ...v, pick: 'prominent', n: i }; };
  if (nameLike && (cur == null || !nameOK(cur))) return best(nameOK);
  if (numLike && (cur == null || !/\d/.test(cur))) return { ...best(t => /\d/.test(t)), extract: 'number' };
  return v;
}
function fixParams(p, ctx) {
  const itemPool = ctx?.item?.texts || [], pagePool = ctx?.view || [], rowPool = (ctx?.rows?.sample || [])[0] || [];
  const one = (k, v, inRow) => v?.source === 'item' ? fixPick(k, v, inRow ? rowPool : itemPool) : v?.source === 'page' ? fixPick(k, v, pagePool) : v;
  const out = {};
  for (const [k, v] of Object.entries(p || {})) {
    if (v?.source === 'array') out[k] = { ...v, of: (v.of || []).map(o => Object.fromEntries(Object.entries(o).map(([a, b]) => [a, one(a, b, false)]))) };
    else if (v?.source === 'rows') out[k] = { ...v, of: Object.fromEntries(Object.entries(v.of || {}).map(([a, b]) => [a, one(a, b, true)])) };
    else out[k] = one(k, v, false);
  }
  return out;
}
function cleanParams(p, currency, seen = []) {
  const out = { ...p };
  for (const [k, v] of Object.entries(out)) if (v?.source === 'dom' && BADSEL.test(v.selector || '')) delete out[k];
  for (const [k, v] of Object.entries(out)) if (v?.source === 'rows' && k !== 'items') delete out[k];   // una lista entera no es un valor
  // Si tras el reintento sigue fijando un valor dinámico, se quita: mejor sin el dato que con uno falso para el resto de casos.
  for (const [k, v] of Object.entries(out)) if (k !== 'currency' && hardcoded(v, seen)) delete out[k];
  if (out.items) {
    const fix = o => Object.fromEntries(Object.entries(o).filter(([k, v]) => ITEM_FIELDS.includes(k) && !(v?.source === 'dom' && BADSEL.test(v.selector || '')) && !hardcoded(v, seen)));
    if (out.items.source === 'rows') out.items = { ...out.items, of: fix(out.items.of || {}) };
    if (out.items.source === 'array') out.items = { ...out.items, of: (out.items.of || []).map(fix).filter(o => Object.keys(o).length) };
    if (!itemObjs(out.items).some(o => Object.keys(o).length)) delete out.items;
  }
  // La moneda del sitio manda siempre (venga como venga la propuesta de la IA).
  if (currency && (out.currency || 'value' in out || 'items' in out || 'price' in out)) out.currency = { source: 'const', value: currency };
  return out;
}
// Guarda solo las claves indicadas sobre la configuración actual: lo que alguien cambie mientras tanto en el dashboard no se pisa.
export const saveKeys = (db, id, patch) => {
  const e = Object.entries(patch).filter(([, v]) => v !== undefined);
  return e.length ? db.prepare(`update sites set config=json_set(config,${e.map(([k]) => `'$.${k}',json(?)`).join(',')}) where id=?`).bind(...e.map(([, v]) => JSON.stringify(v)), id).run() : null;
};
// La moneda se fija una sola vez: si ya hay una guardada, manda esa.
const saveCurrency = (db, id, cur) => db.prepare("update sites set config=json_set(config,'$.currency',?) where id=? and json_extract(config,'$.currency') is null").bind(cur, id).run();

// ---- Aprender de lo aprobado ----
// Firma de una situación (sin valores concretos): tipo de elemento, palabras del texto, tipos de página, campos,
// si hay filas/bloque, y qué pasó después (petición con 2xx, mensaje, navegación). Sirve para encontrar casos parecidos en otros sitios.
function exTok(ctx, out) {
  const t = new Set(['tag:' + (ctx?.tag || '')]);
  String(ctx?.text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\d+/g, ' ').split(/[^a-z]+/).filter(w => w.length >= 3).forEach(w => t.add('w:' + w));
  (ctx?.types || []).forEach(x => t.add('type:' + x));
  String(ctx?.fields || '').split(',').map(f => f.split(':')[1]).filter(Boolean).forEach(x => t.add('field:' + x));
  if (ctx?.group) t.add('group'); if (ctx?.item) t.add('item'); if (ctx?.rows) t.add('rows'); if ((ctx?.query || []).length) t.add('query');
  if (ctx?.from) t.add('from');
  for (const o of [out].flat()) {
    if (!o) continue;
    if ((o.net || []).some(n => n.s >= 200 && n.s < 300 && n.m !== 'GET')) t.add('write2xx');
    if ((o.added || []).length) t.add('msg');
    if (o.url || o.landed) t.add('nav');
  }
  return t;
}
const jacc = (a, b) => { let i = 0; a.forEach(x => b.has(x) && i++); return i / (a.size + b.size - i || 1); };
// Solo recetas aprobadas a mano (curaduría humana). Las masivas o automáticas no enseñan, para no propagar errores.
async function loadExamples(db) {
  const rows = (await db.prepare("select e.site, e.fp, e.ctx, e.outcome, r.event, r.kind, r.params, r.confirm from elements e join recipes r on r.id=e.recipe_id where e.status in ('approved','healed') and r.approved_how='manual' order by r.updated_at desc limit 300").all()).results;
  return rows.map(x => { const ctx = readJson(x.ctx, {}), out = readJson(x.outcome); return { ...x, ctx, out, t: exTok(ctx, out) }; });
}
function similarExamples(all, ctx, out, site, fp) {
  const t = exTok(ctx, out);
  return all.filter(e => !(e.site === site && e.fp === fp)).map(e => ({ e, s: jacc(t, e.t) })).filter(x => x.s >= 0.3).sort((a, b) => b.s - a.s).slice(0, 3)
    .map(({ e, s }) => ({ similarity: +s.toFixed(2), same_site: e.site === site,
      situation: { tag: e.ctx.tag, text: e.ctx.text, fields: e.ctx.fields, types: e.ctx.types, group: !!e.ctx.group, has_rows: !!e.ctx.rows, outcome: e.out ? { net: e.out.net, added: (e.out.added || []).slice(0, 2), navigated: !!(e.out.url || e.out.landed) } : null },
      approved_recipe: { event: e.event, kind: e.kind, params: JSON.parse(e.params || '{}'), confirm: e.confirm ? JSON.parse(e.confirm) : undefined } }));
}
// ¿Dos pasadas dicen cosas distintas? Evento, si es conversión, o parámetros muy diferentes.
function disagree(a, b) {
  if (a.event !== b.event) return true;
  // La conversión la fija el catálogo, no la IA: no cuenta como desacuerdo.
  const ka = new Set(Object.keys(normParams(a.params)).filter(k => k !== 'currency')), kb = new Set(Object.keys(normParams(b.params)).filter(k => k !== 'currency'));
  return (ka.size || kb.size) ? jacc(ka, kb) < 0.5 : false;
}

// Cuándo se envía una conversión. La IA solo dice si ES una conversión; la mecánica la fija el servidor a partir de lo observado:
// - página (route): solo si se llegó tras una acción en esta sesión → no cuenta recargas ni visitas directas.
// - acción con una petición de escritura que respondió 2xx: se espera a que esa petición vuelva a responder 2xx.
function confirmFor(conversion, isRoute, out, successText) {
  if (!conversion) return null;
  if (isRoute) return { from: true };
  // Petición de escritura con 2xx; '?' = vista por PerformanceObserver (método desconocido): vale cualquier método.
  const w = (out?.net || []).find(n => /^(POST|PUT|PATCH|\?)$/.test(n.m) && n.s >= 200 && n.s < 300);
  if (!w) return null;
  const c = { m: w.m === '?' ? null : w.m, p: w.p };
  try { if (successText && String(successText).length <= 120) { new RegExp(successText, 'i'); c.ok = String(successText); } } catch { /* regex inválida: solo 2xx */ }
  return c;
}

// Regla fija contra conversiones duplicadas: si una acción (p. ej. enviar un formulario) lleva a una página
// clasificada con el MISMO evento, la conversión se cuenta en la página (solo existe si el envío funcionó)
// y la acción pasa a ser un intento: form_send (catálogo). No depende del nombre de la URL.
async function dedupe(db, site, isRoute, ctx, out, ev, rid, cat) {
  const landedSql = "coalesce(json_extract(e.outcome,'$.landed.path'), json_extract(e.outcome,'$.url'))";
  const actions = isRoute
    ? (await db.prepare(`select e.fp, json_extract(e.ctx,'$.tag') tag, r.id rid, r.params from elements e join recipes r on r.id=e.recipe_id where e.site=? and json_extract(e.ctx,'$.tag')!='route' and r.event=? and ${landedSql}=?`).bind(site, ev, ctx.path).all()).results
    : (out && (out.landed?.path || out.url)) && (await db.prepare(`select 1 from elements e join recipes r on r.id=e.recipe_id where e.site=? and json_extract(e.ctx,'$.tag')='route' and json_extract(e.ctx,'$.path')=? and r.event=?`).bind(site, out.landed?.path || out.url, ev).first())
      ? [{ tag: ctx.tag, rid, params: null }] : [];
  for (const a of actions) {
    // La acción pasa a ser un intento: form_send (catálogo) si es un formulario y está en el catálogo; si no, se ignora.
    if (a.tag !== 'form' || !cat?.events?.form_send) {
      await db.prepare("update elements set status='ignored', recipe_id=null where site=? and recipe_id=?").bind(site, a.rid).run();
      continue;
    }
    const params = JSON.parse(a.params || (await db.prepare('select params from recipes where id=?').bind(a.rid).first()).params || '{}');
    const kept = enforce('form_send', params, cat) || {};
    await db.prepare("update recipes set event='form_send', kind='custom', params=?, confirm=null, reason=coalesce(reason,'') || ' (la conversión se cuenta en la página de destino)' where id=?")
      .bind(JSON.stringify(kept), a.rid).run();
  }
}

const tok = c => c.tag === 'route' ? routeTok(c) : new Set([c.tag, c.role, c.type, ...(c.text || '').toLowerCase().split(/\W+/), c.href || '', ...(c.fields || '').split(',')].filter(Boolean));
// Heredar una receta exige que sea lo mismo con más o menos palabras. Si cada lado tiene algo que el otro no (Activar/Desactivar, otro
// destino, /exito y /error) o los formularios piden campos distintos (acceso/registro), es otra cosa y la decide la IA.
const heir = (a, t, ctx) => ctx.tag === 'form' ? a.t.size === t.size && [...t].every(x => a.t.has(x)) : [...t].every(x => a.t.has(x)) || [...a.t].every(x => t.has(x));
const jac = (a, b) => { let i = 0; a.forEach(x => b.has(x) && i++); return i / (a.size + b.size - i || 1); };

// Huella igual a la del script (djb2 con xor), para calcular la huella de una página plantilla.
const h36 = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
// Historial del plan de medición (Catálogo).
const logc = (db, site, fp, event, action, detail) => db.prepare('insert into changes(site,t,fp,event,action,detail) values(?,?,?,?,?,?)').bind(site, Date.now(), fp, event || null, action, detail || null).run().catch(() => {});
// Plantillas de URL (punto 2): páginas hermanas (/productos/a, /productos/b) del mismo tipo de página → /productos/:item.
// Una sola página plantilla con la receta del mejor representante; las sueltas quedan fusionadas (no se muestran ni se clasifican).
async function learnTemplates(env, site, cfg) {
  const db = env.DB, rows = (await db.prepare("select fp, ctx, status, recipe_id, section, alias_of, count from elements where site=? and kind='route' and status!=?").bind(site.id, 'merged').all()).results.map(r => ({ ...r, c: readJson(r.ctx, {}) }));
  const groups = {}, tpls = new Set(cfg.templates || []);
  for (const r of rows) { const p = r.c.path || ''; if (p.endsWith(':item') || r.c.step) continue; const i = p.lastIndexOf('/'); if (i <= 0 || i === p.length - 1) continue; (groups[p.slice(0, i + 1)] = groups[p.slice(0, i + 1)] || []).push(r); }
  let added = 0;
  for (const [pre, list] of Object.entries(groups)) {
    if (list.length < 2) continue;
    const secs = new Set(list.map(r => r.section)), sec = [...secs][0];
    const aliased = list.some(r => r.alias_of && list.some(x => x.fp === r.alias_of));
    if (!aliased && !(secs.size === 1 && sec && !['home', 'otra'].includes(sec))) continue;
    const best = list.find(r => ['approved', 'healed'].includes(r.status) && r.recipe_id) || list.find(r => r.recipe_id) || list[0];
    const tp = pre + ':item', tfp = h36('route|' + tp);
    await db.batch([
      db.prepare("insert into elements(site,fp,kind,ctx,count,paths,status,recipe_id,section,first_seen,last_seen) values(?,?,'route',?,?,?,?,?,?,?,?) on conflict(site,fp) do nothing")
        .bind(site.id, tfp, JSON.stringify({ ...best.c, path: tp, example: best.c.path }), list.reduce((a, r) => a + (r.count || 1), 0), JSON.stringify([tp]), best.status === 'merged' ? 'pending' : best.status, best.recipe_id || null, best.section || null, Date.now(), Date.now()),
      db.prepare(`update elements set status='merged', alias_of=? where site=? and fp in (select value from json_each(?))`).bind(tfp, site.id, JSON.stringify(list.map(r => r.fp)))]);   // un solo parámetro: D1 admite 100 por consulta
    if (!tpls.has(pre)) { tpls.add(pre); added++; }
    await logc(db, site.id, tfp, null, 'plantilla de página', tp + ' agrupa ' + list.length + ' páginas');
  }
  if (added) { cfg.templates = [...tpls]; await saveKeys(db, site.id, { templates: cfg.templates }); await env.CACHE.delete('r:' + site.id); }
}

// Una sola pasada a la vez por sitio (cron y botón Clasificar). El bloqueo caduca solo si el proceso muere y se renueva en cada elemento.
const LIMIT = 'límite de nombres de evento: ';
const LOCK_MS = 5 * 60e3;
export async function classify(env, site, limit = 10) {
  const db = env.DB, k = 'lock:classify:' + site.id, id = crypto.randomUUID(), val = () => (Date.now() + LOCK_MS) + '|' + id;
  const got = await db.prepare('insert into ai_state(k,v) values(?,?) on conflict(k) do update set v=excluded.v where cast(ai_state.v as integer)<?').bind(k, val(), Date.now()).run();
  if (!got.meta.changes) return 0;
  const beat = () => db.prepare("update ai_state set v=? where k=? and v like ?").bind(val(), k, '%|' + id).run();
  try { const n = await pass(env, site, limit, beat); await repair(env, site, beat).catch(e => trace('reparar', site.id, e)); return n; }
  finally { await db.prepare('delete from ai_state where k=? and v like ?').bind(k, '%|' + id).run(); }
}

// Receta propia para un elemento que la comparte con otros: así cambiarla solo le afecta a él.
export async function ownRecipe(db, site, fp, id) {
  if (!await db.prepare('select 1 from elements where recipe_id=? and not (site=? and fp=?) limit 1').bind(id, site, fp).first()) return id;
  const rid = (await db.prepare('insert into recipes(site,event,kind,params,confidence,reason,sensitive,created_by,updated_at,confirm,approved_how) select site,event,kind,params,confidence,reason,sensitive,created_by,?,confirm,approved_how from recipes where id=?').bind(Date.now(), id).run()).meta.last_row_id;
  await db.prepare('update elements set recipe_id=? where site=? and fp=? and recipe_id=?').bind(rid, site, fp, id).run();
  return rid;
}

// Errores al pedir otra receta. CONTENT: por lo que se envió, repetirlo igual no sirve. ACCESS: clave, saldo, modelo o límite, y afecta a
// todas las peticiones. Los demás (caída, tiempo agotado) son de esa petición y se reintentan en otra pasada.
const CONTENT = /^((LLM|ChatGPT) (400|413|422)\b|Respuesta incompleta|ChatGPT falló: (context_length|invalid_prompt))/, ACCESS = /^(LLM|ChatGPT) (401|402|403|404|429)\b/;
// Recetas activas que ya no leen un dato obligatorio (avisos de /report): tras tres sesiones se pide otra a la IA, si falla la
// mayoría de los intentos de sus dos últimos días con uso (un carrito vacío de vez en cuando no es una receta rota), como mucho una vez por
// semana y elemento. La activa sigue igual; la nueva queda como alternativa y la decide una persona.
async function repair(env, site, beat) {
  const db = env.DB, cfg = site.config, pre = 'report:' + site.id + ':', now = Date.now();
  const rows = (await db.prepare("select a.k, a.v, e.fp, e.ctx, e.outcome, r.* from ai_state a join elements e on e.site=? and a.k=?||e.fp join recipes r on r.id=e.recipe_id where substr(a.k,1,?)=? and json_extract(a.v,'$.n')>=3 and coalesce(json_extract(a.v,'$.asked'),0)<? and e.status in ('approved','healed') and r.review is null and (select sum(u)>sum(f) from (select unresolved u, fires+coalesce(covered,0) f from stats s where s.site=e.site and s.fp=e.fp order by s.day desc limit 2)) order by coalesce(json_extract(a.v,'$.tried'),0) limit 3")
    .bind(site.id, pre, pre.length, pre, now - 7 * 864e5).all()).results;
  if (!rows.length) return;
  const cg = await chatgptReady(env), cat = catalogFor(cfg);
  if (!cg && !env.LLM_KEY) return;
  for (const row of rows) {
    await beat();
    const rep = readJson(row.v, {}), ctx = rep.ctx || readJson(row.ctx, {}), out = readJson(row.outcome), old = readJson(row.params, {}), input = {
      element: ctx, outcome_after_action: out, site: { currency: cfg.currency || null, frame_origins: cfg.allowed_frame_origins }, previous_answer: { event: row.event, params: old },
      problems: rep.missing.map(k => `param "${k}" no longer finds a value on the current page; read it another way and keep the event "${row.event}"`) };
    let a;
    try { a = await (cg ? askChatGPT(env, SYSTEM(cat), input) : ask(env, SYSTEM(cat), input)); }
    catch (e) {
      if (ACCESS.test(e.message)) throw e;
      trace('reparar', site.id, e);
      if (!e.bad && !CONTENT.test(e.message)) { await db.prepare("update ai_state set v=json_set(v,'$.tried',?) where k=?").bind(Date.now(), row.k).run(); continue; }   // primero las que aún no se han intentado
    }
    // Se vuelve a contar desde cero: solo se pide otra si los fallos siguen.
    await db.prepare("update ai_state set v=json_set(v,'$.asked',?,'$.n',0) where k=?").bind(now, row.k).run();
    if (a?.event !== row.event || !cat.events[row.event]) continue;
    const next = enforce(row.event, cleanParams(fixParams(shapeItems(row.event, normParams(a.params)), ctx), cfg.currency, seenTexts(ctx, out)), cat);
    const params = { ...next, ...old, ...Object.fromEntries(rep.missing.filter(k => next[k]).map(k => [k, next[k]])) };   // solo cambia lo que fallaba
    if (rep.missing.some(k => !params[k] || JSON.stringify(params[k]) === JSON.stringify(old[k]))) continue;   // no arregla lo que falla
    const review = JSON.stringify({ event: row.event, params, conversion: cat.events[row.event].conversion === true, reason: 'La receta activa dejó de leer: ' + rep.missing.join(', ') + '. Elige si usas la nueva.' });
    await db.prepare('update recipes set review=? where id=?').bind(review, await ownRecipe(db, site.id, row.fp, row.id)).run();
    await logc(db, site.id, row.fp, row.event, 'receta nueva por revisar', 'dejó de leer: ' + rep.missing.join(', '));
  }
}

async function pass(env, site, limit, beat) {
  const cfg = site.config, db = env.DB, now = Date.now();
  await learnTemplates(env, site, cfg).catch(e => trace('plantillas', site.id, e));
  const pg = cfg.pages || [], P = r => readJson(r.paths, []);
  const rows = (await db.prepare("select * from elements where site=? and status='pending' order by count desc limit 60").bind(site.id).all()).results
    .filter(r => readJson(r.ctx))                                                    // un contexto dañado no bloquea la cola
    .filter(r => !P(r).length || !P(r).every(x => flag(pg, x, 'ignore')))           // páginas ignoradas no se clasifican
    .sort((a, b) => anyPath(pg, P(b), 'priority') - anyPath(pg, P(a), 'priority'))  // páginas prioritarias primero
    .slice(0, limit);
  if (!rows.length) return 0;
  // Referencias para la similitud. Las páginas también se comparan con páginas propuestas o ignoradas de la misma plantilla,
  // para no llamar a la IA una vez por cada producto o artículo.
  const appr = (await db.prepare("select fp,ctx,recipe_id,status,kind,section,misses,present_ever from elements where site=? and ((status in ('approved','healed') and recipe_id is not null) or (kind='route' and (status='ignored' or (status='proposed' and recipe_id is not null))))").bind(site.id).all()).results
    .filter(r => readJson(r.ctx)).map(r => ({ ...r, t: tok(JSON.parse(r.ctx)) }));
  let n = 0, cg = null, examples = null, bad = null;
  // Nombres de evento en uso. Al llegar a max_event_names solo se reutilizan esos.
  const names = (await db.prepare("select distinct r.event from recipes r join elements e on e.recipe_id=r.id where e.site=? and e.status in ('approved','healed','proposed')").bind(site.id).all()).results.map(r => r.event);
  const cat = catalogFor(cfg);   // catálogo efectivo: GA4 estándar + propio del sitio
  const full = () => names.length >= (cfg.max_event_names ?? 150);
  const setError = m => db.prepare("insert or replace into ai_state(k,v) values('error',?)").bind(m).run();
  for (const row of rows) try {
    await beat();
    const ctx = JSON.parse(row.ctx), out = readJson(row.outcome), t = tok(ctx);
    // 1) Auto-reparación por similitud
    let best = null, score = 0;
    const isRoute = ctx.tag === 'route';
    for (const a of appr) { if ((a.kind === 'route') !== isRoute || !heir(a, t, ctx)) continue; const s = jac(t, a.t); if (s > score) { score = s; best = a; } }
    if (best && score >= 0.75) {
      // Misma plantilla de página → mismo tipo de página (section).
      if (best.status === 'ignored') { await db.prepare("update elements set status='ignored',alias_of=?,section=coalesce(?,section) where site=? and fp=? and status='pending'").bind(best.fp, best.section || null, site.id, row.fp).run(); n++; continue; }
      // Misma receta → lo que llega a GA4 no cambia: si el original estaba activo, el reencontrado queda activo solo (recuperación).
      const st = ['approved', 'healed'].includes(best.status) ? 'healed' : 'proposed';
      const upd = await db.prepare("update elements set recipe_id=?,alias_of=?,status=?,section=coalesce(?,section) where site=? and fp=? and status='pending'").bind(best.recipe_id, best.fp, st, best.section || null, site.id, row.fp).run();
      if (!upd.meta.changes) continue;   // alguien decidió sobre este elemento mientras tanto: el original no se toca
      if (st === 'healed') await logc(db, site.id, row.fp, null, 'reparado', 'se volvió a encontrar el elemento (similitud ' + Math.round(score * 100) + ' %)');
      if (st === 'healed' && best.present_ever && best.misses >= 3) await db.prepare("update elements set status='merged', alias_of=? where site=? and fp=?").bind(row.fp, site.id, best.fp).run();
      await db.prepare('insert into heal_log(site,old_fp,new_fp,score,at) values(?,?,?,?,?)').bind(site.id, best.fp, row.fp, score, now).run();
      n++; continue;
    }
    // 2) Clasificación con IA
    let r;
    // Moneda del sitio: la de su JSON-LD/meta si existe; si no, la primera que se fijó. Una sola para todo el sitio.
    if (!cfg.currency && /^[A-Z]{3}$/.test(ctx.currency || '')) { cfg.currency = ctx.currency; await saveCurrency(db, site.id, cfg.currency); }
    // Contexto del sitio: eventos que ya existen (con sus parámetros, para poder leerlos de la memoria del embudo)
    // y relación acción ↔ página: qué acciones llevan a esta página, o a qué página lleva esta acción y cómo quedó clasificada.
    const known = (await db.prepare("select r.event, r.params, max(case when e.status in ('approved','healed') then 1 else 0 end) ok from recipes r join elements e on e.recipe_id=r.id where r.site=? and e.status in ('approved','healed','proposed') group by r.event limit 40").bind(site.id).all()).results
      .map(k => ({ event: k.event, params: Object.keys(JSON.parse(k.params || '{}')), approved: !!k.ok }));
    const landed = "coalesce(json_extract(e.outcome,'$.landed.path'), json_extract(e.outcome,'$.url'))";
    const relation = isRoute
      ? { reached_after: (await db.prepare(`select json_extract(e.ctx,'$.tag') tag, coalesce(nullif(json_extract(e.ctx,'$.text'),''), json_extract(e.ctx,'$.fields')) what, r.event from elements e left join recipes r on r.id=e.recipe_id where e.site=? and ${landed}=? limit 5`).bind(site.id, ctx.path).all()).results }
      : (out?.landed?.path || out?.url) ? { leads_to_page: { path: out.landed?.path || out.url, ...((await db.prepare(`select e.status, r.event from elements e left join recipes r on r.id=e.recipe_id where e.site=? and json_extract(e.ctx,'$.tag')='route' and json_extract(e.ctx,'$.path')=?`).bind(site.id, out.landed?.path || out.url).first()) || { status: 'not classified yet' }) } } : undefined;
    // Ejemplos: recetas que una persona aprobó A MANO en cualquier sitio, para elementos que se parecen a este.
    if (!examples) examples = await loadExamples(db);
    const exs = similarExamples(examples, ctx, out, site.id, row.fp);
    let alt = null;
    try {
      const outs = readJson(row.outcomes, out ? [out] : []);
      const input = { element: ctx, outcome_after_action: out, outcomes_seen: outs.length > 1 ? outs : undefined, relation, site_events: known, approved_examples: exs.length ? exs : undefined, paths: P(row), site: { currency: cfg.currency || null, frame_origins: cfg.allowed_frame_origins, only_events: full() ? names : undefined } };
      if (cg === null) cg = await chatgptReady(env);   // conectado y sin pausa por límite del plan
      // Fuera del catálogo = ignorar (la IA no puede inventar eventos).
      const inCat = x => (x.event !== 'ignore' && !cat.events[x.event]) ? { ...x, event: 'ignore', reason: 'fuera del catálogo: ' + x.event }
        : x.event !== 'ignore' && full() && !names.includes(x.event) ? { ...x, event: 'ignore', reason: LIMIT + x.event } : x;
      const callAI = async x => {
        const a = await (cg ? askChatGPT(env, SYSTEM(cat), x) : ask(env, SYSTEM(cat), x));
        if (!a || typeof a.event !== 'string' || !a.event) throw Object.assign(new Error('La IA respondió sin evento'), { bad: true });
        return inCat(a);
      };
      if (cg || env.LLM_KEY) {
        // Doble pasada en paralelo: si las dos respuestas no coinciden, la propuesta queda marcada para revisión manual.
        const second = cfg.double_check === false ? null : callAI(input).catch(() => null);
        r = await callAI(input);
        // Validación con un reintento: si la receta tiene problemas, se le devuelven a la IA para que la corrija.
        const errs = r && r.event !== 'ignore' ? problems(r, { ...ctx, __known: known, __cat: cat }, out) : [];
        if (errs.length) { const r2 = await callAI({ ...input, previous_answer: r, problems: errs }).catch(() => null); if (r2 && r2.event) r = r2; }
        const b = second && await second;
        if (b && b.event && disagree(r, b)) {
          // Si la primera ignoró y la segunda propone algo, se propone (para no perder un evento) y se muestra la duda.
          if (r.event === 'ignore') { alt = { event: 'ignore', reason: r.reason || null }; r = b; }
          else {
            const clean = x => x.event === 'ignore' ? {} : enforce(x.event, cleanParams(fixParams(shapeItems(x.event, normParams(x.params)), ctx), cfg.currency, seenTexts(ctx, out)), cat);
            alt = { event: b.event, params: clean(b), conversion: b.conversion === true, reason: b.reason || null };
            // Tras limpiar, si la alternativa queda igual a la propuesta no hay duda real que mostrar.
            if (alt.event === r.event && JSON.stringify(alt.params) === JSON.stringify(clean(r))) alt = null;
          }
        }
      }
      else if (env.AI_MOCK) r = mock(ctx, out);
      else { await setError('Sin proveedor de IA: conecta ChatGPT desde el dashboard'); break; }
      await db.prepare("delete from ai_state where k='error'").run();
    } catch (e) {
      if (e.bad) { bad = String(e.message); continue; }   // respuesta inservible: ese elemento sigue pending y la cola avanza
      await setError(String(e.message));
      break;   // fallo del proveedor: se reintenta en la siguiente pasada; lo que falta sigue pending
    }
    const sec = isRoute ? (SECTIONS.includes(r?.section) ? r.section : (ctx.path === '/' ? 'home' : 'otra')) : null;   // tipo de página para section
    if (sec) await db.prepare('update elements set section=? where site=? and fp=?').bind(sec, site.id, row.fp).run();
    if (!r || (r.event !== 'ignore' && !cat.events[r.event])) r = { event: 'ignore' };   // cualquier vía (incl. modo de prueba): solo catálogo
    if (r.event === 'ignore') {
      await db.prepare("update elements set status='ignored' where site=? and fp=? and status='pending'").bind(site.id, row.fp).run();
      if (r.reason?.startsWith?.(LIMIT)) await logc(db, site.id, row.fp, null, 'descartado: límite de nombres', r.reason);
      if (isRoute) appr.push({ fp: row.fp, status: 'ignored', kind: 'route', t, section: sec });
      n++; continue;
    }
    // Solo lo que el catálogo permite para ese evento (parámetros, valores, campos GA4 de items).
    const ev = r.event, def = cat.events[ev];
    const clean = enforce(ev, cleanParams(fixParams(shapeItems(ev, normParams(r.params)), ctx), cfg.currency, seenTexts(ctx, out)), cat);
    if (!cfg.currency && clean.currency?.source === 'const' && /^[A-Z]{3}$/.test(clean.currency.value)) { cfg.currency = clean.currency.value; await saveCurrency(db, site.id, cfg.currency); }
    const params = JSON.stringify(clean), sens = SENS.test(params) ? 1 : 0, conf = +r.confidence || 0;
    // Conversión: la define el catálogo (purchase, generate_lead, sign_up y las conversiones propias), no la IA.
    r.conversion = def.conversion === true;
    const outsAll = readJson(row.outcomes, [out]);
    // De todos los resultados vistos, el que tuvo una petición de escritura con 2xx (el éxito, o un "200 con error" que el texto distingue).
    const confirm = confirmFor(r.conversion === true, isRoute, outsAll.find(o => (o?.net || []).some(n => n.s >= 200 && n.s < 300 && ['POST', 'PUT', 'PATCH', '?'].includes(n.m))) || out, r.success_text);
    const why = (r.reason || '') + (exs.length ? ` (con ${exs.length} ejemplo${exs.length > 1 ? 's' : ''} aprobado${exs.length > 1 ? 's' : ''} de otros sitios)` : '');
    // Variantes: ¿ya existe este evento con los mismos parámetros (mismas claves)?
    const later0 = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/.test(ev);
    const incomplete0 = (def.req || []).some(f => !clean[f] && !(later0 && f !== 'transaction_id'));
    const keys = JSON.stringify(Object.keys(clean).sort());
    const mains = (await db.prepare("select r.id, r.params, max(case when e.status in ('approved','healed') then 1 else 0 end) on1 from recipes r join elements e on e.recipe_id=r.id where r.site=? and r.event=? and e.status in ('approved','healed','proposed') and (e.kind='route')=? group by r.id").bind(site.id, ev, isRoute ? 1 : 0).all()).results
      .filter(m => JSON.stringify(Object.keys(JSON.parse(m.params || '{}')).sort()) === keys);
    const same = !alt && !sens && !incomplete0 && mains.find(m => m.params === params);
    if (same) {   // igual al que ya tenemos: no se crea nada, el elemento queda como una ubicación más del evento existente
      await db.prepare("update elements set recipe_id=?,status=? where site=? and fp=? and status='pending'").bind(same.id, same.on1 ? 'approved' : 'proposed', site.id, row.fp).run();
      await logc(db, site.id, row.fp, ev, 'ubicación nueva', 'misma receta que el evento existente');
      n++; continue;
    }
    const feeds = !alt && !sens && !incomplete0 && mains.some(m => m.on1);   // misma salida a GA4, otra forma de leer: alimenta al activo
    const rid = (await db.prepare('insert into recipes(site,event,kind,params,confidence,reason,sensitive,created_by,updated_at,confirm,review) values(?,?,?,?,?,?,?,?,?,?,?)')
      .bind(site.id, ev, def.kind, params, conf, why || null, sens, 'ai', now, confirm && JSON.stringify(confirm), alt && JSON.stringify(alt)).run()).meta.last_row_id;
    // Nunca se aprueban solos: con duda, datos sensibles, conversiones (compras, leads…) ni incompletos (falta un obligatorio GA4
    // que la memoria del embudo no puede completar).
    const later = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/.test(ev);
    const incomplete = (def.req || []).some(f => !clean[f] && !(later && f !== 'transaction_id'));
    const auto = feeds || (cfg.auto_approve && conf >= cfg.auto_threshold && !sens && !alt && !r.conversion && !incomplete);
    if (auto) await db.prepare('update recipes set approved_how=? where id=?').bind(feeds ? 'variant' : 'auto', rid).run();
    // Si mientras la IA respondía alguien decidió sobre este elemento, manda esa decisión.
    const status = auto ? 'approved' : incomplete ? 'ignored' : 'proposed';   // incompleto tras el reintento (falta un obligatorio GA4): no se propone, queda descartado (se puede restaurar)
    if (!(await db.prepare("update elements set recipe_id=?,status=? where site=? and fp=? and status='pending'").bind(rid, status, site.id, row.fp).run()).meta.changes) { await db.prepare('delete from recipes where id=?').bind(rid).run(); continue; }
    if (feeds || auto || incomplete) await logc(db, site.id, row.fp, ev, feeds ? 'variante activada' : auto ? 'aprobado automáticamente' : 'descartado: incompleto', feeds ? 'mismos parámetros que el evento activo, leídos de otra forma' : null);
    if (isRoute) appr.push({ fp: row.fp, recipe_id: rid, status, kind: 'route', t, section: sec });
    await dedupe(db, site.id, isRoute, ctx, out, ev, rid, cat);
    if (!names.includes(ev)) names.push(ev);
    n++;
  } catch (e) { trace('clasificar', site.id, e); }   // un elemento que falla sigue pending y no detiene a los demás
  if (bad) await setError(bad);
  if (n) await env.CACHE.delete('r:' + site.id);
  return n;
}
