// El marco de la página: barra lateral, barra superior, contenido y, en pantallas pequeñas, las secciones abajo.
import { useRef, type ReactNode } from 'react';
import { useKeepFocus } from '../hooks/useKeepFocus.ts';
import { Brand } from './Icon.tsx';

interface FrameProps {
  busy: boolean; // el contenido todavía no está
  working?: boolean; // hay una acción en curso
  picker?: ReactNode;
  nav?: ReactNode;
  foot?: ReactNode;
  crumb?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  children: ReactNode;
}
export function Frame({ busy, working, picker, nav, foot, crumb, actions, tabs, children }: FrameProps) {
  const main = useRef<HTMLElement>(null),
    content = useRef<HTMLDivElement>(null);
  useKeepFocus(main, content);
  return (
    <>
      <div className="app">
        <aside className="side">
          <div className="side-top">
            <div className="logo" role="img" aria-label="Argoz">
              <Brand />
              <span className="lbt">argoz</span>
            </div>
            {picker}
          </div>
          <nav className="nav" id="nav" aria-label="Secciones">
            {nav}
          </nav>
          {foot && <div className="side-foot">{foot}</div>}
        </aside>
        <main className="main" aria-busy={working || undefined} ref={main}>
          <header className="bar">
            <span className="mlogo" role="img" aria-label="Argoz">
              <Brand />
            </span>
            {crumb}
            <span className="grow" />
            <div id="barActs">{actions}</div>
          </header>
          <div className="content" id="content" tabIndex={-1} aria-busy={busy} ref={content}>
            {children}
          </div>
        </main>
      </div>
      {tabs && (
        <nav className="tabbar" id="tabbar" aria-label="Secciones">
          {tabs}
        </nav>
      )}
    </>
  );
}
