// Abrir el sitio con el panel de depuración, con el elemento marcado y permiso para guardar una captura.
import { parseUrl } from '../../../../shared/formats.ts';
import type { Item } from '../../api/site.ts';
import { Choice } from '../../components/Dialog.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { useSite, type Site } from '../../hooks/site.ts';
import { isPage, pathOf } from './labels.ts';
import { sectionOf } from './simulate.ts';

const NEEDS: Record<string, string> = {
  confirmacion: 'Solo existe tras completar la acción (por ejemplo, un pago): puede que no se vea.',
  carrito: 'Necesita productos en el carrito.',
  checkout: 'Necesita productos en el carrito o pasos previos.',
  cuenta: 'Necesita iniciar sesión en el sitio.'
};
const pageType = (i: Item, items: readonly Item[]): string => (isPage(i) ? i.section : sectionOf(items, i.ctx.path));
export function visitNote(i: Item, items: readonly Item[]): string {
  const note = NEEDS[pageType(i, items)];
  return (
    (isPage(i)
      ? 'Abre esta página con el panel de depuración.'
      : 'Abre la página con el elemento marcado y el panel de depuración. Desde ahí puedes probar el evento y capturarla.') +
    (note ? ' ' + note : '')
  );
}

async function openAt(i: Item, origin: string, { api, items }: Site): Promise<void> {
  const path = i.ctx.example || pathOf(i),
    url = parseUrl(origin + path),
    section = pageType(i, items);
  if (url?.origin !== origin) return; // la ruta llega de fuera: «@otro.com» llevaría a otro sitio
  const tab = window.open('about:blank', '_blank'); // se abre ya, sin bloqueo de ventanas emergentes, y luego se dirige
  url.searchParams.set('argoz_debug', '1'); // el panel muestra si el evento se dispara y con qué datos; dura lo que esa pestaña
  if (!isPage(i)) {
    url.searchParams.set('argoz_find', i.fp);
    url.searchParams.set('argoz_path', path);
    if (section) url.searchParams.set('argoz_sec', section);
    const permit = await api.permit(i.fp).catch(() => ''); // sin permiso de captura, la página se abre igual
    if (permit) url.searchParams.set('argoz_cap', permit);
  }
  if (tab) {
    tab.opener = null;
    tab.location.href = url.toString();
  } else window.open(url, '_blank', 'noopener');
}

// La dirección del sitio sale de sus señales, y cualquiera puede enviarlas con otro dominio. Si hay más de uno y no está fijado cuáles son
// los del sitio, decide la persona (se recuerda): la página que se abre recibe permiso para guardar una captura.
export function useVisit(): (i: Item) => void {
  const { openDialog } = usePanel(),
    site = useSite();
  return i => {
    const { health, config } = site,
      main = health.origin,
      key = 'argoz_origin_' + site.id,
      seen = health.origins.map(o => o.origin).filter(o => !config.test_origins.includes(o)),
      chosen = localStorage.getItem(key);
    if (!main) return;
    if (seen.length < 2 || config.origins.includes(main)) return void openAt(i, main, site);
    if (chosen && seen.includes(chosen)) return void openAt(i, chosen, site);
    openDialog(close => (
      <Choice
        title="¿Cuál es la dirección de tu sitio?"
        text="Llegan señales de varias. Elige la tuya: si no reconoces alguna, no la abras."
        options={seen}
        onClose={close}
        onPick={origin => {
          localStorage.setItem(key, origin);
          void openAt(i, origin, site);
        }}
      />
    ));
  };
}
