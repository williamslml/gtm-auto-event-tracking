// Knowledge: los eventos que Argoz puede usar.
import { Icon } from '../../components/Icon.tsx';
import { Badge, Empty, Options, PageHead, Tabs } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';

const GROUPS = [
  ['ecommerce', 'Ecommerce'],
  ['ga4', 'GA4'],
  ['custom', 'Interacciones'],
  ['saas', 'SaaS'],
  ['additional', 'Otros'],
  ['argoz', 'Lectura'],
  ['site', 'Personalizados']
] as const;
const groupName = (id: string): string => GROUPS.find(([g]) => g === id)?.[1] ?? id;

export function KnowledgeView() {
  const { ui, setUi } = usePanel(),
    { items, catalog } = useSite();
  // Los que este sitio ya usa, pendientes o activos.
  const used = new Set(
      items.filter(i => ['proposed', 'approved', 'healed'].includes(i.status) && catalog.events.has(i.event)).map(i => i.event)
    ),
    tab = used.size ? ui.knowledge : 'all',
    query = ui.query.toLowerCase(),
    present = new Set([...catalog.events.values()].map(e => e.group));
  const list = [...catalog.events].filter(
    ([name, e]) =>
      (tab === 'all' || used.has(name)) && (ui.group === 'all' || e.group === ui.group) && `${name} ${e.desc}`.toLowerCase().includes(query)
  );
  return (
    <div className="page">
      <PageHead title="Knowledge" tip="Eventos y parámetros que Argoz puede usar en cualquier sitio. Lo que no esté aquí no se mide." />
      <div className="cat-bar">
        <Tabs
          kind="ltabs"
          list={[
            { id: 'used', label: 'En uso', count: used.size },
            { id: 'all', label: 'Todos', count: catalog.events.size }
          ]}
          value={tab}
          onPick={knowledge => setUi(() => ({ knowledge }))}
        />
        <select className="input" aria-label="Grupo" value={ui.group} onChange={e => setUi(() => ({ group: e.target.value }))}>
          <Options list={[['all', 'Todos los grupos'], ...GROUPS.filter(([g]) => present.has(g))]} />
        </select>
        <div className="search">
          <Icon name="search" />
          <input
            className="input"
            placeholder="Buscar"
            aria-label="Buscar"
            value={ui.query}
            onChange={e => setUi(() => ({ query: e.target.value }))}
          />
        </div>
      </div>
      <div id="catList">
        {list.length > 0 && (
          <div className="card">
            {list.map(([name, e]) => (
              <div key={name} className="cat-ev">
                <div className="m">
                  <b className="evn">{name}</b>
                  <div>{e.desc}</div>
                </div>
                {tab === 'all' && used.has(name) && <Badge tone="green">En uso</Badge>}
                {e.conversion && <Badge>Conversión</Badge>}
                <Badge>{groupName(e.group)}</Badge>
              </div>
            ))}
          </div>
        )}
        <div role="status">{!list.length && <Empty title="Sin resultados" />}</div>
      </div>
    </div>
  );
}
