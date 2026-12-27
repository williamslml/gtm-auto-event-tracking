// Consentimiento de analítica.
import { isText } from '../../shared/guards.ts';
import { consentState, regionalDefaults, scanDataLayer } from './datalayer.ts';
import { get } from './dom.ts';
import { consentMode } from './install.ts';
import { recipeSet } from './recipes.ts';

declare global {
  interface Window {
    OnetrustActiveGroups?: unknown;
    Cookiebot?: unknown;
    CookieConsent?: unknown;
  }
}
export let active = false;
export const activate = (): void => {
  active = true;
};
// Consentimiento: Consent Mode de Google y CMPs comunes. Sin consentimiento de analítica no se guarda memoria del embudo ni se
// envían muestras de valores (los pushes al dataLayer siguen: GTM aplica el consentimiento a sus etiquetas).
// data-consent="strict" (o la opción del dashboard): si no se reconoce el estado, se asume que NO hay consentimiento.
// cmpState: true/false si el sitio dice su estado; null si no se reconoce ninguno.
export function cmpState(): boolean | null {
  scanDataLayer();
  let state = regionalDefaults ? null : consentState; // con reglas por región no se sabe cuál es la del visitante hasta que responde
  if (state === null && isText(window.OnetrustActiveGroups)) {
    state = /,C0002,/.test(',' + window.OnetrustActiveGroups + ',');
  }
  for (const cmp of [window.Cookiebot, window.CookieConsent]) {
    const consent = get(cmp, 'consent');
    if (state === null && consent) {
      state = !!get(consent, 'statistics');
    }
  }
  return state;
}
export function hasConsent(): boolean {
  try {
    const state = cmpState();
    if (state !== null) {
      return state;
    }
    return !(regionalDefaults || consentMode === 'strict' || recipeSet.config.consent === 'strict');
  } catch (e) {
    return true;
  }
}
