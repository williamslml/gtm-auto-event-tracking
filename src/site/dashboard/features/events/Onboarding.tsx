// Lo que falta para ver los primeros eventos.
import type { ReactNode } from 'react';
import { PageHead } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';

export function Onboarding() {
  const { ai, guide, go, owner } = usePanel(),
    connected = ai.chat.connected || !!ai.key.active;
  return (
    <div className="page narrow">
      <PageHead title="Inicio" />
      <div className="card">
        <Step n={1} done={connected} title="Conecte una IA" text="Con su cuenta de ChatGPT o la clave de otro proveedor.">
          <button className="btn primary" onClick={() => guide('ai')}>
            Conectar
          </button>
        </Step>
        <Step n={2} title="Instale Argoz en su sitio" text="Una línea de código. Los eventos aparecerán aquí en minutos.">
          <button className="btn" onClick={() => (owner ? guide('install') : go('settings'))}>
            Instalar
          </button>
        </Step>
      </div>
    </div>
  );
}
interface StepProps {
  n: number;
  title: string;
  text: string;
  done?: boolean;
  children?: ReactNode;
}
const Step = ({ n, title, text, done, children }: StepProps) => (
  <div className={done ? 'step done' : 'step'}>
    <span className="num">{n}</span>
    <div className="grow">
      <b>{title}</b>
      <span>{text}</span>
    </div>
    {!done && children}
  </div>
);
