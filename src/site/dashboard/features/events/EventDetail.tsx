// Un evento: qué mide, dónde ocurre, qué datos envía y qué se puede hacer con él.
import type { Item } from '../../api/site.ts';
import { plural } from '../../components/format.ts';
import { Callout, Dot, EventName, Muted, Tabs, Tip } from '../../components/ui.tsx';
import { usePanel, type Filter } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';
import { conflictOf, gapsOf, groupHealth, hasDoubt, isOn, isReady, type Group } from './groups.ts';
import { cleanReason, descriptionOf, HEALTH, originOf, paramList, paramName, titleOf } from './labels.ts';
import { Places } from './Places.tsx';
import { paramsIn, simulate, UNKNOWN } from './simulate.ts';
import type { Decisions } from './useDecisions.tsx';
import { ValueText } from './ValueText.tsx';

interface Props {
  group: Group;
  tab: Filter;
  decisions: Decisions;
  onBack: () => void;
}
export function EventDetail({ group: g, tab, decisions, onBack }: Props) {
  const site = useSite(),
    { canEdit } = usePanel(),
    { rep } = g,
    { memory, missing } = gapsOf(rep, site.catalog),
    doubt = g.proposed.find(hasDoubt) || g.on.find(hasDoubt);
  return (
    <>
      <div className="d-top">
        <button className="back" onClick={onBack}>
          ← Eventos
        </button>
        <div className="d-head">
          <div className="d-title">
            <h2 className={rep.event ? 'evn' : ''}>{titleOf(rep)}</h2>
            {rep.reason && <Tip text={'Motivo: ' + cleanReason(rep.reason)} />}
          </div>
          <span className="grow" />
          <div className="acts">{canEdit && rep.event && <Actions group={g} tab={tab} decisions={decisions} />}</div>
        </div>
        <p className="d-desc">{descriptionOf(site.catalog, rep.event) || (rep.event ? '' : 'En análisis.')}</p>
        <Summary group={g} />
      </div>
      <div className="detail-in">
        {missing.length > 0 && (
          <Callout kind="problem" title="Incompleto" text={`No se enviará: falta ${missing.join(', ')}, un dato obligatorio de GA4.`} />
        )}
        {doubt?.review && (
          <Callout
            kind="action"
            title="Decisión"
            text={cleanReason(doubt.review.reason) || 'La IA propuso dos eventos distintos para esta acción. Elija cuál usar.'}
          >
            {canEdit && <Answers item={doubt} group={g} tab={tab} decisions={decisions} />}
          </Callout>
        )}
        <div className="lbl">
          Ubicaciones
          <Tip text="Cada ubicación lee los datos desde su propio lugar. Si una nueva lee lo mismo, se suma sola al evento activo." />
        </div>
        <Places group={g} tab={tab} decisions={decisions} />
        {rep.event && <Values item={rep} memory={memory} />}
      </div>
    </>
  );
}

// Lo que se puede hacer con todo el evento.
function Actions({ group: g, tab, decisions }: Omit<Props, 'onBack'>) {
  const { catalog } = useSite(),
    ready = g.proposed.filter(i => isReady(i, catalog)).length;
  if (g.proposed.length) {
    const some = ready < g.proposed.length || g.on.length > 0;
    return (
      <>
        {ready ? (
          <button className="btn primary" onClick={() => decisions.group(g, 'approve', tab)}>
            {some ? 'Aprobar ' + (ready === 1 ? 'ubicación' : `${ready} ubicaciones`) : 'Aprobar'}
          </button>
        ) : (
          <span tabIndex={0} data-tip="Resuelva las dudas o lo que falta antes de aprobar">
            <button className="btn primary" disabled>
              Aprobar
            </button>
          </span>
        )}
        <button className="btn" onClick={() => decisions.group(g, 'reject', tab)}>
          Descartar
        </button>
      </>
    );
  }
  if (g.on.length)
    return (
      <button className="btn" onClick={() => decisions.group(g, 'off', tab)}>
        Desactivar
      </button>
    );
  return g.off.length ? (
    <button className="btn" onClick={() => decisions.group(g, 'restore', tab)}>
      Restaurar
    </button>
  ) : null;
}

