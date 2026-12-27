// Presencia de los elementos con evento.
import { batch } from './batch.ts';
import { queryOne } from './dom.ts';
import { eachFingerprint } from './fingerprint.ts';
import { mask } from './privacy.ts';
import { recipeSet } from './recipes.ts';
import { routeOf } from './routes.ts';

// Presencia: para la salud de los eventos (punto 3). Busca en la página los elementos de los eventos activos que se esperan en esta
// ruta y avisa cuáles están y cuáles no. Los que aparecen solo tras una acción (menús, modales) se tratan en el servidor.
function isErrorPage(): boolean {
  const heading = queryOne('h1');
  return /\b404\b|error\s*50\d|\b50\d\s*(error|internal|server)|no encontrad|not found|p[aá]gina de error|en mantenimiento|maintenance|service unavailable/i.test(
    document.title + ' ' + (heading ? heading.textContent : '')
  );
}
export function checkPresence(): void {
  try {
    const path = mask(routeOf(location.pathname)),
      key = 'az_pres_' + path;
    if (isErrorPage() || sessionStorage.getItem(key)) {
      return;
    }
    const want: Record<string, number> = {};
    let wantedCount = 0;
    Object.keys(recipeSet.recipes).forEach(fp => {
      const recipe = recipeSet.recipes[fp];
      if (recipe && recipe.path === path && recipe.act && !recipe.preview) {
        want[fp] = 1;
        wantedCount++;
      }
    });
    if (!wantedCount) {
      return;
    }
    sessionStorage.setItem(key, '1');
    const run = (): void => {
      const seen: Record<string, number> = {};
      eachFingerprint(5000, fp => {
        if (want[fp]) {
          seen[fp] = 1;
        }
      });
      batch.pres.push({
        path,
        seen: Object.keys(seen),
        miss: Object.keys(want).filter(fp => !seen[fp])
      });
      batch.changed = 1;
    };
    const later = (): void => {
      setTimeout(run, 1200);
    };
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(later);
    } else {
      setTimeout(later, 1500);
    }
  } catch (e) {}
}
