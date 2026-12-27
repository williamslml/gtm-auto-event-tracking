// Asistente para usar la clave de otro proveedor: elegir, conseguir la clave y pegarla. Con la clave puesta, cómo fue la prueba y lo que se
// puede cambiar.
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { messageOf } from '../../../../shared/guards.ts';
import type { KeyChange, Named } from '../../api/install.ts';
import { toast } from '../../components/toast.ts';
import { Callout, Card, Dot, Muted, Options, Tip } from '../../components/ui.tsx';
import { usePanel, type Trial, type Ui } from '../../hooks/panel.ts';
import { HELP, whyItFailed } from './providers.ts';

export function KeyCard({ onSignIn }: { onSignIn: () => void }) {
  const { ai, aiApi, reloadAi, ui, setUi } = usePanel(),
    { choice, trial, models } = ui.key,
    card = useRef<HTMLDivElement>(null),
    moved = useRef(false);
  // Vive en el panel: al ir a otra vista y volver, sigue donde estaba.
  const keep = (change: Partial<Ui['key']>): void => setUi(now => ({ key: { ...now.key, ...change } }));
  const setModels = (found: Named[]): void => keep({ models: found });
  // Al pasar de un paso a otro, el foco va a lo primero que se puede hacer.
  useEffect(() => {
    if (moved.current) card.current?.querySelector<HTMLElement>('#aiGet,#aiUrl,.ai-pick')?.focus();
    moved.current = false;
  }, [choice]);
  const choose = (id: string): void => {
    moved.current = true;
    keep({ choice: id });
  };
  const prove = async (): Promise<void> => {
    const proof = await aiApi.prove().catch((e: unknown) => ({ error: messageOf(e) }));
    keep({ trial: { proof, seen: false } });
    await reloadAi();
  };
  return (
    <Card
      id="aiCard"
      title="Conecta tu IA"
      tip="Usa otra IA además de ChatGPT o en su lugar. El uso se cobra en tu cuenta de ese proveedor, y los textos de tu sitio que hacen falta para clasificar se envían allí, ya sin datos personales."
    >
      <div ref={card}>
        {ai.key.provider ? (
          <Connected
            trial={trial}
            models={models}
            setModels={setModels}
            prove={prove}
            forget={() => keep({ trial: null })}
            seen={() => trial && keep({ trial: { ...trial, seen: true } })}
          />
        ) : choice ? (
          <KeyForm
            key={choice}
            id={choice}
            onBack={() => choose('')}
            onSaved={async ({ model, models: found }) => {
              setModels(found);
              if (model) await prove();
              else {
                keep({ trial: { proof: null, seen: false } });
                await reloadAi();
              }
              keep({ choice: '' });
            }}
          />
        ) : (
          <Providers onPick={choose} onSignIn={onSignIn} />
        )}
      </div>
    </Card>
  );
}

