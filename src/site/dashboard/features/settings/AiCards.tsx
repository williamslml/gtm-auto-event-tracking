// La IA de la instalación: la cuenta de ChatGPT y, además o en su lugar, la clave de otro proveedor.
import { useState } from 'react';
import { toast } from '../../components/toast.ts';
import { Callout, Card, Dot } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { KeyCard } from './KeyCard.tsx';

export function AiCards() {
  const { aiApi, run, setUi } = usePanel();
  const signIn = (): void =>
    void run(async () => {
      window.open(await aiApi.start(), '_blank', 'noopener');
      setUi(() => ({ connecting: true }));
    });
  return (
    <>
      <ChatCard onSignIn={signIn} />
      <KeyCard onSignIn={signIn} />
    </>
  );
}

function ChatCard({ onSignIn }: { onSignIn: () => void }) {
  const { ai, aiApi, reloadAi, run, ui, setUi } = usePanel(),
    { chat, key } = ai;
  const leave = (): void => {
    if (!confirm('¿Desconectar ChatGPT?' + (key.model ? '' : ' Se detendrá el análisis.'))) return;
    void run(async () => {
      await aiApi.disconnect();
      await reloadAi();
      toast('ChatGPT desconectado');
    });
  };
  return (
    <Card title="ChatGPT" tip="Argoz analiza su sitio con su cuenta de ChatGPT.">
      <div className="cg-row">
        <Dot tone={chat.connected && chat.plan ? 'green' : ''} />
        <span>
          {chat.connected ? 'Conectado' : 'Desconectado'}
          {chat.connected && chat.email && (
            <>
              {' como '}
              <b>{chat.email}</b>
            </>
          )}
        </span>
        <span className="grow" />
        {chat.connected ? (
          <>
            <button className="btn ghost danger" onClick={leave}>
              Desconectar
            </button>
            <button className="btn" onClick={onSignIn}>
              Reconectar
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={onSignIn}>
            Conectar
          </button>
        )}
      </div>
      {chat.connected && !chat.plan && (
        <Callout kind="problem" title="Plan" text="Argoz necesita un plan de ChatGPT que permita usarlo desde otras aplicaciones." />
      )}
      {chat.paused > Date.now() && (
        <Callout
          kind="info"
          title="Pausado"
          text={`Se alcanzó el límite de uso. Se reanuda a las ${new Date(chat.paused).toLocaleTimeString()}.`}
        />
      )}
      {chat.error && <Callout kind="problem" title="Error" text={chat.error} />}
      {ui.connecting && <Finish onClose={() => setUi(() => ({ connecting: false }))} />}
    </Card>
  );
}

// El último paso: ChatGPT vuelve a una dirección de este equipo, donde no hay nada, y la persona la copia.
function Finish({ onClose }: { onClose: () => void }) {
  const { aiApi, reloadAi, run } = usePanel(),
    [url, setUrl] = useState('');
  return (
    <form
      className="after"
      onSubmit={e => {
        e.preventDefault();
        void run(async () => {
          await aiApi.finish(url);
          onClose();
          await reloadAi();
          toast('ChatGPT conectado');
        });
      }}
    >
      <ol className="steps">
        <li>Inicie sesión en la pestaña de ChatGPT.</li>
        <li>Verá una página que no carga. Es normal.</li>
        <li>Pegue aquí su dirección:</li>
      </ol>
      <div className="set-row tight">
        <input
          id="cgUrl"
          className="input grow"
          aria-label="Dirección de la página que no carga"
          autoComplete="off"
          placeholder="http://127.0.0.1:1455/auth/callback?code=…"
          value={url}
          onChange={e => setUrl(e.target.value)}
        />
        <button className="btn primary">Completar</button>
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
