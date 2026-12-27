// Vistas de página y pasos dentro de una página.
import { activate, active, cmpState } from './consent.ts';
import { type Context, pageContext } from './context.ts';
import { scanDataLayer } from './datalayer.ts';
import { metaType, queryOne, squash } from './dom.ts';
import { fire } from './fire.ts';
import { hash } from './hash.ts';
import { checkPresence } from './presence.ts';
import { scrub } from './privacy.ts';
import { type Recipe, ready, recipeSet } from './recipes.ts';
import { isIgnoredPath, pageKey } from './routes.ts';
import { track } from './send.ts';
import { listIntersection, listMutation, resetScroll, watchLists } from './signals.ts';
import { headingText } from './structure.ts';
import { giveUp, visit } from './visit.ts';

let navigationType = 'navigate';
// visit.startedAt: cuándo empezó la página actual (0 en la carga inicial). Se anota en cada cambio de ruta, aunque Argoz aún no haya empezado.
let lastPageKey = '';
let firstLoad = 1,
  stepPath: string | null = null,
  stepHeading: string | null = null,
  stepTurns = 0;
function firePage(fp: string, recipe: Recipe, via: boolean, page: string, ctx: Context): void {
  let attempt = 0;
  (function go() {
    visit.open = null;
    fire(
      fp,
      recipe,
      null,
      via,
      attempt < 3
        ? () => {
            if (!recipe.preview) {
              visit.open = fp;
            }
            setTimeout(() => {
              if (page === visit.page) {
                go();
              }
            }, [500, 1500, 3000][attempt++]);
          }
        : null,
      ctx
    );
  })();
}
// La acción que trajo hasta aquí, si es reciente.
const cameFrom = (): unknown => (visit.action && Date.now() - visit.action.t < 1800000 ? visit.action.x : '');
export function onRoute(): void {
  scanDataLayer();
  const key = pageKey();
  if (key !== lastPageKey) {
    lastPageKey = key;
    visit.startedAt = Date.now();
  }
  setTimeout(() => {
    if (!active || !ready || isIgnoredPath()) {
      return;
    }
    const page = pageKey();
    if (page === visit.page) {
      return;
    }
    giveUp();
    visit.page = page;
    if (listIntersection) {
      listIntersection.disconnect();
    }
    if (listMutation) {
      listMutation.disconnect();
    }
    const h1 = queryOne('h1'),
      ctx = pageContext(headingText(h1), metaType(), cameFrom()),
      fp = hash('route|' + ctx.path),
      via = !!ctx.from || (!!firstLoad && navigationType === 'navigate' && !!document.referrer); // carga inicial: vale venir de otro sitio (p. ej. pasarela); recarga/atrás/directa: no
    visit.action = null;
    firstLoad = 0;
    resetScroll();
    const recipe = recipeSet.recipes[fp];
    if (recipe) {
      firePage(fp, recipe, via, page, ctx);
    }
    track(fp, ctx, null);
    setTimeout(() => {
      watchLists(page, 0);
    }, 800);
    checkPresence();
  }, 300);
}
function watchSteps(): void {
  try {
    if (!active || isIgnoredPath()) {
      return;
    }
    const path = location.pathname,
      headingEl = queryOne('h1') || queryOne('main h2'),
      text = headingEl ? scrub(squash(headingEl.textContent).slice(0, 60)) : '';
    if (path !== stepPath || !stepHeading) {
      stepPath = path;
      stepHeading = text;
      stepTurns = 0;
      return;
    }
    if (!text || text === stepHeading || stepTurns >= 20) {
      return;
    }
    stepHeading = text;
    stepTurns++;
    const ctx = pageContext(text, '', cameFrom(), text),
      fp = hash('route|' + ctx.path + '|paso|' + text.replace(/\d+/g, '#'));
    const recipe = recipeSet.recipes[fp];
    if (recipe) {
      fire(fp, recipe, null, true, null);
    }
    track(fp, ctx, null);
  } catch (e) {}
}
function start(): void {
  if (!active) {
    activate();
    onRoute();
  }
}
export function installConsent(): void {
  // la página ya cargada también cuenta
  window.addEventListener('argoz:consent', start);
  // data-consent="wait": empieza cuando el gestor de consentimiento del sitio acepta la analítica, o con argoz:consent.
  if (active) {
    return;
  }
  const consentWait = setInterval(() => {
    try {
      if (!active && cmpState() === true) {
        start();
      }
    } catch (e) {}
    if (active) {
      clearInterval(consentWait);
    }
  }, 300);
}
export function readNavigation(): void {
  try {
    const [entry] = performance.getEntriesByType('navigation');
    navigationType = (entry instanceof PerformanceNavigationTiming && entry.type) || 'navigate'; // navigate | reload | back_forward
  } catch (e) {}
}
export function installPages(): void {
  lastPageKey = pageKey();
  setInterval(watchSteps, 1000);
  (['pushState', 'replaceState'] as const).forEach(method => {
    const native = history[method];
    history[method] = function (this: History, ...args: Parameters<typeof native>): unknown {
      const result: unknown = native.apply(this, args);
      onRoute();
      return result;
    };
  });
  window.addEventListener('popstate', onRoute);
  window.addEventListener('hashchange', onRoute);
}
