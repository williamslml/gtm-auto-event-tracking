// Cómo se comporta Argoz en el sitio: eventos duplicados, iframes, consentimiento y autoaprobación.
import { useState } from 'react';
import { ORIGIN, parseUrl } from '../../../../shared/formats.ts';
import type { Duplicates } from '../../api/site.ts';
import { toast } from '../../components/toast.ts';
import { Card, Switch, Tip } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import type { ConfigState } from './useConfig.ts';

const DUPLICATES: { id: Duplicates; label: string; what: string }[] = [
  {
    id: 'skip',
    label: 'No repetirlo',
    what: 'Argoz no envía el suyo si el del sitio acaba de salir con los mismos parámetros.'
  },
  {
    id: 'adopt',
    label: 'Usar el del sitio',
    what: 'Argoz no envía el suyo aunque cambien los parámetros, y usa los datos del sitio para completar los pasos siguientes.'
  },
  {
    id: 'replace',
    label: 'Enviar el de Argoz',
    what: 'Argoz siempre envía el suyo. Desactiva el del sitio para no contarlo dos veces.'
  }
];
export function DuplicatesCard({ config, save }: ConfigState) {
  const { canEdit } = usePanel();
  return (
    <Card title="Duplicados" tip="Qué hace Argoz cuando el sitio ya envía el mismo evento por su cuenta.">
      <div className="set-row">
        <label htmlFor="dup" className="grow">
          Si el sitio ya envía el evento
        </label>
        <select
          id="dup"
          className="input"
          disabled={!canEdit}
          value={config.duplicate_policy}
          onChange={e => {
            const policy = DUPLICATES.find(d => d.id === e.target.value);
            if (policy) save({ duplicate_policy: policy.id });
          }}
        >
          {DUPLICATES.map(d => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
      </div>
      <p className="muted small after">{DUPLICATES.find(d => d.id === config.duplicate_policy)?.what}</p>
    </Card>
  );
}

export function FramesCard({ config, save }: ConfigState) {
  const { canEdit } = usePanel(),
    [typed, setTyped] = useState<string | null>(null),
    text = typed ?? config.allowed_frame_origins.join('\n');
  const submit = (): void => {
    const origins = text
        .split(/\s+/)
        .filter(Boolean)
        .map(x => parseUrl(x)?.origin ?? x),
      wrong = origins.find(o => !ORIGIN.test(o));
    if (wrong) return toast('No es un dominio válido: ' + wrong, true);
    save({ allowed_frame_origins: [...new Set(origins)] }, 'Dominios guardados', () => setTyped(null));
  };
  return (
    <Card
      title="Iframes"
      tip="Dominios de iframes en los que confías. Argoz puede leer datos de sus mensajes (siempre con aprobación manual) y, si el iframe también tiene el script, recibir sus eventos. En ese caso añade además el dominio de la página principal."
    >
      <label htmlFor="frames" className="lbl">
        Dominios permitidos, uno por línea
      </label>
      <textarea
        id="frames"
        className="input"
        rows={3}
        placeholder="https://pagos.ejemplo.com"
        readOnly={!canEdit}
        value={text}
        onChange={e => setTyped(e.target.value)}
      />
      {canEdit && (
        <div className="set-row after">
          <button className="btn" onClick={submit}>
            Guardar
          </button>
        </div>
      )}
    </Card>
  );
}

export function ConsentCard({ config, save }: ConfigState) {
  const { canEdit } = usePanel();
  return (
    <Card
      title="Consentimiento"
      tip="Argoz respeta el consentimiento de cookies del sitio (Consent Mode de Google, OneTrust, Cookiebot). Sin consentimiento de analítica no guarda la memoria del embudo ni envía ejemplos de valores; los eventos al dataLayer siguen, y GTM aplica el consentimiento a sus etiquetas."
    >
      <div className="set-row">
        <Switch
          id="cstrict"
          label="Exigir consentimiento explícito"
          checked={config.consent_strict}
          disabled={!canEdit}
          onChange={on => save({ consent_strict: on }, on ? 'Consentimiento estricto activado' : 'Consentimiento estricto desactivado')}
        />
        <span className="grow">
          Exigir consentimiento explícito
          <Tip text="Si el sitio no usa un gestor de consentimiento reconocible, se asume que no hay consentimiento." />
        </span>
      </div>
    </Card>
  );
}

export function ApprovalCard({ config, save }: ConfigState) {
  const { canEdit } = usePanel(),
    { auto_approve: on, auto_threshold } = config;
  const store = (approve: boolean, threshold: number): void =>
    save(
      { auto_approve: approve, auto_threshold: threshold },
      approve ? 'Aprobación automática activada' : 'Aprobación automática desactivada'
    );
  return (
    <Card
      title="Autoaprobación"
      tip="Aprueba sola los eventos en los que la IA está muy segura. Nunca se aprueban solos: conversiones, datos sensibles, eventos con duda o incompletos."
    >
      <div className="set-row">
        <Switch
          id="auto"
          label="Activar la autoaprobación"
          checked={on}
          disabled={!canEdit}
          onChange={next => store(next, auto_threshold)}
        />
        <label htmlFor="auto" className="grow">
          Activar
        </label>
        <span>
          <label htmlFor="thr" className="muted">
            Seguridad mínima
          </label>
          <Tip text="Confianza de la IA en su propuesta. A mayor valor, menos eventos se aprueban solos." />
        </span>
        <select
          id="thr"
          className="input"
          disabled={!canEdit || !on}
          value={Math.round(auto_threshold * 100)}
          onChange={e => store(on, Number(e.target.value) / 100)}
        >
          {[80, 85, 90, 95].map(v => (
            <option key={v} value={v}>{`${v}%`}</option>
          ))}
        </select>
      </div>
    </Card>
  );
}
