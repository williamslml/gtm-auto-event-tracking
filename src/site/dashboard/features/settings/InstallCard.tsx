// Instalar el script en el sitio, y desde qué dominios llegan señales.
import { ago } from '../../components/format.ts';
import { Card, CopyLine, Dot, Switch, Tabs, Tip } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';
import type { ConfigState } from './useConfig.ts';

export const scriptLine = (site: string): string => `<script src="${location.origin}/argoz.js" data-site="${site}" async></script>`;

export function InstallCard(settings: ConfigState) {
  const { ui, setUi } = usePanel(),
    { id, health } = useSite(),
    { last, origin } = health,
    live = !!last && Date.now() - last < 864e5;
  return (
    <Card title="Instalación" tip="Se instala una sola vez. Para probarlo, abra su sitio con ?argoz_debug=1 y verá lo que Argoz detecta.">
      <dl className="meta first">
        <dt>Estado</dt>
        <dd>
          <Dot tone={live ? 'green' : last ? 'amber' : ''} />
          {live ? 'Activo' : last ? 'Inactivo' : 'Sin instalar'}
        </dd>
        {last && (
          <>
            <dt>Última señal</dt>
            <dd>{ago(last)}</dd>
          </>
        )}
        {origin && (
          <>
            <dt>Sitio</dt>
            <dd>{origin}</dd>
          </>
        )}
      </dl>
      {health.origins.length > 0 && <Domains {...settings} />}
      <Tabs
        kind="tabs2"
        list={[
          { id: 'gtm', label: 'Google Tag Manager' },
          { id: 'code', label: 'Código' }
        ]}
        value={ui.install}
        onPick={install => setUi(() => ({ install }))}
      />
      {ui.install === 'gtm' ? (
        <ol className="steps">
          <li>
            Cree una etiqueta <b>HTML personalizado</b>.
          </li>
          <li>Pegue el script:</li>
        </ol>
      ) : (
        <ol className="steps">
          <li>
            Pegue el script antes de <span className="mono">{'</head>'}</span> en todas las páginas:
          </li>
        </ol>
      )}
      <CopyLine text={scriptLine(id)} copied="Script copiado" />
      {ui.install === 'gtm' && (
        <ol className="steps after" start={3}>
          <li>
            Activador: <b>All Pages</b>. Publique.
          </li>
        </ol>
      )}
    </Card>
  );
}

function Domains({ config, save }: ConfigState) {
  const { canEdit } = usePanel(),
    { health } = useSite(),
    tests = config.test_origins;
  return (
    <>
      <div className="lbl">
        Dominios
        <Tip text="Dominios desde los que llegan señales. Marque como pruebas los de staging o preview: no se usarán para clasificar ni para la salud. Para que sus propias visitas no cuenten, abra su sitio una vez con ?argoz_internal=1 (y ?argoz_internal=0 para volver)." />
      </div>
      <div className="locs before">
        {health.origins.map(({ origin, last }) => (
          <div key={origin} className="loc">
            <div className="loc-m">
              <div className="loc-t">
                <span className="mono">{origin}</span>
              </div>
              <div className="loc-s">{`Última señal ${ago(last)}`}</div>
            </div>
            <div className="set-row small">
              <label htmlFor={'test-' + origin} className="muted">
                Pruebas
              </label>
              <Switch
                id={'test-' + origin}
                label={`${origin} es un dominio de pruebas`}
                checked={tests.includes(origin)}
                disabled={!canEdit}
                onChange={on =>
                  save(
                    { test_origins: on ? [...tests, origin] : tests.filter(o => o !== origin) },
                    on ? 'Marcado como dominio de pruebas' : 'Ya no es dominio de pruebas'
                  )
                }
              />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
