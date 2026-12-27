// Señales de que una lectura no sirve: fija un valor que cambia entre visitas o usa un selector que se rompe solo.
// Las comparten la revisión que se le devuelve a la IA (problems.ts) y la limpieza final (finalize.ts).
import { isObj } from '../shared/guards.ts';
import { itemTexts, neighbors, rowTexts, viewTexts, type Context, type Outcome } from '../shared/context.ts';
import type { Source } from '../shared/params.ts';

// Rutas posicionales largas o clases con hash.
const BADSEL = /nth-(of-type|child)|(\s*>\s*\S+){3,}|__[a-z0-9]{4,}\b|\bcss-[a-z0-9]+|\bsc-[a-z]/i;
export const fragile = (v: Source): boolean => v.source === 'dom' && BADSEL.test(String(v.selector || ''));

// Pasos posteriores del embudo: la memoria completa value/items/currency (nunca transaction_id).
const LATER = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/;
export const fromMemory = (event: string, field: string): boolean => LATER.test(event) && field !== 'transaction_id';

// Qué se espera de un parámetro según su nombre.
export const nameLike = (k: string): boolean => /(^|_)(name|title|brand|category|variant)$/.test(k);
export const nameOK = (t: string): boolean => {
  const l = (t.match(/[a-zà-ÿ]/gi) || []).length,
    d = (t.match(/[0-9]/g) || []).length;
  return l >= 3 && l > d;
};

// Textos que vio la IA (bloque, filas, página, resultado): sirven para detectar valores "fijos" que en realidad son dinámicos.
const norm = (s: unknown): string =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
export function seenTexts(ctx: Context, out: Outcome[]): string[] {
  return [
    ctx.text,
    ctx.heading,
    ctx.title,
    ctx.choice,
    ctx.media,
    ...[...itemTexts(ctx), ...viewTexts(ctx), ...rowTexts(ctx).flat()].map(x => x.t),
    ...neighbors(ctx).map(x => x.text),
    ...out.flatMap(o => (o.added || []).map(x => x.text))
  ]
    .filter(Boolean)
    .map(norm)
    .filter(x => x.length >= 2);
}
// ¿El parámetro fija un valor dinámico? (const que aparece en pantalla, o un patrón cuyo grupo capturado —o el patrón entero
// si no tiene grupo— es literalmente un texto visible: "(Mat Pro 6 mm)", "1203", "(Reformer|Mat|Privada)").
// Los textos FUERA del grupo ("Número del pedido:\s*(\d+)") son etiquetas, y esas sí están bien.
export function hardcoded(v: Source, seen: string[]): boolean {
  const hit = (n: string): boolean => n.length >= 2 && seen.some(s => s === n || (n.length >= 4 && s.includes(n)));
  if (v.source === 'const') return hit(norm(isObj(v.value) ? '' : v.value));
  if (v.pattern && /^(page|item|path|url)$/.test(v.source)) {
    const pattern = String(v.pattern),
      target = pattern.match(/\((?!\?)([^()]*)\)/)?.[1] ?? pattern;
    const parts = target
      .replace(/\\[sdwbSDWB]|[\^$.*+?{}[\]]|\\./g, ' ')
      .split('|')
      .map(norm)
      .filter(x => x.length >= 3);
    return parts.some(hit);
  }
  return false;
}
