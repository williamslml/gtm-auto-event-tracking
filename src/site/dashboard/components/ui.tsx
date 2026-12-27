// Las piezas pequeñas que se repiten en todas las vistas.
import type { ReactNode } from 'react';
import { copy } from './copy.ts';
import { Icon } from './Icon.tsx';

export type Tone = '' | 'green' | 'amber' | 'red';
export const Dot = ({ tone = '' }: { tone?: Tone }) => <span className={`dot ${tone}`} />;

// Una ayuda: su texto aparece al pasar el ratón o al llegar con el teclado (TipLayer).
export const Tip = ({ text }: { text: string }) => (
  <span className="tip" tabIndex={0} role="img" aria-label={`Ayuda: ${text}`} data-tip={text}>
    <Icon name="info" />
  </span>
);
// Con ayuda se llega a ella con el teclado; dentro de un botón (inside) la enseña el propio botón.
interface BadgeProps {
  tone?: Tone;
  tip?: string;
  inside?: boolean;
  children: ReactNode;
}
export const Badge = ({ tone = '', tip, inside, children }: BadgeProps) => (
  <span className={`badge ${tone}`} data-tip={tip} tabIndex={tip && !inside ? 0 : undefined}>
    {children}
  </span>
);
export const EventName = ({ children }: { children: ReactNode }) => <span className="evn">{children}</span>;
export const Muted = ({ children }: { children: ReactNode }) => <span className="muted">{children}</span>;

export const PageHead = ({ title, tip }: { title: string; tip?: string }) => (
  <div className="head">
    <h2>{title}</h2>
    {tip && <Tip text={tip} />}
  </div>
);
interface CardProps {
  title: string;
  tip?: string;
  actions?: ReactNode;
  id?: string;
  children: ReactNode;
}
export const Card = ({ title, tip, actions, id, children }: CardProps) => (
  <div className="card" id={id}>
    <div className="card-h">
      <h3>{title}</h3>
      {tip && <Tip text={tip} />}
      {actions && (
        <>
          <span className="grow" />
          {actions}
        </>
      )}
    </div>
    <div className="card-b">{children}</div>
  </div>
);

// Qué pide un aviso: 'action' = que hagas algo (ámbar) · 'problem' = algo falla (rojo) · 'info' = solo informa (gris).
export type Kind = 'action' | 'problem' | 'info';
const iconOf = (kind: Kind) => <Icon name={kind === 'info' ? 'info' : 'warn'} />;
// Aviso con título (qué pasa), una línea (por qué o qué hacer) y acciones.
export const Callout = ({ kind, title, text, children }: { kind: Kind; title: string; text?: string; children?: ReactNode }) => (
  <div className={`call ${kind}`}>
    {iconOf(kind)}
    <div className="call-m">
      <b>{title}</b>
      {text && <span>{text}</span>}
      {children && <div className="call-a">{children}</div>}
    </div>
  </div>
);
// El mismo aviso en una línea, para la columna de la lista.
export const Notice = ({ kind, text, why, children }: { kind: Kind; text: string; why?: string; children?: ReactNode }) => (
  <div className={`ntc ${kind}`} data-tip={why} tabIndex={why ? 0 : undefined}>
    {iconOf(kind)}
    <span>{text}</span>
    {children}
  </div>
);

export const Empty = ({ title, tall, children }: { title?: string; tall?: boolean; children?: ReactNode }) => (
  <div className={tall ? 'empty tall' : 'empty'}>
    {title && <b>{title}</b>}
    {children}
  </div>
);
export const Loading = () => <Empty tall>Cargando…</Empty>;
// Algo no se pudo cargar: qué pasó y cómo seguir.
export const Failure = ({ title, text, onRetry }: { title: string; text: string; onRetry: () => void }) => (
  <div className="empty" role="alert">
    <b>{title}</b>
    <p>{text}</p>
    <button className="btn primary" onClick={onRetry}>
      Reintentar
    </button>
  </div>
);

interface SwitchProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  id?: string;
  onChange: (on: boolean) => void;
}
export const Switch = ({ label, checked, disabled, id, onChange }: SwitchProps) => (
  <label className="sw">
    <input type="checkbox" id={id} aria-label={label} checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    <span />
  </label>
);
export const Options = ({ list }: { list: readonly (readonly [value: string, label: string])[] }) =>
  list.map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));

// Pestañas: cambian lo que se ve justo debajo.
interface TabsProps<T extends string> {
  kind: 'ltabs' | 'tabs2';
  list: readonly { id: T; label: string; count?: number; tip?: string }[];
  value: T;
  onPick: (id: T) => void;
  children?: ReactNode;
}
export const Tabs = <T extends string>({ kind, list, value, onPick, children }: TabsProps<T>) => (
  <div className={kind}>
    {list.map(({ id, label, count, tip }) => (
      <button key={id} className={value === id ? 'on' : ''} aria-pressed={value === id} data-tip={tip} onClick={() => onPick(id)}>
        {label}
        {count !== undefined && <span className="cnt">{count}</span>}
      </button>
    ))}
    {children}
  </div>
);

// Un texto que se copia entero: el script, un enlace.
export const CopyLine = ({ text, id, copied }: { text: string; id?: string; copied: string }) => (
  <div className="code">
    <code id={id}>{text}</code>
    <button type="button" className="btn sm" onClick={() => void copy(text, copied)}>
      Copiar
    </button>
  </div>
);
