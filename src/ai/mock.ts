// SOLO PARA PRUEBAS sin IA (AI_MOCK=1): reglas simples en lugar de un modelo.
import { neighbors, type Context, type Outcome } from '../shared/context.ts';
import type { Answer } from './answer.ts';

const slug = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 25) || 'item';

function mockRoute(c: Context): Answer {
  if ((c.types || []).includes('Product')) {
    const price = { source: 'jsonld', path: 'offers.price', type: 'number' };
    return {
      event: 'view_item',
      kind: 'ecommerce',
      confidence: 0.8,
      reason: 'mock: página con JSON-LD Product',
      params: {
        currency: { source: 'jsonld', path: 'offers.priceCurrency' },
        value: price,
        items: { source: 'array', of: [{ item_name: { source: 'jsonld', path: 'name' }, price }] }
      }
    };
  }
  if (/gracias|thank|success|confirm/i.test(c.path + ' ' + c.title + ' ' + c.heading)) {
    const event = c.from ? 'conversion_' + slug(c.from) : 'conversion';
    return { event, kind: 'custom', params: {}, confidence: 0.5, reason: 'mock: página de confirmación' };
  }
  return { event: 'ignore', kind: 'custom', params: {}, confidence: 0.5, reason: 'mock: route' };
}
export function mock(c: Context, o: Outcome | null): Answer {
  const t = (c.text || '').toLowerCase(),
    h = c.href || '',
    f = c.fields || '';
  const nb = neighbors(c);
  const pn = nb.find(n => /\d[.,]\d{2}/.test(n.text) && /[€$]|eur|usd/i.test(n.text)),
    hn = nb.find(n => /(^|>)h1/.test(n.sel));
  const dlg = (o?.added || []).some(a => a.role === 'dialog');
  const cur = /\$|usd/i.test(pn?.text || '') ? 'USD' : 'EUR';
  const fixed = (value: unknown) => ({ source: 'const', value });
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
    const price = { source: 'dom', selector: pn ? pn.sel : 'body', extract: 'number' };
    return {
      event: 'add_to_cart',
      kind: 'ecommerce',
      confidence: 0.9,
      reason: 'mock',
      params: {
        currency: fixed(cur),
        value: price,
        items: { source: 'array', of: [{ item_name: { source: 'dom', selector: hn ? hn.sel : 'h1' }, price, quantity: fixed(1) }] }
      }
    };
  }
  if (/checkout|finalizar|pagar|comprar/.test(t)) return { event: 'begin_checkout', kind: 'ecommerce', params: {}, confidence: 0.5 };
  return { event: (dlg ? 'open_' : 'click_') + slug(t || h), kind: 'custom', params: {}, confidence: 0.4 };
}
