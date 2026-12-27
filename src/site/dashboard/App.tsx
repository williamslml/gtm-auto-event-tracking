import { lazy, Suspense, useEffect, useState } from 'react';
import { ApiError, createClient, type Client } from './api/client.ts';
import { accessState, listSites, type Access, type SiteRef } from './api/install.ts';
import type { Role } from '../../shared/roles.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { TipLayer } from './components/TipLayer.tsx';
import { Screen, Welcome, WelcomeLoading, Go } from './components/Welcome.tsx';
import type { Links } from './links.ts';
import { PanelView } from './PanelView.tsx';

// Las pantallas de acceso solo se cargan cuando hacen falta.
const Entry = lazy(() => import('./features/access/Entry.tsx'));

// Modo demo (?demo=1): datos de ejemplo en memoria, sin servidor ni sesión.
const DEMO = new URLSearchParams(location.search).has('demo');

type Phase =
  | { at: 'loading' }
  | { at: 'blocked'; status: number }
  | { at: 'entry'; client: Client; access: Access; expired: boolean }
  | { at: 'none' }
  | { at: 'panel'; client: Client; role: Role | null; sites: SiteRef[] };

async function open(links: Links, onSignedOut: (client: Client) => void): Promise<Phase> {
  const fetcher = DEMO ? (await import('./api/demo.ts')).demoFetch : (url: string, init?: RequestInit) => fetch(url, init);
  const client = createClient(fetcher, () => onSignedOut(client));
  const access = DEMO ? { owner: true, open: true, role: null } : await accessState(client);
  if (!DEMO && (links.invite || (!access.open && (links.setup || !access.role)))) return { at: 'entry', client, access, expired: false };
  const sites = await listSites(client),
    owner = !access.role || access.role === 'owner';
  return sites.length || owner ? { at: 'panel', client, role: access.role, sites } : { at: 'none' };
}

export function App({ links }: { links: Links }) {
  const [phase, setPhase] = useState<Phase>({ at: 'loading' });
  useEffect(() => {
    let gone = false;
    const show = (next: Phase): void => {
      if (!gone) setPhase(next);
    };
    open(links, client => show({ at: 'entry', client, access: { owner: true, open: false, role: null }, expired: true })).then(
      show,
      (e: unknown) => show({ at: 'blocked', status: e instanceof ApiError ? e.status : 0 })
    );
    return () => {
      gone = true;
    };
  }, [links]);
  return (
    <>
      {phase.at === 'panel' ? (
        <PanelView client={phase.client} role={phase.role} first={phase.sites} demo={DEMO} />
      ) : (
        <Welcome busy={phase.at === 'loading'}>
          <ErrorBoundary>
            <Suspense fallback={<WelcomeLoading />}>
              {phase.at === 'loading' && <WelcomeLoading />}
              {phase.at === 'blocked' && <Blocked status={phase.status} />}
              {phase.at === 'none' && (
                <Screen
                  icon="person"
                  title="Aún no tiene proyectos asignados"
                  text="Solicite a la persona que le invitó que le asigne uno."
                />
              )}
              {phase.at === 'entry' && <Entry client={phase.client} access={phase.access} links={phase.expired ? null : links} />}
            </Suspense>
          </ErrorBoundary>
        </Welcome>
      )}
      <TipLayer />
    </>
  );
}

// Sin acceso a la API se dice qué falta, en lugar de quedarse cargando.
const Blocked = ({ status }: { status: number }) => (
  <Screen
    alert
    icon={status === 503 ? 'lock' : 'warn'}
    title={status === 503 ? 'Falta activar Argoz' : 'No se pudo conectar con Argoz'}
    text={
      status === 503
        ? 'Quien realizó la instalación debe crear su enlace con «npm run access». Ábralo para configurar su cuenta de propietario.'
        : 'Vuelva a intentarlo en un momento.'
    }
  >
    <Go onClick={() => location.reload()}>Reintentar</Go>
  </Screen>
);
