// Señales sin clic: scroll, video, iframes, filtros y vistas de listas.
import { type Json, messageOf } from '../../shared/guards.ts';
import { seenKeys } from './batch.ts';
import { active } from './consent.ts';
import { type Context, declaredCurrency, jsonLdTypes, pageTitle } from './context.ts';
import { CAPTURE, type El, dataNames, fieldLabel, isEl, metaType, selectedText } from './dom.ts';
import { fire } from './fire.ts';
import { hash } from './hash.ts';
import { log, safe } from './install.ts';
import { scrub } from './privacy.ts';
import { SATURATED, recipeSet } from './recipes.ts';
import { isIgnoredPath, routeOf } from './routes.ts';
import { track } from './send.ts';
import { reading } from './sources.ts';
import { findRows, headingOf, itemContext, pageView, rowsContext } from './structure.ts';
import { visit } from './visit.ts';

declare global {
  interface HTMLMediaElement {
    __az?: Record<number, number>; // qué avances ya se contaron
  }
  interface HTMLIFrameElement {
    __az?: number; // ya se contó
  }
}
let scrollSeen: Record<number, number> = {},
  scrollTimer = 0;
export let listIntersection: IntersectionObserver | null = null,
  listMutation: MutationObserver | null = null; // observadores del listado de la página actual
