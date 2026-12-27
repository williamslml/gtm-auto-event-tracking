// Las ayudas de todo lo que lleve data-tip. El tooltip del navegador tarda y no se puede ver con el teclado.
import { useEffect, useRef } from 'react';

export function TipLayer() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    // Lo que tiene el foco se describe con la ayuda: así también la lee un lector de pantalla.
    let described: Element | null = null;
    const hide = (): void => {
      box.classList.remove('on');
      described?.removeAttribute('aria-describedby');
      described = null;
    };
    const show = (e: Event): void => {
      const at = e.target instanceof Element ? e.target : null,
        focused = e.type === 'focusin';
      if (at === box) return; // se puede llevar el puntero a la ayuda para leerla con calma
      const el = at?.closest('[data-tip]') || (focused && at?.matches('button') && at.querySelector('[data-tip]'));
      hide();
      if (!at || !el) return;
      if (focused && !el.matches('.tip')) {
        described = at;
        at.setAttribute('aria-describedby', box.id);
      }
      box.textContent = el.getAttribute('data-tip');
      box.classList.add('on');
      box.classList.toggle('stay', !el.closest('button')); // la de un botón no se interpone: taparía el de al lado
      const r = el.getBoundingClientRect(),
        b = box.getBoundingClientRect(),
        above = r.top - b.height - 8;
      box.style.left = Math.max(8, Math.min(r.left + r.width / 2 - b.width / 2, innerWidth - b.width - 8)) + 'px';
      box.style.top = (above < 8 ? r.bottom + 8 : above) + 'px';
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') hide();
    };
    const stop = new AbortController(),
      { signal } = stop;
    document.addEventListener('mouseover', show, { signal });
    document.addEventListener('focusin', show, { signal });
    document.addEventListener('scroll', hide, { signal, capture: true });
    document.addEventListener('mousedown', hide, { signal });
    document.addEventListener('keydown', onKey, { signal });
    return () => stop.abort();
  }, []);
  return <div id="tipbox" role="tooltip" ref={ref} />;
}
