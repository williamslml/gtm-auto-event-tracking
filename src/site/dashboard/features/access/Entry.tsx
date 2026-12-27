// Las pantallas de acceso: activar la instalación, entrar, aceptar una invitación o recuperar la cuenta.
import { useState, type ReactNode } from 'react';
import { messageOf } from '../../../../shared/guards.ts';
import { readCodes } from '../../api/auth.ts';
import { done, type Client } from '../../api/client.ts';
import type { Access } from '../../api/install.ts';
import type { Links } from '../../links.ts';
import { Codes } from './Codes.tsx';
import { passkey } from './passkey.ts';

const reload = (): void => location.reload();
const focus = (el: HTMLElement | null): void => el?.focus();
interface Props {
  client: Client;
  access: Access;
  links: Links | null; // null: la sesión terminó con el dashboard abierto
}
export default function Entry({ client, access, links }: Props) {
  const [codes, setCodes] = useState<string[]>(),
    [recovering, setRecovering] = useState(false);
  if (!('PublicKeyCredential' in window))
    return <Screen title="Este navegador no permite entrar" text="Usa una versión actual de Chrome, Edge, Safari o Firefox, con https." />;
  if (codes) return <SavedCodes codes={codes} />;
  // Registra el primer dispositivo y da los códigos de recuperación.
  const claim = async (kind: 'claim' | 'invite', key: string, name = ''): Promise<void> =>
    setCodes(await passkey(client, kind, readCodes, { key, name }));
  if (links?.invite)
    return (
      <Screen title="Te invitaron a Argoz" text="Entrarás con tu huella, tu rostro o el PIN de este equipo, sin contraseñas.">
        <Step ok="Crear mi acceso" run={() => claim('invite', links.invite)} />
      </Screen>
    );
  if (!access.owner) return <Activate link={links?.setup || ''} onClaim={(key, name) => claim('claim', key, name)} />;
  if (links?.setup)
    return (
      <Screen
        title="Recupera tu acceso"
        text="Registra este dispositivo como propietario. Los dispositivos anteriores dejarán de servir y se cerrarán todas tus sesiones."
      >
        <Step ok="Registrar este dispositivo" run={() => claim('claim', links.setup)} />
      </Screen>
    );
  return recovering ? (
    <Recover client={client} onBack={() => setRecovering(false)} />
  ) : (
    <Screen
      title="Entra en Argoz"
      text={(links ? '' : 'Tu sesión terminó. ') + 'Usa la huella, el rostro o el PIN del dispositivo que registraste.'}
      announce={!links}
    >
      <Step ok="Entrar" run={() => passkey(client, 'login', done).then(reload)}>
        <button type="button" className="btn ghost" onClick={() => setRecovering(true)}>
          Usar un código de recuperación
        </button>
      </Step>
    </Screen>
  );
}

interface ScreenProps {
  title: string;
  text: string;
  announce?: boolean; // aparece sin que nadie la pida: recibe el foco para que se lea
  children?: ReactNode;
}
const Screen = ({ title, text, announce, children }: ScreenProps) => (
  <div className="empty" id="access" tabIndex={-1} ref={announce ? focus : undefined}>
    <b role="heading" aria-level={1}>
      {title}
    </b>
    <p>{text}</p>
    {children}
  </div>
);
// Un paso: sus casillas, el botón que lo hace, lo que va debajo y, si falla, el motivo. Lo escrito no se pierde.
interface StepProps {
  ok: string;
  run: () => Promise<unknown>;
  fields?: ReactNode;
  children?: ReactNode;
}
function Step({ ok, run, fields, children }: StepProps) {
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const submit = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      await run();
    } catch (e) {
      setProblem(messageOf(e));
    }
    setBusy(false);
  };
  return (
    <>
      <form
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        {fields}
        <button className="btn primary" aria-disabled={busy}>
          {ok}
        </button>
      </form>
      {children}
      <p id="accessMsg" role="alert">
        {problem}
      </p>
    </>
  );
}

// Con enlace no hace falta la clave de la instalación.
function Activate({ link, onClaim }: { link: string; onClaim: (key: string, name: string) => Promise<void> }) {
  const [name, setName] = useState(''),
    [key, setKey] = useState('');
  return (
    <Screen
      title="Bienvenido a Argoz"
      text="Vas a quedar como propietario de esta instalación. Entrarás con tu huella, tu rostro o el PIN de este equipo, sin contraseñas."
    >
      <Step
        ok="Crear mi acceso"
        run={() => onClaim(link || key.trim(), name)}
        fields={
          <>
            <label htmlFor="accessName">Tu nombre</label>
            <input
              className="input"
              id="accessName"
              maxLength={60}
              autoComplete="name"
              required
              value={name}
              onChange={e => setName(e.target.value)}
            />
            {!link && (
              <>
                <label htmlFor="accessKey">Clave de la instalación</label>
                <input
                  className="input"
                  id="accessKey"
                  type="password"
                  autoComplete="off"
                  required
                  value={key}
                  onChange={e => setKey(e.target.value)}
                />
                <small>La que se puso al instalar Argoz (ADMIN_TOKEN). Si te dieron un enlace, ábrelo y no hará falta.</small>
              </>
            )}
          </>
        }
      />
    </Screen>
  );
}

function Recover({ client, onBack }: { client: Client; onBack: () => void }) {
  const [code, setCode] = useState('');
  return (
    <Screen title="Código de recuperación" text="Registrará este dispositivo y cerrará tus otras sesiones. Cada código sirve una vez.">
      <Step
        ok="Registrar este dispositivo"
        run={() => passkey(client, 'recover', done, { code }).then(reload)}
        fields={
          <>
            <label htmlFor="accessCode">Código</label>
            <input
              className="input mono"
              id="accessCode"
              autoComplete="off"
              placeholder="XXXX-XXXX-XXXX-XXXX"
              required
              value={code}
              onChange={e => setCode(e.target.value)}
            />
          </>
        }
      >
        <button type="button" className="btn ghost" onClick={onBack}>
          Volver
        </button>
      </Step>
    </Screen>
  );
}

function SavedCodes({ codes }: { codes: string[] }) {
  const [saved, setSaved] = useState(false);
  return (
    <Screen
      title="Guarda tus códigos de recuperación"
      text="Si pierdes este dispositivo, cada código te deja entrar una vez. No se volverán a mostrar."
    >
      <Codes codes={codes} />
      <label className="access-ok">
        <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} /> Los guardé en un lugar seguro
      </label>
      <button className="btn primary" id="accessGo" disabled={!saved} onClick={reload}>
        Entrar en Argoz
      </button>
    </Screen>
  );
}
