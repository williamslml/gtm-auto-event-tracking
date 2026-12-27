import { useEffect, type RefObject } from 'react';

// Si desaparece el control que tenía el foco (por ejemplo, al aprobar un evento), pasa al evento elegido o al contenido.
// Sin esto, quien usa el teclado volvería al principio de la página.
export function useKeepFocus(area: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const box = area.current;
    if (!box) return;
    let last: EventTarget | null = null;
    const remember = (e: FocusEvent): void => {
      last = e.target;
    };
    box.addEventListener('focusin', remember);
    const watcher = new MutationObserver(() => {
      if (!(last instanceof Element) || last.isConnected || document.activeElement !== document.body) return;
      last = null;
      // En el móvil la lista y el detalle se turnan: el que no se ve no puede recibirlo.
      const seen = [...box.querySelectorAll<HTMLElement>('.it.on,.back')].find(el => el.getClientRects().length);
      (seen || content.current)?.focus({ preventScroll: true });
    });
    watcher.observe(box, { childList: true, subtree: true });
    return () => {
      box.removeEventListener('focusin', remember);
      watcher.disconnect();
    };
  }, [area, content]);
}
