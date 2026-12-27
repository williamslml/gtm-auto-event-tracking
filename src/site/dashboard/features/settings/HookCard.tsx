// Avisos en Slack, Discord u otro servicio. La dirección no vuelve al navegador: solo se ve a dónde avisa.
import { useState } from 'react';
import type { Hook } from '../../api/site.ts';
import { toast } from '../../components/toast.ts';
import { Callout, Card, Dot } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';

export function HookCard() {
  const { run, canEdit } = usePanel(),
    { api, hook, update } = useSite(),
    [url, setUrl] = useState('');
  const change = (work: () => Promise<Hook>, message: string): void =>
    void run(async () => {
      const next = await work();
      toast(message);
      update(() => ({ hook: next }));
      setUrl('');
    });
  const save = (): void => {
    if (!url.trim()) return toast('Pegue la dirección del webhook', true);
    change(() => api.saveHook(url.trim()), 'Avisos activados. Envíe una prueba.');
  };
  return (
    <Card
      id="hookCard"
      title="Avisos"
      tip="Un mensaje en Slack, Discord u otro servicio cuando un evento activo deja de aparecer en su sitio. Se revisa cada 10 minutos y avisa una vez por caída."
    >
      {hook.error && <Callout kind="problem" title="No se pudo avisar" text={hook.error} />}
      {hook.host ? (
        <div className="set-row">
          <Dot tone={hook.error ? 'red' : 'green'} />
          <span className="grow">
            Avisa en <b>{hook.host}</b>
          </span>
          {canEdit && (
            <>
              <button className="btn ghost danger" onClick={() => change(() => api.saveHook(''), 'Avisos desactivados')}>
                Quitar
              </button>
              <button className="btn" onClick={() => change(api.testHook, 'Mensaje enviado: revise el canal')}>
                Enviar prueba
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <label htmlFor="hook" className="lbl">
            Dirección del webhook
          </label>
          <div className="set-row">
            <input
              id="hook"
              className="input grow"
              type="url"
              autoComplete="off"
              placeholder="https://hooks.slack.com/services/…"
              readOnly={!canEdit}
              value={url}
              onChange={e => setUrl(e.target.value)}
            />
            {canEdit && (
              <button className="btn primary" onClick={save}>
                Guardar
              </button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
