// Las pantallas de acceso: activar la instalación, entrar, aceptar una invitación o recuperar la cuenta.
import { useState } from 'react';
import { readCodes } from '../../api/auth.ts';
import { done, type Client } from '../../api/client.ts';
import type { Access } from '../../api/install.ts';
import { CopyBox, Field, Go, Screen, Skip, StepForm } from '../../components/Welcome.tsx';
import type { Links } from '../../links.ts';
import { passkey } from './passkey.ts';

const reload = (): void => location.reload();
const HOW = 'El acceso se realizará mediante huella dactilar, reconocimiento facial o PIN de este dispositivo, sin contraseñas.';
interface Props {
  client: Client;
  access: Access;
  links: Links | null; // null: la sesión terminó con el dashboard abierto
}
export default function Entry({ client, access, links }: Props) {
  const [codes, setCodes] = useState<string[]>(),
    [recovering, setRecovering] = useState(false);
  if (!('PublicKeyCredential' in window))
    return (
      <Screen
        icon="warn"
        title="Este navegador no permite el acceso"
        text="Utilice una versión actual de Chrome, Edge, Safari o Firefox, con https."
      />
    );
  if (codes) return <SavedCodes codes={codes} first={!access.owner && !links?.invite} />;
  // Registra el primer dispositivo y da los códigos de recuperación.
  const claim = async (kind: 'claim' | 'invite', key: string, name = ''): Promise<void> =>
    setCodes(await passkey(client, kind, readCodes, { key, name }));
  if (links?.invite)
    return (
      <Screen icon="shield" title="Invitación a Argoz" text={HOW}>
        <StepForm ok="Crear acceso" run={() => claim('invite', links.invite)} />
      </Screen>
    );
  if (!access.owner) return <Activate link={links?.setup || ''} onClaim={(key, name) => claim('claim', key, name)} />;
  if (links?.setup)
    return (
      <Screen
        icon="shield"
        title="Recuperación de acceso"
        text="Registre este dispositivo como propietario. Los dispositivos anteriores dejarán de funcionar y se cerrarán todas sus sesiones."
      >
        <StepForm ok="Registrar este dispositivo" run={() => claim('claim', links.setup)} />
      </Screen>
    );
  return recovering ? (
    <Recover client={client} onBack={() => setRecovering(false)} />
  ) : (
    <Screen
      key="login"
      icon="shield"
      title="Acceso a Argoz"
      text={
        (links ? '' : 'Su sesión finalizó. ') + 'Utilice la huella dactilar, el reconocimiento facial o el PIN del dispositivo registrado.'
      }
      announce={!links}
    >
      <StepForm ok="Acceder" run={() => passkey(client, 'login', done).then(reload)} />
      <Skip onClick={() => setRecovering(true)}>Utilizar un código de recuperación</Skip>
    </Screen>
  );
}

// Con enlace no hace falta la clave de la instalación.
function Activate({ link, onClaim }: { link: string; onClaim: (key: string, name: string) => Promise<void> }) {
  const [name, setName] = useState(''),
    [key, setKey] = useState('');
  return (
    <Screen step={1} icon="shield" title="Bienvenido a Argoz" text={'Configure su cuenta de propietario. ' + HOW}>
      <StepForm
        ok="Continuar"
        run={() => onClaim(link || key.trim(), name.trim())}
        check={() =>
          !name.trim()
            ? 'Por favor, ingrese su nombre para continuar.'
            : !link && !key.trim()
              ? 'Por favor, ingrese la clave de la instalación.'
              : ''
        }
      >
        <Field id="accessName" label="Nombre completo" icon="person">
          <input
            className="input"
            id="accessName"
            maxLength={60}
            autoComplete="name"
            placeholder="Ej. Ana Torres"
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </Field>
        {!link && (
          <>
            <Field id="accessKey" label="Clave de la instalación" icon="key">
              <input
                className="input"
                id="accessKey"
                type="password"
                autoComplete="off"
                aria-describedby="accessKeyNote"
                value={key}
                onChange={e => setKey(e.target.value)}
              />
            </Field>
            <p id="accessKeyNote" className="w-note">
              La que se definió al instalar Argoz (ADMIN_TOKEN). Si recibió un enlace, ábralo y no será necesaria.
            </p>
          </>
        )}
      </StepForm>
    </Screen>
  );
}

function Recover({ client, onBack }: { client: Client; onBack: () => void }) {
  const [code, setCode] = useState('');
  return (
    <Screen
      key="recover"
      icon="lock"
      title="Código de recuperación"
      text="Se registrará este dispositivo y se cerrarán sus otras sesiones. Cada código permite un único acceso."
    >
      <StepForm
        ok="Registrar este dispositivo"
        run={() => passkey(client, 'recover', done, { code }).then(reload)}
        check={() => (code.trim() ? '' : 'Por favor, ingrese un código para continuar.')}
      >
        <Field id="accessCode" label="Código" icon="key">
          <input
            className="input mono"
            id="accessCode"
            autoComplete="off"
            placeholder="XXXX-XXXX-XXXX-XXXX"
            value={code}
            onChange={e => setCode(e.target.value)}
          />
        </Field>
      </StepForm>
      <Skip onClick={onBack}>Volver al acceso</Skip>
    </Screen>
  );
}

// first: es la primera vez del propietario, y después siguen los demás pasos.
const SavedCodes = ({ codes, first }: { codes: string[]; first: boolean }) => (
  <Screen
    key="codes"
    step={first ? 2 : undefined}
    icon="lock"
    announce
    title="Códigos de recuperación"
    text="En caso de pérdida de este dispositivo, cada código permite un único acceso. Conserve esta lista en un lugar seguro; no volverá a mostrarse."
  >
    <CopyBox text={codes.join('\n')} hint="Copiar los diez códigos" copied="Códigos copiados al portapapeles">
      <div className="w-codes" id="accessCodes">
        {codes.map(c => (
          <span key={c}>{c}</span>
        ))}
      </div>
    </CopyBox>
    <Go id="accessGo" confirm onClick={reload}>
      Confirmar y continuar
    </Go>
  </Screen>
);
