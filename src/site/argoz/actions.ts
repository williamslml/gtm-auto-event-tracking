// Clics y envíos de formulario.
import { seenKeys } from './batch.ts';
import { active } from './consent.ts';
import { addPageDetails, describe } from './context.ts';
import { scanDataLayer } from './datalayer.ts';
import { CAPTURE, type El, clickable, isEl, isShadow, queryAll } from './dom.ts';
import { fingerprintFor } from './fingerprint.ts';
import { fire } from './fire.ts';
import { inPanel, panelNode, safe } from './install.ts';
import { actionTimes, externalSignals, watchOutcome } from './outcome.ts';
import { scrub } from './privacy.ts';
import { SATURATED, recipeSet } from './recipes.ts';
import { isIgnoredPath } from './routes.ts';
import { track } from './send.ts';
import { itemOf, visibleTexts } from './structure.ts';
import { visit } from './visit.ts';

declare global {
  interface ShadowRoot {
    __az?: number; // ya se escucha dentro
  }
}
// Números visibles de una fila (cantidades, precios) y valores de sus campos numéricos: para ver si la acción cambió la fila.
function rowNumbers(el: El): string[] {
  const out = visibleTexts(el, null, 20)
    .filter(text => /\d/.test(text.t))
    .map(text => scrub(text.t).slice(0, 20));
  queryAll('input[type=number],select', el).forEach((input: El) => {
    if (/^\d+$/.test(input.value || '')) {
      out.push('campo:' + String(input.value));
    }
  });
  return out.slice(0, 8);
}
function handleAction(el: El): void {
  if (!active || isIgnoredPath()) {
    return;
  }
  const ctx = describe(el),
    fpInfo = fingerprintFor(el, ctx),
    grp = fpInfo.g,
    fp = fpInfo.fp;
  if (grp) {
    ctx.group = { count: grp.count, options: grp.options };
  }
  if (fpInfo.cmp) {
    ctx.cmp = { count: fpInfo.cmp.count };
  }
  actionTimes.push(Date.now());
  if (actionTimes.length > 50) {
    actionTimes.shift();
  }
  if (!SATURATED[fp] && !seenKeys[fp]) {
    addPageDetails(ctx);
  } // contexto caro solo la primera vez en la sesión
  const RW = itemOf(el),
    numbersBefore = RW && RW.twins ? rowNumbers(RW.el) : null,
    total = RW && RW.twins ? RW.twins + 1 : 0;
  visit.fp = fp;
  const recipe = recipeSet.recipes[fp];
  if (recipe) {
    fire(fp, recipe, el, false, null, ctx);
  }
  visit.action = { x: ctx.text || ctx.href || ctx.formId || ctx.fields || ctx.tag, t: Date.now() };
  try {
    sessionStorage.setItem('az_prev', JSON.stringify({ fp, t: visit.action.t, x: visit.action.x }));
  } catch (e) {}
  track(fp, ctx, null); // se registra ya: si la acción navega, la página se descarga antes de ver el resultado
  watchOutcome(result => {
    try {
      sessionStorage.removeItem('az_prev');
    } catch (e) {}
    if (RW && numbersBefore) {
      const removed = !RW.el.isConnected,
        numbersAfter = removed ? null : rowNumbers(RW.el),
        rowsAfter = removed || !RW.el.parentElement ? total - 1 : RW.el.parentElement.children.length;
      if (removed || String(numbersAfter) !== String(numbersBefore)) {
        result.row = {
          removed,
          before: numbersBefore,
          after: numbersAfter,
          rows_before: total,
          rows_after: rowsAfter
        };
      }
    }
    track(fp, null, result, true);
  });
}
const onSubmit = safe((event: Event) => {
  if (isEl(event.target)) {
    handleAction(event.target);
  }
});
export function installWindows(): void {
  const open = window.open;
  if (open) {
    window.open = function (this: unknown, ...args: Parameters<typeof open>) {
      try {
        const host = new URL(String(args[0]), location.href).host;
        if (host && host !== location.host) {
          externalSignals.push({ k: 'ventana', h: host, t: Date.now(), fp: visit.fp });
        }
      } catch (e) {}
      return open.apply(this, args);
    };
  }
  window.addEventListener('focus', () => {
    const popup = externalSignals.filter(ext => ext.k === 'ventana' && !ext.back && Date.now() - ext.t < 600000).pop();
    if (!popup) {
      return;
    }
    popup.back = 1;
    externalSignals.push({ k: 'vuelve de ventana', h: popup.h, t: Date.now() });
    const { fp } = popup;
    if (fp) {
      watchOutcome(result => {
        result.ext = (result.ext || []).concat([{ k: 'vuelve de ventana', h: popup.h }]);
        track(fp, null, result, true);
      });
    }
  });
}
export function installActions(): void {
  document.addEventListener(
    'click',
    safe((event: MouseEvent) => {
      scanDataLayer();
      setTimeout(scanDataLayer, 0);
      const target = (event.composedPath && event.composedPath()[0]) || event.target;
      if (!isEl(target) || inPanel(target) || (panelNode && event.composedPath && event.composedPath().indexOf(panelNode) >= 0)) {
        return;
      }
      const root = target.getRootNode && target.getRootNode();
      if (isShadow(root) && !root.__az) {
        root.__az = 1;
        root.addEventListener('submit', onSubmit, CAPTURE);
      } // "submit" no sale de un Shadow DOM: se escucha dentro
      const el = clickable(target);
      if (el && !(el.type === 'submit' && el.form)) {
        handleAction(el);
      }
    }),
    CAPTURE
  );
  document.addEventListener('submit', onSubmit, CAPTURE);
}
