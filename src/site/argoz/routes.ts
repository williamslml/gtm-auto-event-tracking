// Rutas y direcciones, sin lo que cambia de una página a otra del mismo tipo.
import { texts } from '../../shared/guards.ts';
import { trackingKeys } from './names.ts';
import { mask } from './privacy.ts';
import { recipeSet } from './recipes.ts';

export function isIgnoredPath(): boolean {
  const patterns = texts(recipeSet.config.ignore),
    path = routeOf(location.pathname);
  return patterns.some(pattern =>
    new RegExp(
      '^' +
        pattern
          .split('*')
          .map(part => part.replace(/[^\w\/:-]/g, '\\$&'))
          .join('.*') +
        '$'
    ).test(path)
  );
}
export function routeOf(path: string): string {
  path = path
    .replace(/\/(\d[\w-]*|[0-9a-f]{8}-[0-9a-f-]{27})/gi, '/:id')
    .replace(/^\/(es|en|pt|fr|de|it|nl|ca|eu|gl)(-[a-z]{2})?(?=\/|$)/i, '/:lang');
  const templates = texts(recipeSet.config.templates);
  for (const template of templates) {
    const rest = path.slice(template.length);
    if (path.indexOf(template) === 0 && rest && rest.indexOf('/') < 0 && rest !== ':item') {
      return template + ':item';
    }
  }
  return path;
}
// Ruta de una petición sin sus identificadores (/api/orders/123 → /api/orders/:id): así se reconoce la próxima vez y el id no se envía.
export function normalizePath(path: string): string {
  return path.charAt(0) !== '/'
    ? mask(path)
    : mask(
        path
          .split('/')
          .map(segment =>
            /^\d/.test(segment) ||
            /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(segment) ||
            (segment.length >= 8 && (segment.match(/\d/g) || []).length >= 3)
              ? ':id'
              : segment
          )
          .join('/')
      );
}
export function pageKey(): string {
  const params: string[] = [];
  new URLSearchParams(location.search).forEach((value, name) => {
    if (!trackingKeys.test(name)) {
      params.push(name + '=' + value);
    }
  });
  return location.pathname + '?' + params.join('&') + (/^#(\/|!)/.test(location.hash) ? location.hash : '');
}
