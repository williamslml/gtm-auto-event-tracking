// Lo que falta para ver los primeros eventos.
import type { ReactNode } from 'react';
import { PageHead } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';

export function Onboarding() {
  const { ai, go } = usePanel(),
    connected = ai.chat.connected || !!ai.key.active;
  return (
    <div className="page narrow">
      <PageHead title="Inicio" />
      <div className="card">
        <Step n={1} done={connected} title="Conecta una IA" text="Con tu cuenta de ChatGPT o la clave de otro proveedor.">
          <button className="btn primary" onClick={() => go('settings')}>
            Conectar
          </button>
        </Step>
        <Step n={2} title="Instala el script" text="Una línea, en el código o en GTM.">
          <button className="btn" onClick={() => go('settings')}>
            Instalar
          </button>
        </Step>
        <Step n={3} title="Navega tu sitio" text="Los eventos aparecerán aquí en minutos." />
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
