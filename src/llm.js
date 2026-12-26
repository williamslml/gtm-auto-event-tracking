// Pregunta a la IA elegida: ChatGPT, un proveedor con clave puesta en el dashboard, la clave del Worker (LLM_KEY) o reglas de prueba.
import { askChatGPT, modelJson, AI_MS } from './chatgpt.js';
import { systemPrompt } from './prompt.js';
import { askProvider } from './providers.js';

// API con la clave del Worker (LLM_KEY): responde un JSON con la clasificación.
export async function ask(env, system, user) {
  const r = await fetch(env.LLM_URL || 'https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(AI_MS),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.LLM_KEY },
    body: JSON.stringify({
      model: env.LLM_MODEL || 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(user) }
      ]
    })
  });
  if (!r.ok) throw new Error('LLM ' + r.status);
  return modelJson((await r.json()).choices[0].message.content);
}

// ai: la que devuelve pickAI (src/aikey.js).
export function askAI(env, ai, cat, input) {
  const system = systemPrompt(cat);
  if (ai.chatgpt) return askChatGPT(env, system, input);
  return ai.env ? ask(env, system, input) : askProvider(ai, system, input);
}

const slug = s =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 25) || 'item';

// SOLO PARA PRUEBAS sin LLM (AI_MOCK=1): reglas simples. Sustituye por un LLM real.
function mockRoute(c) {
  if ((c.types || []).includes('Product')) {
    const price = () => ({ source: 'jsonld', path: 'offers.price', type: 'number' });
    return {
      event: 'view_item',
      kind: 'ecommerce',
      confidence: 0.8,
      reason: 'mock: página con JSON-LD Product',
      params: {
        currency: { source: 'jsonld', path: 'offers.priceCurrency' },
        value: price(),
        items: { source: 'array', of: [{ item_name: { source: 'jsonld', path: 'name' }, price: price() }] }
      }
    };
  }
  if (/gracias|thank|success|confirm/i.test(c.path + ' ' + c.title + ' ' + c.heading)) {
    const event = c.from ? 'conversion_' + slug(c.from) : 'conversion';
    return { event, kind: 'custom', params: {}, confidence: 0.5, reason: 'mock: página de confirmación' };
  }
  return { event: 'ignore', kind: 'custom', params: {}, confidence: 0.5, reason: 'mock: route' };
}
export function mock(c, o) {
  const t = (c.text || '').toLowerCase(),
    h = c.href || '',
    f = c.fields || '';
  const nb = c.neighbors || [];
  const pn = nb.find(n => /\d[.,]\d{2}/.test(n.text) && /[€$]|eur|usd/i.test(n.text)),
    hn = nb.find(n => /(^|>)h1/.test(n.sel));
  const dlg = ((o && o.added) || []).some(a => a.role === 'dialog');
  const cur = /\$|usd/i.test(pn?.text || '') ? 'USD' : 'EUR';
  const fixed = value => ({ source: 'const', value });
  if (c.tag === 'route') return mockRoute(c);
  if (h === 'tel:' || h === 'mailto:')
    return { event: 'contact', kind: 'standard', params: { method: fixed(h === 'tel:' ? 'phone' : 'email') }, confidence: 0.8 };
  if (/\.(pdf|zip|docx?|xlsx?)$/i.test(h))
    return { event: 'file_download', kind: 'standard', params: { file_name: fixed(h.split('/').pop()) }, confidence: 0.8 };
  if (c.tag === 'form') {
    const event = /password/.test(f) ? 'sign_up' : /email/.test(f) ? 'generate_lead' : 'submit_form';
    return { event, kind: 'standard', params: { form_id: fixed(c.formId || '') }, confidence: 0.75 };
  }
  if (/a[ñn]ad|agregar|add to (cart|bag)|carrito/.test(t)) {
    const price = () => ({ source: 'dom', selector: pn ? pn.sel : 'body', extract: 'number' });
    return {
      event: 'add_to_cart',
      kind: 'ecommerce',
      confidence: 0.9,
      reason: 'mock',
      params: {
        currency: fixed(cur),
        value: price(),
        items: { source: 'array', of: [{ item_name: { source: 'dom', selector: hn ? hn.sel : 'h1' }, price: price(), quantity: fixed(1) }] }
      }
    };
  }
  if (/checkout|finalizar|pagar|comprar/.test(t)) return { event: 'begin_checkout', kind: 'ecommerce', params: {}, confidence: 0.5 };
  return { event: (dlg ? 'open_' : 'click_') + slug(t || h), kind: 'custom', params: {}, confidence: 0.4 };
}
