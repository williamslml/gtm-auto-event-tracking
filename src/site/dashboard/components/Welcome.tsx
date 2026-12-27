// El marco de lo que se ve antes de tener el panel: el logo y una tarjeta con un paso cada vez, sin menús que todavía no sirven.
// Estas pantallas hablan de usted.
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useKeepFocus } from '../hooks/useKeepFocus.ts';
import { Brand, Icon, type IconName } from './Icon.tsx';

export function Welcome({ busy, children }: { busy: boolean; children: ReactNode }) {
  const main = useRef<HTMLElement>(null),
    content = useRef<HTMLDivElement>(null);
  useKeepFocus(main, content);
  return (
    <main className="welcome" ref={main}>
      <div className="logo" role="img" aria-label="Argoz">
        <Brand />
        <span className="lbt">argoz</span>
      </div>
      <div id="content" tabIndex={-1} aria-busy={busy} ref={content}>
        {children}
      </div>
    </main>
  );
}
export const WelcomeLoading = () => <p className="w-loading">Cargando…</p>;

// Los pasos de la primera vez.
const STEPS = ['Perfil', 'Respaldo', 'Proveedor', 'Instalación'];
const Stepper = ({ step }: { step: number }) => (
  <>
    <span className="w-badge">
      Paso {step} de {STEPS.length}
    </span>
    <ol className={`w-steps at-${step}`} aria-label="Progreso de configuración">
      {STEPS.map((name, i) => (
        <li key={name} className={i + 1 < step ? 'done' : i + 1 === step ? 'now' : ''} aria-current={i + 1 === step ? 'step' : undefined}>
          <span className="w-num">{i + 1 < step ? <Icon name="check" /> : i + 1}</span>
          {name}
        </li>
      ))}
    </ol>
  </>
);

const focus = (el: HTMLElement | null): void => el?.focus();
interface ScreenProps {
  icon: IconName;
  title: string;
  text: ReactNode;
  step?: number; // en qué paso de la primera vez está
  announce?: boolean; // aparece sin que nadie la pida: recibe el foco para que se lea
  alert?: boolean;
  children?: ReactNode;
}
export const Screen = ({ icon, title, text, step, announce, alert, children }: ScreenProps) => (
  <div id="access" tabIndex={-1} role={alert ? 'alert' : undefined} ref={announce ? focus : undefined}>
    {step && <Stepper step={step} />}
    <section className="w-card">
      <span className="w-icon">
        <Icon name={icon} />
      </span>
      <h1>{title}</h1>
      <p className="w-text">{text}</p>
      {children}
    </section>
  </div>
);

interface FieldProps {
  id: string;
  label: string;
  icon: IconName;
  extra?: ReactNode; // a la derecha del nombre
  children: ReactNode;
}
export const Field = ({ id, label, icon, extra, children }: FieldProps) => (
  <div className="w-field">
    <div className="w-label">
      <label htmlFor={id}>{label}</label>
      {extra}
    </div>
    <div className="w-input">
      <Icon name={icon} />
      {children}
    </div>
  </div>
);
export const Problem = ({ text }: { text: string }) => (
  <p id="accessMsg" className="w-problem" role="alert">
    {text && (
      <>
        <Icon name="info" />
        {text}
      </>
    )}
  </p>
);
interface GoProps {
  children: ReactNode;
  busy?: boolean;
  onClick?: () => void;
  id?: string;
  confirm?: boolean; // confirma algo, en lugar de llevar a otro sitio
}
export const Go = ({ children, busy, onClick, id, confirm }: GoProps) => (
  <button id={id} type={onClick ? 'button' : 'submit'} className="btn primary" aria-disabled={busy} onClick={onClick}>
    {confirm && <Icon name="check" />}
    {children}
    {!confirm && <Icon name="arrow" />}
  </button>
);
export const Skip = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" className="w-skip" onClick={onClick}>
    {children}
    <Icon name="next" />
  </button>
);

// Un formulario de un paso: comprueba, hace lo suyo una sola vez y, si falla, dice el motivo. Lo escrito no se pierde.
interface StepFormProps {
  ok: string;
  run: () => Promise<unknown>;
  check?: () => string; // qué falta por rellenar; vacío si nada
  children?: ReactNode;
}
export function StepForm({ ok, run, check, children }: StepFormProps) {
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      missing = check?.() || '';
    setProblem(missing);
    if (missing) return [...form.querySelectorAll('input')].find(i => !i.value.trim())?.focus();
    setBusy(true);
    try {
      await run();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
    setBusy(false);
  };
  return (
    <form noValidate onSubmit={e => void submit(e)} onInput={() => setProblem('')}>
      {children}
      <Problem text={problem} />
      <Go busy={busy}>{ok}</Go>
    </form>
  );
}

// Un texto para copiar entero al pulsar en cualquier parte del recuadro.
interface CopyBoxProps {
  text: string;
  hint: string;
  copied: string;
  children: ReactNode;
}
export function CopyBox({ text, hint, copied, children }: CopyBoxProps) {
  const [said, setSaid] = useState('');
  const copy = (): void => {
    const say = (what: string): void => {
      setSaid(what);
      setTimeout(() => setSaid(''), 1800);
    };
    navigator.clipboard.writeText(text).then(
      () => say(copied),
      () => say('No se pudo copiar. Seleccione el texto')
    );
  };
  return (
    <div className="w-copy" onClick={copy}>
      {children}
      {/* El botón es para el teclado y los lectores de pantalla: su pulsación llega al recuadro. */}
      <button type="button">
        <Icon name="copy" />
        <span role="status">{said || hint}</span>
      </button>
    </div>
  );
}
