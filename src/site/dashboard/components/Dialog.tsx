// Ventana sobre la página: retiene el foco, se cierra con Escape y al cerrarse lo devuelve a donde estaba.
import { useEffect, useEffectEvent, useRef, type ReactNode, type SubmitEvent } from 'react';

const REACHABLE = 'button,input,select,textarea,a[href]';
interface DialogProps {
  title: string;
  onClose: () => void;
  once?: boolean; // enseña algo que no se vuelve a mostrar: solo se cierra con su botón, no con Escape ni pulsando fuera
  onSubmit?: (form: HTMLFormElement) => void; // con él, la ventana es un formulario
  children: ReactNode;
}
export function Dialog({ title, onClose, once, onSubmit, children }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null),
    pressed = useRef<EventTarget>(null),
    close = useEffectEvent(() => {
      if (!once) onClose();
    });
  useEffect(() => {
    const back = document.activeElement,
      box = ref.current;
    const reachable = (): HTMLElement[] =>
      [...(box?.querySelectorAll<HTMLElement>(REACHABLE) ?? [])].filter(el => !el.matches(':disabled'));
    const start = box?.querySelector<HTMLElement>('[data-ok],.ai-pick,input,select') || reachable()[0];
    start?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') return close();
      if (e.key !== 'Tab') return;
      const list = reachable(),
        first = list[0],
        last = list.at(-1),
        edge = e.shiftKey ? first : last;
      if (document.activeElement !== edge && box?.contains(document.activeElement)) return;
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (back instanceof HTMLElement && back.isConnected) back.focus();
    };
  }, []);
  const attrs = { 'role': 'dialog', 'aria-modal': true, 'aria-label': title } as const;
  const content = (
    <>
      <h3>{title}</h3>
      {children}
    </>
  );
  return (
    // Soltar fuera el ratón tras seleccionar un texto de dentro no es pulsar fuera.
    <div
      className="modal"
      ref={ref}
      onMouseDown={e => {
        pressed.current = e.target;
      }}
      onClick={e => {
        if (!once && e.target === e.currentTarget && pressed.current === e.target) onClose();
      }}
    >
      {onSubmit ? (
        <form
          className="box sheet"
          {...attrs}
          onSubmit={(e: SubmitEvent<HTMLFormElement>) => {
            e.preventDefault();
            onSubmit(e.currentTarget);
          }}
        >
          {content}
        </form>
      ) : (
        <div className="box" {...attrs}>
          {content}
        </div>
      )}
    </div>
  );
}

interface ConfirmProps {
  title: string;
  ok: string;
  onOk: () => void;
  onClose: () => void;
  once?: boolean;
  children: ReactNode;
}
export const Confirm = ({ title, ok, onOk, onClose, once, children }: ConfirmProps) => (
  <Dialog title={title} once={once} onClose={onClose}>
    {children}
    <div className="row">
      {!once && (
        <button className="btn" data-x onClick={onClose}>
          Cancelar
        </button>
      )}
      <button
        className="btn primary"
        data-ok
        onClick={() => {
          onClose();
          onOk();
        }}
      >
        {ok}
      </button>
    </div>
  </Dialog>
);

// Elegir una opción de una lista corta.
interface ChoiceProps {
  title: string;
  text: string;
  options: string[];
  onPick: (option: string) => void;
  onClose: () => void;
}
export const Choice = ({ title, text, options, onPick, onClose }: ChoiceProps) => (
  <Dialog title={title} onClose={onClose}>
    <p>{text}</p>
    <div className="ai-picks">
      {options.map(o => (
        <button
          key={o}
          className="ai-pick"
          onClick={() => {
            onClose();
            onPick(o);
          }}
        >
          <b>{o}</b>
        </button>
      ))}
    </div>
    <div className="row spaced">
      <button className="btn" onClick={onClose}>
        Cancelar
      </button>
    </div>
  </Dialog>
);