// Paso 1: elegir.
function Providers({ onPick, onSignIn }: { onPick: (id: string) => void; onSignIn: () => void }) {
  const { ai, reloadAi } = usePanel(),
    { chat, key } = ai;
  return (
    <>
      {!key.providers.length && (
        <div className="set-row" role="alert">
          <Muted>No se pudieron cargar los proveedores.</Muted>
          <button className="btn sm" onClick={() => void reloadAi()}>
            Reintentar
          </button>
        </div>
      )}
      {key.lost && (
        <Callout kind="problem" title="Conecta tu IA otra vez" text="La clave de cifrado cambió y la que había ya no se puede leer." />
      )}
      <p className="ai-step">Paso 1 de 3 · Elige tu IA</p>
      <div className="ai-picks">
        {!chat.connected && (
          <button className="ai-pick main" onClick={onSignIn}>
            <b>Usar mi cuenta de ChatGPT</b>
            <span>Sin clave: solo inicias sesión</span>
          </button>
        )}
        {key.providers.map(p => (
          <button key={p.id} className="ai-pick" data-id={p.id} onClick={() => onPick(p.id)}>
            <b>{p.name}</b>
            <span>{HELP[p.id]?.what}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// Pasos 2 y 3: conseguir la clave y pegarla. Se comprueba al guardarla; si no vale, la casilla se queda como está para corregirla.
interface KeyFormProps {
  id: string;
  onBack: () => void;
  onSaved: (saved: { model: string; models: Named[] }) => Promise<void>;
}
function KeyForm({ id, onBack, onSaved }: KeyFormProps) {
  const { ai, aiApi } = usePanel(),
    name = ai.key.providers.find(p => p.id === id)?.name,
    help = HELP[id],
    [url, setUrl] = useState(''),
    [secret, setSecret] = useState(''),
    [checking, setChecking] = useState(false),
    [problem, setProblem] = useState(''),
    field = useRef<HTMLInputElement>(null);
  const connect = async (form: HTMLFormElement): Promise<void> => {
    if (checking) return;
    if (!secret.trim()) {
      field.current?.focus();
      return setProblem('Pega aquí tu clave.');
    }
    setChecking(true);
    setProblem('');
    try {
      const saved = await aiApi.save({ provider: id, key: secret.trim(), ...(help?.url ? {} : { url: url.trim() }) });
      if (saved.provider !== id) toast(`Esa clave es de ${saved.name}: se conectó con ese proveedor`);
      await onSaved(saved);
    } catch (e) {
      if (!form.isConnected) return toast(messageOf(e), true); // se fue a otra vista mientras tanto
      setProblem(messageOf(e));
      setChecking(false);
    }
  };
  return (
    <>
      <div className="set-row">
        <b className="grow">{name}</b>
        <button className="btn ghost" onClick={onBack}>
          Elegir otra
        </button>
      </div>
      {help?.url ? (
        <>
          <p className="ai-step">Paso 2 de 3 · Consigue tu clave</p>
          <ol className="steps">
            <li>Abre la página de claves e inicia sesión.</li>
            <li>{help.how}</li>
            <li>Copia la clave entera. Suele mostrarse una sola vez.</li>
          </ol>
          <div className="set-row ai-get">
            <a id="aiGet" className="btn" href={help.url} target="_blank" rel="noopener noreferrer">
              Abrir la página de claves
            </a>
            <span className="muted">{help.needs}</span>
          </div>
        </>
      ) : (
        <>
          <p className="ai-step">Paso 2 de 3 · Escribe su dirección</p>
          <label htmlFor="aiUrl" className="lbl">
            Dirección de la API
          </label>
          <input
            id="aiUrl"
            className="input wide"
            type="url"
            autoComplete="off"
            placeholder="https://ia.ejemplo.com/v1"
            value={url}
            onChange={e => setUrl(e.target.value)}
          />
        </>
      )}
      <p className="ai-step">Paso 3 de 3 · Pégala aquí</p>
      <form
        className="set-row"
        noValidate
        onSubmit={e => {
          e.preventDefault();
          void connect(e.currentTarget);
        }}
      >
        <input
          id="aiKey"
          className="input grow"
          type="password"
          autoComplete="off"
          aria-label={`Clave de ${name}`}
          aria-describedby="aiCost"
          ref={field}
          value={secret}
          onChange={e => setSecret(e.target.value)}
        />
        <button id="aiGo" className="btn primary" aria-disabled={checking}>
          {checking ? 'Comprobando…' : 'Conectar'}
        </button>
      </form>
      <p id="aiCost" className="muted">
        Para comprobar que funciona, Argoz clasifica un botón de ejemplo. Esa prueba cuesta muy poco, pero se cobra en tu cuenta.
      </p>
      <div id="aiMsg" role="alert">
        {problem && <Callout kind="problem" title="No se pudo conectar" text={problem} />}
      </div>
    </>
  );
}

interface ConnectedProps {
  trial: Trial | null;
  models: Named[];
  setModels: (models: Named[]) => void;
  prove: () => Promise<void>;
  forget: () => void;
  seen: () => void;
}
function Connected({ trial, models, setModels, prove, forget, seen }: ConnectedProps) {
  const { ai, aiApi, reloadAi, run } = usePanel(),
    { chat, key } = ai,
    [typed, setTyped] = useState<string | null>(null),
    [testing, setTesting] = useState(false),
    message = useRef<HTMLDivElement>(null),
    failed = !!trial?.proof && 'error' in trial.proof,
    working = !!key.model && !failed;
  // El resultado de la prueba se lee en cuanto llega, una vez.
  const read = useEffectEvent(() => {
    if (!trial || trial.seen) return;
    message.current?.focus();
    seen();
  });
  useEffect(() => read(), [trial]);

  const save = (change: KeyChange, text: string): void =>
    void run(async () => {
      await aiApi.save(change);
      if (!('first' in change)) forget();
      await reloadAi();
      toast(text);
      setTyped(null);
    });
  const test = async (): Promise<void> => {
    if (testing) return;
    setTesting(true);
    await prove();
    setTesting(false);
  };
  // La lista de modelos se pide al ir a cambiarlo, no en cada visita. Sin ella se puede escribir.
  const list = (): void => {
    if (!models.length) aiApi.models().then(setModels, () => {});
  };
  return (
    <>
      <div className="set-row">
        <Dot tone={working ? 'green' : 'amber'} />
        <span className="grow">
          <b>{key.name}</b>
          {key.provider === 'custom' && ` · ${key.host}`}
        </span>
        {key.model && (
          <button
            id="aiTry"
            className="btn"
            data-tip="Hace una petición real, que se cobra en tu cuenta"
            aria-disabled={testing}
            onClick={() => void test()}
          >
            {testing ? 'Probando…' : 'Probar'}
          </button>
        )}
        <button
          className="btn ghost danger"
          onClick={() => {
            if (!confirm(`¿Quitar la clave de ${key.name}?`)) return;
            setModels([]);
            save({ provider: null }, 'Clave quitada');
          }}
        >
          Quitar
        </button>
      </div>
      <div id="aiMsg" role="status" tabIndex={-1} ref={message}>
        <Result trial={trial} />
      </div>
      {chat.connected && (
        <div className="set-row after">
          <span className="grow">
            <label htmlFor="aiFirst">Usar primero</label>
            <Tip text="Si el primero no está disponible, por ejemplo por el límite del plan, responde el otro." />
          </span>
          <select id="aiFirst" className="input" value={key.first} onChange={e => save({ first: e.target.value }, 'Orden guardado')}>
            <Options
              list={[
                ['chatgpt', 'ChatGPT'],
                ['key', key.name]
              ]}
            />
          </select>
        </div>
      )}
      <details className="ai-more" open={!working}>
        <summary>Opciones avanzadas</summary>
        <label htmlFor="aiModel" className="lbl">
          Modelo
        </label>
        <div className="set-row">
          <input
            id="aiModel"
            className="input grow"
            list="aiModels"
            autoComplete="off"
            placeholder="Elige o escribe un modelo"
            value={typed ?? key.model}
            onFocus={list}
            onChange={e => setTyped(e.target.value)}
          />
          <button
            className={key.model ? 'btn' : 'btn primary'}
            onClick={() => save({ model: (typed ?? key.model).trim() }, 'Modelo guardado')}
          >
            Guardar
          </button>
        </div>
        <datalist id="aiModels">
          {models.map(m => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </datalist>
      </details>
    </>
  );
}

function Result({ trial }: { trial: Trial | null }) {
  const { key } = usePanel().ai,
    proof = trial?.proof;
  if (!key.model) return <Callout kind="action" title="Falta elegir un modelo" text="Elige uno de la lista y pulsa Guardar." />;
  if (!proof) return null;
  if ('error' in proof) return <Callout kind="problem" title="Tu IA todavía no funciona" text={whyItFailed(proof.error)} />;
  const after = key.active === 'chatgpt' ? ' ChatGPT sigue respondiendo primero; puedes cambiarlo abajo.' : '';
  return (
    <Callout
      kind="info"
      title="Listo, tu IA funciona"
      text={`Ha clasificado un botón de ejemplo: «${proof.text}» → ${proof.event}.${after}`}
    />
  );
}