// Las dos respuestas posibles a una duda.
function Answers({ item: i, group, tab, decisions }: { item: Item } & Omit<Props, 'onBack'>) {
  if (!i.review) return null;
  const { review } = i,
    active = isOn(i),
    same = review.event === i.event;
  const answer = (use: 'current' | 'alternative', { event, params }: Pick<Item, 'event' | 'params'>) => {
    const first = use === 'current';
    return (
      <button
        className={active === first ? 'btn' : 'btn primary'}
        data-tip={paramList(params)}
        onClick={() => decisions.choose(group, i.fp, use, tab)}
      >
        {active ? (
          first ? (
            'Mantener la actual'
          ) : (
            'Usar la nueva'
          )
        ) : same ? (
          `${first ? 'Opción A' : 'Opción B'} · ${paramList(params)}`
        ) : (
          <>
            Usar <EventName>{event}</EventName>
          </>
        )}
      </button>
    );
  };
  return (
    <>
      {answer('current', i)}
      {review.event === 'ignore' ? (
        <button className="btn" onClick={() => decisions.one(group, i.fp, 'ignored', tab)}>
          No medir
        </button>
      ) : (
        answer('alternative', review)
      )}
    </>
  );
}

function Summary({ group: g }: { group: Group }) {
  const { catalog, states, health: signals } = useSite(),
    { rep } = g,
    health = groupHealth(g, states),
    conflict = conflictOf(g, signals);
  const status = g.on.length
    ? (['Activo', 'green'] as const)
    : g.proposed.length
      ? (['Pendiente', 'amber'] as const)
      : g.off.length
        ? (['Descartado', ''] as const)
        : (['En análisis', ''] as const);
  const more =
    g.on.length && g.proposed.length ? ` · ${plural(g.proposed.length, 'ubicación nueva', 'ubicaciones nuevas')} por revisar` : '';
  return (
    <dl className="meta">
      <dt>Estado</dt>
      <dd>
        <Dot tone={status[1]} />
        {status[0] + more}
      </dd>
      {catalog.events.get(rep.event)?.conversion && (
        <>
          <dt>Tipo</dt>
          <dd>
            <span
              className="u"
              tabIndex={0}
              data-tip={`Objetivo en GA4. ${
                !rep.confirm
                  ? ''
                  : rep.confirm.from
                    ? 'Solo cuenta si el visitante llega tras una acción.'
                    : 'Solo cuenta si el envío se confirma.'
              }`}
            >
              Conversión
            </span>
          </dd>
        </>
      )}
      {health && (
        <>
          <dt>Salud</dt>
          <dd>
            <Dot tone={HEALTH[health.state][1]} />
            {`${HEALTH[health.state][0]} · `}
            <Muted>{health.reason}</Muted>
          </dd>
        </>
      )}
      <dt>Ubicaciones</dt>
      <dd>{g.all.length}</dd>
      {conflict && (
        <>
          <dt>Conflicto</dt>
          <dd>
            <span>
              Su sitio ya envía <EventName>{rep.out}</EventName>
              {conflict.same ? ' con los mismos parámetros' : ' con otros parámetros'}
            </span>
          </dd>
        </>
      )}
    </dl>
  );
}

// Lo que envía: parámetro a parámetro, o el mensaje completo tal como lo recibe GTM.
function Values({ item, memory }: { item: Item; memory: string[] }) {
  const { ui, setUi } = usePanel(),
    message = simulate(item, useSite()),
    data = paramsIn(message),
    params = Object.entries(item.params);
  return (
    <>
      <Tabs
        kind="tabs2"
        list={[
          { id: 'plain', label: 'Parámetros' },
          { id: 'dl', label: 'dataLayer', tip: 'Cómo lo recibe GTM' }
        ]}
        value={ui.data}
        onPick={view => {
          localStorage.setItem('argoz_dataview', view);
          setUi(() => ({ data: view }));
        }}
      >
        <span className="grow" />
        {memory.length > 0 && <Tip text={`${memory.join(', ')}: se completan con pasos anteriores (por ejemplo, al añadir al carrito).`} />}
        {ui.data === 'dl' && <Tip text="Valores de ejemplo con datos vistos en su sitio." />}
      </Tabs>
      {ui.data === 'dl' ? (
        <pre className="dlj" tabIndex={0} aria-label="Mensaje del dataLayer">
          {JSON.stringify(message, (_, v: unknown) => (v === UNKNOWN ? '(se lee al disparar)' : v), 2)}
        </pre>
      ) : params.length ? (
        <div className="kv3">
          <div className="kh">
            <span>Parámetro</span>
            <span>Ejemplo</span>
            <span>Origen</span>
          </div>
          {params.map(([name, source]) => (
            <div key={name}>
              <div className="k">
                <span className="evn u" tabIndex={0} data-tip={paramName(name)}>
                  {name}
                </span>
              </div>
              <div className="x">
                <ValueText value={data[name]} />
              </div>
              <div className="v">{originOf(source)}</div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted small">Sin parámetros.</p>
      )}
    </>
  );
}
