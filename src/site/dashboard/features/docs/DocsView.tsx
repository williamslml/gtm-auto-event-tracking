// Catálogo: qué eventos están activos, dónde se disparan, qué valores envían y qué cambió.
import { useEffect, useState } from 'react';
import type { Change } from '../../api/site.ts';
import { download } from '../../components/download.ts';
import { plural, shortDate } from '../../components/format.ts';
import { toast } from '../../components/toast.ts';
import { Badge, Card, Empty, EventName, Muted, PageHead } from '../../components/ui.tsx';
import { useSite, type Site } from '../../hooks/site.ts';
import { ConflictBadge } from '../events/badges.tsx';
import { conflictOf, type Group } from '../events/groups.ts';
import { descriptionOf } from '../events/labels.ts';
import { isEcommerce } from '../events/simulate.ts';
import { pathsOf, planCsv, planGroups, planMarkdown, planRows, triggersOf, valuesText } from './plan.ts';

export function DocsActions() {
  const site = useSite();
  const save = (format: 'md' | 'csv') => () => {
    if (!planGroups(site.items).length) return toast('No hay eventos activos para exportar', true);
    if (format === 'md') download(`plan-${site.id}.md`, planMarkdown(site.id, site), 'text/markdown');
    else download(`plan-${site.id}.csv`, planCsv(site), 'text/csv');
    toast('Archivo descargado');
  };
  return (
    <>
      <button className="btn" data-tip="Para compartir o pegar en un documento" onClick={save('md')}>
        Exportar Markdown
      </button>
      <button className="btn" data-tip="Para abrir en una hoja de cálculo" onClick={save('csv')}>
        Exportar CSV
      </button>
    </>
  );
}

export function DocsView() {
  const site = useSite(),
    groups = planGroups(site.items);
  return (
    <div className="page">
      <PageHead
        title="Catálogo"
        tip="El plan de medición de este sitio: qué eventos están activos, dónde se disparan y qué valores envían. Se actualiza solo."
      />
      {groups.map(g => (
        <PlanCard key={g.key} group={g} site={site} />
      ))}
      {!groups.length && (
        <Empty title="Aún no hay eventos activos">Aprueba eventos en Eventos y aparecerán aquí documentados.</Empty>
      )}
      <Card title="Historial" tip="Qué se añadió o cambió en el plan y cuándo.">
        <div id="chg">
          <Changes />
        </div>
      </Card>
    </div>
  );
}

function PlanCard({ group: g, site }: { group: Group; site: Site }) {
  const { rep } = g,
    conflict = conflictOf(g, site.health),
    rows = planRows(g, site);
  return (
    <div className="card doc">
      <div className="doc-h">
        <EventName>{rep.out}</EventName>
        {conflict && <ConflictBadge conflict={conflict} policy={site.config.duplicate_policy} />}
        <Badge>
          {site.catalog.events.get(rep.event)?.conversion ? 'Conversión' : isEcommerce(rep.event, site) ? 'Ecommerce' : 'Interacción'}
        </Badge>
        <span className="grow" />
        <span className="muted small">{plural(g.on.length, 'ubicación', 'ubicaciones')}</span>
      </div>
      <div className="doc-m">
        <span>{descriptionOf(site.catalog, rep.event)}</span>
        <span>
          <b>Dispara:</b> {`${triggersOf(g).join(', ')}${rep.confirm ? ' · solo si se confirma' : ''}`}
        </span>
        <span>
          <b>Dónde:</b> <span className="mono">{pathsOf(g).join('  ')}</span>
        </span>
      </div>
      <div className="doc-t">
        {rows.map(r => (
          <div key={r.name}>
            <EventName>{r.name}</EventName>
            <span className="vals">{valuesText(r)}</span>
            <span className="kind" data-tip={r.note || undefined} tabIndex={r.note ? 0 : undefined}>
              {r.kind + (r.kind === 'dinámico' && r.note ? ' · ' + r.note.toLowerCase() : '')}
            </span>
          </div>
        ))}
        {!rows.length && (
          <div>
            <Muted>Sin parámetros</Muted>
          </div>
        )}
      </div>
    </div>
  );
}

function Changes() {
  const { api } = useSite(),
    [turn, setTurn] = useState(0),
    [changes, setChanges] = useState<Change[] | 'failed' | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    const show = (next: Change[] | 'failed'): void => {
      if (!stop.signal.aborted) setChanges(next);
    };
    api.changes(stop.signal).then(show, () => show('failed'));
    return () => stop.abort();
  }, [api, turn]);
  if (!changes) return <Muted>Cargando…</Muted>;
  if (changes === 'failed')
    return (
      <div className="set-row" role="alert">
        <Muted>No se pudo cargar el historial.</Muted>
        <button className="btn sm" onClick={() => {
          setChanges(null);
          setTurn(turn + 1);
        }}>
          Reintentar
        </button>
      </div>
    );
  if (!changes.length) return <Muted>Sin cambios registrados todavía.</Muted>;
  return (
    <div className="chg">
      {changes.slice(0, 20).map((c, k) => (
        <div key={k}>
          <Muted>{shortDate(c.t)}</Muted>
          <span>
            {c.event && (
              <>
                <EventName>{c.event}</EventName>
                {' · '}
              </>
            )}
            {c.action.charAt(0).toUpperCase() + c.action.slice(1)}
            {c.detail && <Muted>{` · ${c.detail}`}</Muted>}
            {c.by && <Muted>{` · ${c.by}`}</Muted>}
          </span>
        </div>
      ))}
    </div>
  );
}
