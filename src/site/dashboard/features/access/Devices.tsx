// Ajustes → Acceso: los dispositivos con los que se entra, los códigos de recuperación y salir.
import { useEffect, useMemo, useState } from 'react';
import { authApi, type Devices as Saved } from '../../api/auth.ts';
import { done } from '../../api/client.ts';
import { Confirm } from '../../components/Dialog.tsx';
import { ago } from '../../components/format.ts';
import { toast } from '../../components/toast.ts';
import { Callout, Muted } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { Codes } from './Codes.tsx';
import { confirmed, passkey } from './passkey.ts';

export default function Devices() {
  const { client, run, openDialog } = usePanel(),
    api = useMemo(() => authApi(client), [client]),
    [turn, setTurn] = useState(0),
    [saved, setSaved] = useState<Saved | 'failed' | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    const show = (next: Saved | 'failed'): void => {
      if (!stop.signal.aborted) setSaved(next);
    };
    api.devices(stop.signal).then(show, () => show('failed'));
    return () => stop.abort();
  }, [api, turn]);
  const refresh = (): void => setTurn(t => t + 1);
  if (!saved) return <Muted>Cargando…</Muted>;
  if (saved === 'failed')
    return (
      <div className="set-row" role="alert">
        <Muted>No se pudieron cargar tus dispositivos.</Muted>
        <button
          className="btn sm"
          onClick={() => {
            setSaved(null);
            refresh();
          }}
        >
          Reintentar
        </button>
      </div>
    );

  const change = (work: () => Promise<void>): void => void run(() => confirmed(client, work));
  const leave = (all: boolean): void =>
    void run(async () => {
      await api.leave(all);
      location.reload();
    });
  const add = (): void =>
    change(async () => {
      await passkey(client, 'device', done);
      toast('Dispositivo añadido');
      refresh();
    });
  const remove = (id: string): void =>
    openDialog(close => (
      <Confirm
        title="Quitar dispositivo"
        ok="Quitar"
        onClose={close}
        onOk={() =>
          change(async () => {
            await api.remove(id);
            toast('Dispositivo quitado');
            refresh();
          })
        }
      >
        <p>Dejará de poder entrar y se cerrarán tus otras sesiones.</p>
      </Confirm>
    ));
  const renew = (): void =>
    change(async () => {
      const codes = await api.freshCodes();
      openDialog(close => (
        <Confirm title="Códigos nuevos" ok="Los guardé" once onClose={close} onOk={refresh}>
          <p>Los anteriores ya no sirven. Estos no se volverán a mostrar.</p>
          <Codes codes={codes} />
        </Confirm>
      ));
    });
  const { devices, codes } = saved;
  return (
    <>
      {devices.length < 2 && (
        <Callout
          kind="info"
          title="Añade otro dispositivo"
          text="Si pierdes el único que tienes, solo podrás entrar con un código de recuperación."
        />
      )}
      <div className="locs">
        {devices.map(d => (
          <div key={d.id} className="loc">
            <div className="loc-m">
              <div className="loc-t">{d.name}</div>
              <div className="loc-s">{`Usado ${ago(d.used)}`}</div>
            </div>
            {devices.length > 1 && (
              <button className="btn sm ghost danger" aria-label={`Quitar ${d.name}`} onClick={() => remove(d.id)}>
                Quitar
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="muted">{`Te quedan ${codes} códigos de recuperación.`}</p>
      <div className="set-row">
        <button className="btn" onClick={add}>
          Añadir dispositivo
        </button>
        <button className="btn" onClick={renew}>
          Crear códigos nuevos
        </button>
        <span className="grow" />
        <button className="btn ghost danger" onClick={() => leave(true)}>
          Cerrar todas las sesiones
        </button>
        <button className="btn" onClick={() => leave(false)}>
          Salir
        </button>
      </div>
    </>
  );
}
