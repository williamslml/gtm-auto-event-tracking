import { lazy, Suspense, useEffect, useState } from 'react';
import { ApiError, createClient, type Client } from './api/client.ts';
import { accessState, listSites, type Access, type SiteRef } from './api/install.ts';
import type { Role } from '../../shared/roles.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Frame } from './components/Frame.tsx';
import { TipLayer } from './components/TipLayer.tsx';
import { Empty, Failure, Loading } from './components/ui.tsx';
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
        <Frame busy={phase.at === 'loading'}>
          <ErrorBoundary>
            <Suspense fallback={<Loading />}>
              {phase.at === 'loading' && <Loading />}
              {phase.at === 'blocked' && <Blocked status={phase.status} />}
              {phase.at === 'none' && (
                <Empty tall title="Aún no tienes proyectos">
                  <p>Pide a quien te invitó que te asigne uno.</p>
                </Empty>
              )}
              {phase.at === 'entry' && <Entry client={phase.client} access={phase.access} links={phase.expired ? null : links} />}
            </Suspense>
          </ErrorBoundary>
        </Frame>
      )}
      <TipLayer />
    </>
  );
}

// Sin acceso a la API se dice qué falta, en lugar de quedarse cargando.
const Blocked = ({ status }: { status: number }) =>
  status === 503 ? (
    <Failure
      title="Falta activar Argoz"
      text="Quien lo instaló tiene que crear tu enlace con «npm run access». Ábrelo para quedar como propietario."
      onRetry={() => location.reload()}
    />
  ) : (
    <Failure title="No se pudo conectar con Argoz" text="Vuelve a intentarlo en un momento." onRetry={() => location.reload()} />
  );
