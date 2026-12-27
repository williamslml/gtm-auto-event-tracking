// Cada lugar donde ocurre el evento, con su captura si la hay.
import { useEffect, useState } from 'react';
import type { Decision, Item } from '../../api/site.ts';
import { usePanel, type Filter } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';
import { Dot } from '../../components/ui.tsx';
import { ItemBadge } from './badges.tsx';
import { isOff, isOn, isReady, type Group } from './groups.ts';
import { elementLabel, pathOf, statusLabel } from './labels.ts';
import type { Decisions } from './useDecisions.tsx';
import { useVisit, visitNote } from './visit.tsx';

export const Places = ({ group, tab, decisions }: { group: Group; tab: Filter; decisions: Decisions }) => (
  <div className="locs">
    {group.all.map(i => (
      <Place key={i.fp} item={i} single={group.all.length === 1} decide={status => decisions.one(group, i.fp, status, tab)} />
    ))}
  </div>
);

interface PlaceProps {
  item: Item;
  single: boolean; // con una sola ubicación basta con las acciones del evento
  decide: (status: Decision) => void;
}
function Place({ item: i, single, decide }: PlaceProps) {
  const site = useSite(),
    { canEdit } = usePanel(),
    [status, tone] = statusLabel(i.status),
    label = elementLabel(i);
  return (
    <div className="loc">
      {site.captured.has(i.fp) && <Capture fp={i.fp} label={`Captura de ${label || 'la página'}`} />}
      <div className="loc-m">
        <div className="loc-t">
          <Dot tone={tone} />
          <span className="mono">{pathOf(i)}</span>
          <ItemBadge item={i} site={site} />
        </div>
        <div className="loc-s">{`${label || 'Vista de la página'} · ${status}`}</div>
      </div>
      <div className="loc-a">
        {canEdit && !single && (
          <>
            {i.status === 'proposed' && isReady(i, site.catalog) && (
              <>
                <button className="btn sm" onClick={() => decide('approved')}>
                  Aprobar
                </button>
                <button className="btn sm ghost" onClick={() => decide('rejected')}>
                  Descartar
                </button>
              </>
            )}
            {isOn(i) && (
              <button className="btn sm ghost" onClick={() => decide('rejected')}>
                Desactivar
              </button>
            )}
            {isOff(i) && (
              <button className="btn sm ghost" onClick={() => decide('pending')}>
                Restaurar
              </button>
            )}
          </>
        )}
        <Visit item={i} />
      </div>
    </div>
  );
}

function Visit({ item }: { item: Item }) {
  const { health, items } = useSite(),
    visit = useVisit();
  return health.origin ? (
    <button className="btn ghost sm" data-tip={visitNote(item, items)} onClick={() => visit(item)}>
      Ver ↗
    </button>
  ) : (
    <span tabIndex={0} data-tip="Aún no se conoce la dirección del sitio: aparecerá cuando el script envíe datos">
      <button className="btn ghost sm" disabled>
        Ver ↗
      </button>
    </span>
  );
}

function Capture({ fp, label }: { fp: string; label: string }) {
  const { api } = useSite(),
    [src, setSrc] = useState<string>();
  useEffect(() => {
    const stop = new AbortController();
    let url = '';
    api.capture(fp, stop.signal).then(
      image => {
        if (!image || stop.signal.aborted) return;
        url = URL.createObjectURL(image);
        setSrc(url);
      },
      () => {} // sin la imagen se lee su descripción
    );
    return () => {
      stop.abort();
      URL.revokeObjectURL(url);
    };
  }, [api, fp]);
  return <img className="cap" src={src} alt={label} />;
}
