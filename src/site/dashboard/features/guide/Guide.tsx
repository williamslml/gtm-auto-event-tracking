// La primera vez, después de entrar: conectar la IA e instalar Argoz en el sitio, sin pasar por Ajustes.
import { useEffect, useState } from 'react';
import type { Health } from '../../api/site.ts';
import { Icon } from '../../components/Icon.tsx';
import { CopyBox, Field, Go, Screen, Skip, StepForm, Welcome } from '../../components/Welcome.tsx';
import { usePanel, type GuideStep } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';
import { scriptLine } from '../settings/InstallCard.tsx';
import { HELP } from '../settings/providers.ts';

export default function Guide({ step }: { step: GuideStep }) {
  const { guide } = usePanel();
  return (
    <Welcome busy={false}>{step === 'ai' ? <ConnectAi onNext={() => guide('install')} /> : <Install onDone={() => guide(null)} />}</Welcome>
  );
}

const CHATGPT = 'chatgpt';
const NO_CREDIT = /^LLM 4(02|03|29)/;
function ConnectAi({ onNext }: { onNext: () => void }) {
  const { ai, aiApi, reloadAi } = usePanel(),
    [provider, setProvider] = useState(CHATGPT),
    [secret, setSecret] = useState(''),
    [url, setUrl] = useState(''),
    [returning, setReturning] = useState(false),
    help = HELP[provider],
    own = provider !== CHATGPT && !help?.url; // un servicio propio: hay que decir dónde está

  const connect = async (): Promise<void> => {
    if (provider === CHATGPT) {
      window.open(await aiApi.start(), '_blank', 'noopener');
      return setReturning(true);
    }
    const saved = await aiApi.save({ provider, key: secret.trim(), ...(own ? { url: url.trim() } : {}) });
    try {
      if (!saved.model) throw new Error('El proveedor no ofrece un modelo recomendado. Elija otro proveedor o configúrelo en Ajustes.');
      await aiApi.prove().catch((e: unknown) => {
        throw new Error(
          e instanceof Error && NO_CREDIT.test(e.message)
            ? 'La cuenta no tiene saldo o alcanzó su límite. Revísela en el sitio web del proveedor y vuelva a intentarlo.'
            : 'El proveedor no respondió correctamente. Vuelva a intentarlo o elija otro.'
        );
      });
    } finally {
      await reloadAi();
    }
    onNext();
  };
  const finish = async (): Promise<void> => {
    await aiApi.finish(url.trim());
    const { chat } = await aiApi.load();
    await reloadAi();
    if (!chat.plan) throw new Error('Su plan de ChatGPT no permite el uso desde otras aplicaciones. Elija otro proveedor.');
    onNext();
  };

  if (returning)
    return (
      <Screen
        key="return"
        icon="spark"
        step={3}
        announce
        title="Complete la conexión"
        text="Inicie sesión en la pestaña de ChatGPT. Al terminar verá una página que no carga; es normal. Copie su dirección y péguela aquí."
      >
        <StepForm ok="Completar conexión" run={finish} check={() => (url.trim() ? '' : 'Por favor, pegue la dirección para continuar.')}>
          <Field id="cgUrl" label="Dirección de la página" icon="link">
            <input
              id="cgUrl"
              className="input"
              autoComplete="off"
              placeholder="http://127.0.0.1:1455/auth/callback?code=…"
              value={url}
              onChange={e => setUrl(e.target.value)}
            />
          </Field>
        </StepForm>
        <Skip
          onClick={() => {
            setUrl('');
            setReturning(false);
          }}
        >
          Elegir otro proveedor
        </Skip>
      </Screen>
    );
  return (
    <Screen
      key="choose"
      icon="spark"
      step={3}
      announce
      title="Conexión con proveedor de IA"
      text="Este servicio permite identificar automáticamente la función de cada botón y formulario en su sitio web."
    >
      <StepForm
        key={provider}
        ok="Conectar proveedor"
        run={connect}
        check={() =>
          own && !url.trim()
            ? 'Por favor, ingrese la dirección de la API.'
            : provider !== CHATGPT && !secret.trim()
              ? 'Por favor, ingrese su clave para continuar.'
              : ''
        }
      >
        <Field id="ai-provider" label="Proveedor" icon="chip">
          <select
            id="ai-provider"
            className="input"
            value={provider}
            onChange={e => {
              setProvider(e.target.value);
              setSecret('');
              setUrl('');
            }}
          >
            <option value={CHATGPT}>Cuenta de ChatGPT</option>
            {ai.key.providers.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Icon name="down" />
        </Field>
        {own && (
          <Field id="aiUrl" label="Dirección de la API" icon="link">
            <input
              id="aiUrl"
              className="input"
              type="url"
              autoComplete="off"
              placeholder="https://ia.ejemplo.com/v1"
              value={url}
              onChange={e => setUrl(e.target.value)}
            />
          </Field>
        )}
        {provider !== CHATGPT && (
          <>
            <Field
              id="aiKey"
              label="Clave de API"
              icon="key"
              extra={
                help?.url && (
                  <a href={help.url} target="_blank" rel="noopener noreferrer">
                    Obtener clave
                  </a>
                )
              }
            >
              <input
                id="aiKey"
                className="input"
                type="password"
                autoComplete="off"
                aria-describedby="providerCost"
                placeholder="sk-..."
                value={secret}
                onChange={e => setSecret(e.target.value)}
              />
            </Field>
            <p id="providerCost" className="w-note">
              Se realizará una prueba de costo mínimo, con cargo a su cuenta del proveedor.
            </p>
          </>
        )}
      </StepForm>
      <Skip onClick={onNext}>Configurar posteriormente</Skip>
    </Screen>
  );
}

const EVERY = 4000;
// Pregunta cada pocos segundos si ya llegó algo. Un fallo suelto no se dice: se vuelve a preguntar.
function useFirstSignal(): Health | null {
  const { api, health, update } = useSite(),
    waiting = !health.last;
  useEffect(() => {
    if (!waiting) return;
    const stop = new AbortController();
    let timer = 0;
    const ask = async (): Promise<void> => {
      const now = await api.health(stop.signal).catch(() => null);
      if (stop.signal.aborted) return;
      if (now?.last) update(() => ({ health: now }));
      else timer = window.setTimeout(() => void ask(), EVERY);
    };
    void ask();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [api, update, waiting]);
  return waiting ? null : health;
}
function Install({ onDone }: { onDone: () => void }) {
  const { id, refresh } = useSite(),
    line = scriptLine(id),
    seen = useFirstSignal();
  return (
    <Screen
      key="install"
      icon="code"
      step={4}
      announce
      title="Instalación en su sitio web"
      text={
        <>
          Inserte la siguiente línea antes de la etiqueta <code>{'</head>'}</code> o mediante Google Tag Manager.
        </>
      }
    >
      <CopyBox text={line} hint="Copiar código de instalación" copied="Código copiado al portapapeles">
        <code>{line}</code>
      </CopyBox>
      <p className={seen ? 'w-status ok' : 'w-status'} role="status">
        {seen ? <Icon name="check" /> : <i aria-hidden="true" />}
        {seen
          ? `Señal recibida de ${seen.origin?.replace(/^https?:\/\//, '') || 'su sitio web'}. Argoz está funcionando.`
          : 'A la espera de la primera señal de su sitio web.'}
      </p>
      <Go
        onClick={() => {
          void refresh();
          onDone();
        }}
      >
        Acceder al panel de eventos
      </Go>
    </Screen>
  );
}
