// Argoz: script genérico. Percibe y envía en bruto; la IA (backend) interpreta. Aplica recetas aprobadas.
import { isObj, isText, readJson } from '../../shared/guards.ts';
import { installActions, installWindows } from './actions.ts';
import { installConfirm } from './confirm.ts';
import { activate } from './consent.ts';
import { describe, inventory, pageTitle, queryNames } from './context.ts';
import { type El, queryOne } from './dom.ts';
import { installFind } from './find.ts';
import { fingerprintFor } from './fingerprint.ts';
import { hello, installFrames } from './frames.ts';
import { apiOrigin, consentMode, debugOn, install, siteId } from './install.ts';
import { installNetwork, installNetworkObserver } from './network.ts';
import { installConsent, installPages, onRoute, readNavigation } from './pages.ts';
import { installPush } from './push.ts';
import { applyRecipes, setReady } from './recipes.ts';
import { routeOf } from './routes.ts';
import { installSend, setInventory, track } from './send.ts';
import { startSession } from './session.ts';
import { installSignals } from './signals.ts';
import { reading, resolve } from './sources.ts';
import { headingText } from './structure.ts';
import { visit } from './visit.ts';

// Este es el fuente. Lo que se sirve, public/argoz.js, se genera minificado con `npm run build`: no se edita a mano.
// Aquí se decide el orden: nada toca la página antes de install().
declare global {
  interface Window {
    argozFp?: (el: El) => ReturnType<typeof fingerprintFor>;
    argozResolve?: (spec: unknown, el?: El | null) => unknown;
  }
}
// Depuración: ver la huella de un elemento y probar una receta.
function installDebug(): void {
  window.argozFp = el => fingerprintFor(el, describe(el));
  window.argozResolve = (spec, el) => {
    reading.el = el || null;
    try {
      return resolve(spec, '');
    } finally {
      reading.el = null;
    }
  };
}
// Continuación entre páginas: qué dejó a medias la anterior.
function resumeAction(): void {
  try {
    const previous = readJson(sessionStorage.getItem('az_prev'));
    sessionStorage.removeItem('az_prev');
    if (isObj(previous) && isText(previous.fp) && Date.now() - Number(previous.t) < 1800000) {
      visit.action = { x: previous.x || '', t: Number(previous.t) };
      const landedHeading = queryOne('h1,h2');
      track(
        previous.fp,
        null,
        {
          landed: {
            path: routeOf(location.pathname),
            title: pageTitle(),
            h: headingText(landedHeading),
            query: queryNames()
          }
        },
        true
      );
    }
  } catch (e) {}
}
// Primero las recetas guardadas de la visita anterior; después, las del servidor.
function loadRecipes(): void {
  const recipesKey = 'argoz_r_' + siteId;
  try {
    if (applyRecipes(readJson(localStorage.getItem(recipesKey)))) {
      setReady();
      hello();
    }
  } catch (e) {}
  setInventory(inventory());
  void fetch(apiOrigin + '/recipes?site=' + encodeURIComponent(siteId) + (debugOn ? '&preview=1' : ''))
    .then((response): Promise<unknown> => {
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      return response.json();
    })
    .then(response => {
      if (applyRecipes(response) && !debugOn) {
        try {
          localStorage.setItem(recipesKey, JSON.stringify(response));
        } catch (e) {}
      }
    })
    .catch(() => {})
    .then(() => {
      setReady();
      hello();
      onRoute();
    });
}
if (install()) {
  if (consentMode !== 'wait') {
    activate();
  }
  installPush();
  installConsent();
  startSession();
  installNetworkObserver();
  installConfirm();
  readNavigation();
  installNetwork();
  installFrames();
  installWindows();
  installSend();
  if (debugOn) {
    installDebug();
  }
  installActions();
  installSignals();
  installPages();
  resumeAction();
  loadRecipes();
  installFind();
}
