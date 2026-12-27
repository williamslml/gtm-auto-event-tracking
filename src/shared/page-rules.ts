// Reglas por página: { pattern: "/checkout*", priority, watch, ignore }. `*` = comodín. Las rutas llegan normalizadas (/producto/:id).
import { isObj, isText } from './guards.ts';

export interface PageRule {
  pattern: string;
  priority?: unknown;
  watch?: unknown;
  ignore?: unknown;
}
export type RuleFlag = 'priority' | 'watch' | 'ignore';
export const isPageRule = (x: unknown): x is PageRule => isObj(x) && isText(x.pattern);

// Sin expresiones regulares: con varios comodines y una ruta larga podían tardar minutos.
export const match = (pattern: unknown, path: unknown): boolean => {
  const parts = String(pattern).split('*'),
    first = parts.shift() ?? '',
    text = String(path),
    last = parts.pop();
  if (last === undefined) return text === first;
  const end = text.length - last.length;
  let at = first.length;
  if (!text.startsWith(first) || !text.endsWith(last)) return false;
  for (const part of parts) {
    const i = text.indexOf(part, at);
    if (i < 0) return false;
    at = i + part.length;
  }
  return at <= end;
};
export const flag = (rules: readonly PageRule[] | undefined, path: unknown, f: RuleFlag): boolean =>
  (rules || []).some(r => r[f] && match(r.pattern, path));
export const anyPath = (rules: readonly PageRule[] | undefined, paths: readonly unknown[] | undefined, f: RuleFlag): boolean =>
  (paths || []).some(p => flag(rules, p, f));
