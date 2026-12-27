// Eventos: la lista, por pestañas, y el detalle del elegido.
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef } from 'react';
import { plural } from '../../components/format.ts';
import { Empty, Notice, Tabs, Tip } from '../../components/ui.tsx';
import { usePanel, type Filter } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';
import { GroupBadge } from './badges.tsx';
import { EventDetail } from './EventDetail.tsx';
import { countTabs, groupHealth, groupItems, isReady, listTab, type Group } from './groups.ts';
import { pathOf, titleOf, whereOf } from './labels.ts';
import { Onboarding } from './Onboarding.tsx';
import { useDecisions } from './useDecisions.tsx';

export function EventsActions() {
  const { canEdit } = usePanel(),
    { all } = useDecisions();
  return canEdit ? (
    <button className="btn" onClick={all}>
      Aprobar todos
    </button>
  ) : null;
}
export const EventsView = () => (useSite().items.length ? <EventsBoard /> : <Onboarding />);

const isPhone = (): boolean => matchMedia('(max-width:767px)').matches;

function EventsBoard() {
  const { ui, setUi } = usePanel(),
    site = useSite(),
    decisions = useDecisions(),
    board = useRef<HTMLDivElement>(null),
    detail = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupItems(site.items), [site.items]),
    count = countTabs(groups),
    tab: Filter = ui.filter === 'review' && !count.review && count.active ? 'active' : ui.filter,
    list = listTab(groups, tab),
    at = Math.max(
      0,
      list.findIndex(g => g.key === ui.picked)
    ),
    group = list[at],
    picked = group?.key ?? null,
    showDetail = ui.detail && !!picked;
  // Lo que se muestra es lo elegido: así no salta cuando la lista cambia. Antes de que se vea (como el teclado, abajo): si no, una tecla
  // pulsada nada más aparecer la lista se perdería.
  useLayoutEffect(() => setUi(() => ({ filter: tab, picked })), [tab, picked, setUi]);
  useEffect(() => void detail.current?.scrollTo(0, 0), [picked]); // Chrome devuelve aquí una promesa: React la tomaría por una limpieza

  // En el móvil la lista y el detalle se turnan: el foco va con lo que se ve.
  const pick = (g: Group): void => {
    setUi(() => ({ picked: g.key, detail: isPhone() }));
  };
  const shown = useRef(showDetail);
  useEffect(() => {
    if (shown.current === showDetail) return;
    shown.current = showDetail;
    const row = board.current?.querySelector<HTMLElement>(showDetail ? '.back' : '.it.on');
    row?.focus({ preventScroll: true });
    if (!showDetail) row?.scrollIntoView({ block: 'nearest' });
  }, [showDetail]);

  // Atajos para quien revisa muchos: ↑/↓ o J/K, A aprobar, D descartar. Las letras, solo con el foco en la lista o el detalle: así una tecla
  // rozada o un dictado en otra parte no decide nada.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal')) return;
    if (e.target instanceof Element && e.target.matches('input,textarea,select')) return;
    const letters = !!board.current?.contains(document.activeElement);
    if (!letters && !e.key.startsWith('Arrow')) return;
    const move = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[e.key],
      next = move && list[at + move];
    if (move) e.preventDefault();
    if (next) {
      pick(next);
      board.current?.querySelector(`[data-k="${CSS.escape(next.key)}"]`)?.scrollIntoView({ block: 'nearest' });
    }
    if (e.repeat || !group?.rep.event || !group.proposed.length) return;
    if (/^a$/i.test(e.key) && group.proposed.some(i => isReady(i, site.catalog))) decisions.group(group, 'approve', tab);
    if (/^d$/i.test(e.key)) decisions.group(group, 'reject', tab);
  });
  useLayoutEffect(() => {
    const listener = (e: KeyboardEvent): void => onKey(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  const tabs: { id: Filter; label: string; count: number }[] = [
    { id: 'review', label: 'Pendientes', count: count.review },
    { id: 'active', label: 'Activos', count: count.active }
  ];
  if (count.discarded || tab === 'discarded') tabs.push({ id: 'discarded', label: 'Descartados', count: count.discarded });
  return (
    <div className={showDetail ? 'split show-detail' : 'split'} ref={board} tabIndex={-1}>
      <div className="list">
        <div className="list-tools">
          <Tabs kind="ltabs" list={tabs} value={tab} onPick={filter => setUi(() => ({ filter, detail: false }))}>
            <span className="grow" />
            <Tip text="Atajos: ↑ ↓ para moverte, A para aprobar, D para descartar." />
          </Tabs>
          <Warning groups={groups} tab={tab} />
        </div>
        <div className="list-body" id="lb">
          {list.map(g => (
            <button
              key={g.key}
              className={g.key === picked ? 'it on' : 'it'}
              aria-current={g.key === picked ? 'true' : undefined}
              data-k={g.key}
              onClick={() => pick(g)}
            >
              <span className={`dot ${g.on.length ? 'green' : g.proposed.length ? 'amber' : ''}`} />
              <div className="it-m">
                <div className={g.rep.event ? 'it-t evn' : 'it-t'}>{titleOf(g.rep)}</div>
                <div className="it-s">{placesOf(g)}</div>
              </div>
              <GroupBadge group={g} tab={tab} site={site} />
            </button>
          ))}
          {!list.length && <NoEvents tab={tab} />}
        </div>
      </div>
      <div className="detail" id="det" ref={detail}>
        {group ? (
          <EventDetail key={group.key} group={group} tab={tab} decisions={decisions} onBack={() => setUi(() => ({ detail: false }))} />
        ) : (
          <Empty tall title="Selecciona un evento">
            Verás qué mide y qué datos envía.
          </Empty>
        )}
      </div>
    </div>
  );
}

function placesOf(g: Group): string {
  if (g.all.length === 1) return whereOf(g.rep);
  const paths = [...new Set(g.all.map(pathOf))];
  return `${g.all.length} ubicaciones · ${paths.slice(0, 2).join(', ')}${paths.length > 2 ? '…' : ''}`;
}
function NoEvents({ tab }: { tab: Filter }) {
  switch (tab) {
    case 'review':
      return <Empty title="Sin pendientes">Los nuevos aparecerán aquí.</Empty>;
    case 'active':
      return <Empty title="Sin eventos activos">Aprueba eventos pendientes.</Empty>;
    case 'discarded':
      return <Empty title="Sin descartados" />;
  }
}

// Un solo aviso sobre la lista: el que más importa ahora.
function Warning({ groups, tab }: { groups: Group[]; tab: Filter }) {
  const { ai, go, setUi } = usePanel(),
    { states, health } = useSite(),
    failing = groups.filter(g => (groupHealth(g, states)?.state ?? 'ok') !== 'ok').length;
  if (states.redesign)
    return <Notice kind="info" text="Posible rediseño" why={`${states.redesign} eventos dejaron de aparecer. Argoz los recupera solo.`} />;
  if (!ai.chat.connected && !ai.key.active)
    return (
      <Notice kind="action" text="Sin IA conectada" why="Argoz no analizará acciones nuevas.">
        <button onClick={() => go('settings')}>Conectar</button>
      </Notice>
    );
  if (health.full)
    return (
      <Notice
        kind="info"
        text="Límite de hoy alcanzado"
        why="Argoz dejó de guardar señales nuevas hasta mañana. Los eventos activos siguen funcionando."
      />
    );
  if (health.error) return <Notice kind="problem" text="Falló el último análisis" why="Se reintentará solo." />;
  return failing ? (
    <Notice
      kind="problem"
      text={plural(failing, 'evento con problemas', 'eventos con problemas')}
      why="Eventos activos que no se están enviando bien."
    >
      {tab !== 'active' && <button onClick={() => setUi(() => ({ filter: 'active' }))}>Ver</button>}
    </Notice>
  ) : null;
}
