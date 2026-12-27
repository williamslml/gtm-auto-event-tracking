import { lazy, Suspense } from 'react';
import { ErrorBoundary } from '../../components/ErrorBoundary.tsx';
import { Card, Muted, PageHead } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { AiCards } from './AiCards.tsx';
import { AppCard } from './AppCard.tsx';
import { ExportCard } from './ExportCard.tsx';
import { HookCard } from './HookCard.tsx';
import { InstallCard } from './InstallCard.tsx';
import { ApprovalCard, ConsentCard, DuplicatesCard, FramesCard } from './SiteCards.tsx';
import { useConfig } from './useConfig.ts';

const Devices = lazy(() => import('../access/Devices.tsx'));

export function SettingsView() {
  const { owner, signedIn } = usePanel(),
    settings = useConfig();
  return (
    <div className="page">
      <PageHead title="Ajustes" />
      {owner && <AiCards />}
      <InstallCard {...settings} />
      {signedIn && <AppCard />}
      {signedIn && (
        <Card title="Acceso" tip="Los dispositivos con los que entras. Ninguna contraseña: cada uno guarda su propia llave.">
          <div id="accessCard">
            <ErrorBoundary>
              <Suspense fallback={<Muted>Cargando…</Muted>}>
                <Devices />
              </Suspense>
            </ErrorBoundary>
          </div>
        </Card>
      )}
      <ExportCard />
      <HookCard />
      <DuplicatesCard {...settings} />
      <FramesCard {...settings} />
      <ConsentCard {...settings} />
      <ApprovalCard {...settings} />
    </div>
  );
}