export const resetScroll = (): void => {
  scrollSeen = {};
};
// ---- señales sin clic (scroll, video, iframes, filtros, vistas de listas) ----
// Cada una es una "huella" más: la IA decide si vale algo y cómo llamarla. text distingue la variante (75%, complete, host…).
function pageKind(): string {
  const type = jsonLdTypes().filter(
      type =>
        !/^(WebSite|WebPage|Organization|Corporation|LocalBusiness|BreadcrumbList|SiteNavigationElement|SearchAction|ImageObject|Person)$/.test(
          type
        )
    )[0],
    ogType = metaType();
  return type || (ogType !== 'website' && ogType) || 'page';
}
function signal(tag: string, el: El | null, text: string, key: string, extra: Json): void {
  if (!active || isIgnoredPath()) {
    return;
  }
  try {
    const fp = hash(tag + '|' + key);
    const recipe = recipeSet.recipes[fp];
    if (recipe) {
      reading.text = String(text || '');
      try {
        fire(fp, recipe, el, true, null);
      } finally {
        reading.text = null;
      }
    }
    if (SATURATED[fp] || seenKeys[fp]) {
      return track(fp, null, null);
    }
    const ctx: Context = {
      tag,
      role: '',
      type: '',
      text: scrub(String(text || '')).slice(0, 60),
      path: routeOf(location.pathname),
      title: pageTitle(),
      heading: el ? headingOf(el) : '',
      types: jsonLdTypes(),
      view: pageView(),
      currency: declaredCurrency()
    };
    for (const prop in extra) {
      ctx[prop] = extra[prop];
    }
    if (el) {
      ctx.item = itemContext(el);
      ctx.data = dataNames(el);
    }
    track(fp, ctx, null);
  } catch (e) {
    log('error en señal', tag, messageOf(e));
  }
}
function onScrolled(): void {
  const scrollable = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - innerHeight;
  if (scrollable < 200) {
    return;
  }
  const percent = (scrollY / scrollable) * 100;
  log('scroll', Math.round(percent) + '%', active, isIgnoredPath());
  [25, 50, 75, 90].forEach(mark => {
    if (percent >= mark && !scrollSeen[mark]) {
      scrollSeen[mark] = 1;
      signal('scroll', null, mark + '%', mark + '|' + pageKind(), { depth: mark });
    }
  });
}
const isMedia = (x: EventTarget | null): x is HTMLMediaElement => x instanceof HTMLMediaElement;
// Video HTML5 (los eventos de medios no burbujean, pero se capturan en document).
function mediaLabel(player: HTMLMediaElement): string {
  const src = player.currentSrc || player.src || '';
  return (
    player.getAttribute('title') || player.getAttribute('aria-label') || headingOf(player) || src.replace(/.*\//, '').replace(/\?.*/, '')
  );
}
// Vista de listas: cuando un listado repetido (productos, propiedades, artículos) entra en pantalla.
export function watchLists(page: string, attempt: number): void {
  try {
    if (page !== visit.page || !('IntersectionObserver' in window)) {
      return;
    }
    const rows = findRows();
    if (rows.length < 3) {
      if (attempt < 3) {
        setTimeout(() => {
          watchLists(page, attempt + 1);
        }, 1000);
      }
      return;
    }
    const box = rows[0] && rows[0].parentElement;
    if (!box) {
      return;
    }
    const observer = (listIntersection = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            observer.disconnect();
            signal('list', box, rows.length + ' elementos', 'list|' + pageKind(), {
              count: rows.length,
              rows: rowsContext()
            });
            watchListGrowth(box, rows.length);
          }
        });
      },
      { threshold: 0.3 }
    ));
    observer.observe(box);
  } catch (e) {}
}
// Cuando la lista crece (scroll infinito, "cargar más"): se envía solo la tanda nueva.
function watchListGrowth(box: Element, initialCount: number): void {
  try {
    let reportedCount = initialCount;
    const observer = (listMutation = new MutationObserver(() => {
      const rows = findRows(),
        count = rows.length;
      if (count >= reportedCount + 3 && rows[0] && rows[0].parentElement === box) {
        const from = reportedCount;
        reportedCount = count;
        reading.from = from;
        try {
          signal('list', box, count + ' elementos', 'list|' + pageKind(), { count });
        } finally {
          reading.from = 0;
        }
      }
    }));
    observer.observe(box, { childList: true });
  } catch (e) {}
}
export function installSignals(): void {
  document.addEventListener(
    'change',
    safe((event: Event) => {
      const el = event.target;
      if (!isEl(el) || !/^(SELECT|INPUT)$/.test(el.tagName)) {
        return;
      }
      if (el.tagName === 'INPUT' && !/^(radio|checkbox|range)$/.test(el.type || '')) {
        return;
      }
      const select = el.tagName === 'SELECT',
        label = (select && el.getAttribute('aria-label')) || ((select || el.type === 'radio') && el.name) || fieldLabel(el);
      signal('change', el, label, el.tagName + '|' + String(el.type) + '|' + (el.name || label), {
        choice: scrub(select ? selectedText(el) || '' : fieldLabel(el)).slice(0, 60)
      });
    }),
    CAPTURE
  );
  addEventListener(
    'scroll',
    () => {
      if (scrollTimer) {
        return;
      }
      scrollTimer = window.setTimeout(() => {
        scrollTimer = 0;
        onScrolled();
      }, 300);
    },
    { passive: true }
  );
  document.addEventListener(
    'play',
    event => {
      const media = event.target;
      if (!isMedia(media)) {
        return;
      }
      if (!media.__az) {
        media.__az = {};
        signal('video', media, 'start', 'start', {
          media: mediaLabel(media),
          duration: Math.round(media.duration || 0)
        });
      }
    },
    true
  );
  document.addEventListener(
    'timeupdate',
    event => {
      const media = event.target;
      if (!isMedia(media) || !media.duration) {
        return;
      }
      const seen = media.__az;
      if (!seen) {
        return;
      }
      const percent = (media.currentTime / media.duration) * 100;
      [25, 50, 75].forEach(step => {
        if (percent >= step && !seen[step]) {
          seen[step] = 1;
          signal('video', media, 'progress ' + step + '%', 'progress|' + step, {
            media: mediaLabel(media),
            percent: step
          });
        }
      });
    },
    true
  );
  document.addEventListener(
    'ended',
    event => {
      const media = event.target;
      if (!isMedia(media) || !media.__az) {
        return;
      }
      signal('video', media, 'complete', 'complete', { media: mediaLabel(media) });
    },
    true
  );
  // Iframes (YouTube, Vimeo, mapas, pasarelas): su interior es invisible, pero se nota cuando el usuario entra a interactuar.
  addEventListener('blur', () => {
    setTimeout(() => {
      const frame = document.activeElement;
      if (!(frame instanceof HTMLIFrameElement)) {
        return;
      }
      let host = '';
      try {
        host = new URL(frame.src, location.href).host;
      } catch (e) {}
      if (frame.__az) {
        return;
      }
      frame.__az = 1;
      signal('frame', frame, frame.title || host, host === location.host ? 'own|' + frame.title : host, {
        host: host === location.host ? '(mismo dominio)' : host
      });
    }, 0);
  });
}
