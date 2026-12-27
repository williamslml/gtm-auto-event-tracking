// Instalar el dashboard como app. Cada navegador lo hace a su manera.
import type { ReactNode } from 'react';
import { Card } from '../../components/ui.tsx';
import { useInstaller, type InstallerState } from '../../hooks/useInstaller.ts';

export function AppCard() {
  const installer = useInstaller();
  if (matchMedia('(display-mode: standalone)').matches) return null; // ya se está usando como app
  return (
    <Card
      title="Argoz como app"
      tip="Su propio icono y su ventana, sin escribir la dirección. Se actualiza sola y puede quitarla cuando quiera."
    >
      <div id="installCard">{howTo(installer)}</div>
    </Card>
  );
}
function howTo({ state, install }: InstallerState): ReactNode {
  const { userAgent, maxTouchPoints } = navigator,
    mac = /Macintosh/.test(userAgent);
  if (state === 'done') return 'Listo: ábrala desde su icono.';
  if (state === 'ready')
    return (
      <div className="set-row">
        <span>Ábrala con un clic, sin escribir la dirección.</span>
        <span className="grow" />
        <button className="btn primary" onClick={install}>
          Instalar
        </button>
      </div>
    );
  if (/iPhone|iPad/.test(userAgent) || (mac && maxTouchPoints > 1))
    return (
      <>
        Pulse <b>Compartir</b> y después <b>Añadir a pantalla de inicio</b>.
      </>
    );
  if (/Firefox/.test(userAgent)) return 'Abra esta página en Chrome o Edge para poder instalarla.';
  if (mac && !/Chrome/.test(userAgent))
    return (
      <>
        En el menú de Safari, elija <b>Archivo</b> y después <b>Añadir al Dock</b>.
      </>
    );
  return (
    <>
      Si ya la instaló, ábrala desde su icono. Si no, busque <b>Instalar</b> en la barra de direcciones o en el menú del navegador.
    </>
  );
}
