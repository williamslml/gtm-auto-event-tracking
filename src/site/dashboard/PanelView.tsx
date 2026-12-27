// El panel, una vez dentro: menú, selector de sitio y la vista elegida con los datos de ese sitio.
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { messageOf } from '../../shared/guards.ts';
import type { Role } from '../../shared/roles.ts';
import type { Client } from './api/client.ts';
import { aiApi, HIDDEN_AI, listSites, NO_AI, type Ai, type SiteRef } from './api/install.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Frame } from './components/Frame.tsx';
import { Icon } from './components/Icon.tsx';
import { toast } from './components/toast.ts';
import { Dot, Failure, Loading, type Tone } from './components/ui.tsx';
import { DocsActions, DocsView } from './features/docs/DocsView.tsx';
import { EventsActions, EventsView } from './features/events/EventsView.tsx';
import { countTabs, groupItems } from './features/events/groups.ts';
import { KnowledgeView } from './features/knowledge/KnowledgeView.tsx';
import { PagesView } from './features/pages/PagesView.tsx';
import { SettingsView } from './features/settings/SettingsView.tsx';
import { GUIDE_STEPS, PanelContext, VIEWS, type GuideStep, type Panel, type Ui, type View } from './hooks/panel.ts';
import { SiteContext, useSiteData } from './hooks/site.ts';

// Solo para el propietario, y solo cuando la abre.
const TeamView = lazy(() => import('./features/team/TeamView.tsx'));
// Solo la primera vez.
const Guide = lazy(() => import('./features/guide/Guide.tsx'));

const viewOf = (hash: string, views: readonly { id: View }[]): View => views.find(v => '#' + v.id === hash)?.id ?? 'events';
const savedSite = (sites: SiteRef[]): string => {
  const wanted = new URLSearchParams(location.search).get('site') || localStorage.getItem('argoz_site');
  return sites.find(s => s.id === wanted)?.id ?? sites[0]?.id ?? 'demo';
};
// Los primeros pasos siguen donde se dejaron, y no vuelven a salir solos cuando se terminan o se dejan para después.
const savedGuide = (): GuideStep | 'done' | null => {
  const saved = localStorage.getItem('argoz_guide');
  return saved === 'done' ? saved : (GUIDE_STEPS.find(s => s === saved) ?? null);
};
const FIRST_UI = (): Ui => ({
  filter: 'review',
  picked: null,
  detail: false,
  data: localStorage.getItem('argoz_dataview') === 'dl' ? 'dl' : 'plain',
  knowledge: 'used',
  group: 'all',
  query: '',
  install: 'gtm',
  connecting: false,
  key: { choice: '', trial: null, models: [] },
  visit: 0
});

interface Props {
  client: Client;
  role: Role | null; // null: sin sesión (demo, o en local sin clave), donde se puede todo
  first: SiteRef[];
  demo: boolean;
}
export function PanelView({ client, role, first, demo }: Props) {
  const owner = !role || role === 'owner',
    views = useMemo(() => VIEWS.filter(v => v.id !== 'team' || role === 'owner'), [role]);
  const [sites, setSites] = useState(first),
    [site, choose] = useState(() => savedSite(first)),
    [view, show] = useState(() => viewOf(location.hash, views)),
    [ui, change] = useState(FIRST_UI),
    [ai, setAi] = useState<Ai | null>(owner ? null : HIDDEN_AI),
    [busy, setBusy] = useState(false),
    [guided, setGuided] = useState(savedGuide),
    [dialog, setDialog] = useState<{ id: number; node: ReactNode } | null>(null);
  const working = useRef(false),
    dialogs = useRef(0),
    ais = useMemo(() => aiApi(client), [client]);
  const state = useSiteData(client, site);

  const setUi = useCallback((f: (now: Ui) => Partial<Ui>) => change(now => ({ ...now, ...f(now) })), []);
  const setSite = useCallback(
    (id: string) => {
      choose(id);
      setUi(now => ({ picked: null, detail: false, visit: now.visit + 1 }));
      localStorage.setItem('argoz_site', id);
    },
    [setUi]
  );
  const go = useCallback((next: View) => {
    show(next);
    document.getElementById('content')?.scrollTo(0, 0);
  }, []);
  const guide = useCallback((step: GuideStep | null) => {
    setGuided(step || 'done');
    localStorage.setItem('argoz_guide', step || 'done');
  }, []);
  // La dirección dice siempre qué se está viendo. Al abrir sin sitio en ella no se le añade.
  const [opened] = useState(site);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (site !== opened || query.has('site')) query.set('site', site);
    const search = query.toString().replace(/(^|&)demo=(&|$)/, '$1demo$2');
    history.replaceState(null, '', (search && '?' + search) + '#' + view);
  }, [site, view, opened]);

  const reloadAi = useCallback(async () => {
    if (owner) setAi(await ais.load());
  }, [ais, owner]);
  useEffect(() => void reloadAi(), [reloadAi]);
  // Si no llega, se queda la que hay: lo que se acaba de guardar ya está guardado.
  const reloadSites = useCallback(async () => {
    const found = await listSites(client).catch(() => null);
    if (found) setSites(found);
  }, [client]);

  const run = useCallback<Panel['run']>(async (work, failed) => {
    if (working.current) return toast('Un momento: aún se está guardando lo anterior');
    working.current = true;
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast(messageOf(e), true);
      await failed?.();
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, []);
  const openDialog = useCallback<Panel['openDialog']>(render => {
    const id = ++dialogs.current;
    setDialog({ id, node: render(() => setDialog(now => (now?.id === id ? null : now))) }); // cerrar una no cierra la que se abrió después
  }, []);

  const panel = useMemo<Panel>(
    () => ({
      client,
      signedIn: !!role,
      owner,
      canEdit: role !== 'viewer',
      sites,
      site,
      setSite,
      reloadSites,
      view,
      go,
      guide,
      ai: ai || NO_AI,
      aiApi: ais,
      reloadAi,
      ui,
      setUi,
      run,
      busy,
      openDialog
    }),
    [client, role, owner, sites, site, setSite, reloadSites, view, go, guide, ai, ais, reloadAi, ui, setUi, run, busy, openDialog]
  );

  const ready = state.status === 'ready' && !!ai,
    items = ready ? state.site.items : null,
    pending = useMemo(() => (items ? countTabs(groupItems(items)).review : 0), [items]);
  // Salen solos en una instalación recién activada: con su propietario dentro, un sitio como mucho y nada recibido. Se decide una vez:
  // guardar una clave que luego no funciona no salta el paso.
  const fresh = ready && role === 'owner' && sites.length <= 1 && !state.site.items.length && !state.site.health.last;
  if (!guided && fresh) setGuided(ai.chat.connected || ai.key.active ? 'install' : 'ai');
  const step = ready && guided !== 'done' ? guided : null;
  const name = sites.find(s => s.id === site)?.name ?? site;
  const picker = (id: string, className?: string) => (
    <select id={id} className={className} aria-label="Sitio" value={site} onChange={e => setSite(e.target.value)}>
      <SiteOptions sites={sites} />
    </select>
  );
  return (
    <PanelContext value={panel}>
      <SiteContext value={ready ? state.site : null}>
        {step ? (
          <Suspense fallback={<Loading />}>
            <Guide step={step} />
          </Suspense>
        ) : (
          <Frame
            busy={!ready && state.status !== 'failed'}
            working={busy}
            picker={
              <div className="picker">
                {picker('siteSel')}
                <Icon name="pick" />
              </div>
            }
            nav={views.map(({ id, label }) => (
              <button
                key={id}
                data-view={id}
                className={view === id ? 'on' : ''}
                aria-current={view === id ? 'page' : 'false'}
                onClick={() => go(id)}
              >
                <Icon name={id} />
                <span className="lb">{label}</span>
                {id === 'events' && pending > 0 && <span className="count">{pending}</span>}
              </button>
            ))}
            foot={
              <>
                {owner && <AiButton ai={ai} onClick={() => go('settings')} />}
                {demo && (
                  <div id="demoTag" className="demo">
                    <Dot tone="amber" />
                    Demo · sin guardar<a href="?">Salir</a>
                  </div>
                )}
              </>
            }
            crumb={
              <div className="crumb">
                <span className="site" id="crumbSite">
                  {name}
                </span>
                {picker('crumbSel', 'crumb-sel')}
                <span className="sep">/</span>
                <h1 id="title">{views.find(v => v.id === view)?.label}</h1>
              </div>
            }
            actions={ready && (view === 'docs' ? <DocsActions /> : view === 'events' && pending > 0 ? <EventsActions /> : null)}
            tabs={views.map(({ id, label }) => (
              <button
                key={id}
                data-view={id}
                className={view === id ? 'on' : ''}
                aria-current={view === id ? 'page' : 'false'}
                onClick={() => go(id)}
              >
                <span className="ti">
                  <Icon name={id} />
                  {id === 'events' && pending > 0 && <i />}
                </span>
                {label}
              </button>
            ))}
          >
            {/* Otro sitio u otra vista empieza de cero, también después de un fallo. */}
            <ErrorBoundary key={site + ' ' + view}>
              <Suspense fallback={<Loading />}>
                {view === 'team' ? (
                  <TeamView />
                ) : state.status === 'failed' ? (
                  <Failure title="No se pudo conectar con Argoz" text="Vuelve a intentarlo en un momento." onRetry={state.retry} />
                ) : ready ? (
                  <SiteView view={view} />
                ) : (
                  <Loading />
                )}
              </Suspense>
            </ErrorBoundary>
          </Frame>
        )}
        {dialog && <Fragment key={dialog.id}>{dialog.node}</Fragment>}
      </SiteContext>
    </PanelContext>
  );
}

function SiteView({ view }: { view: Exclude<View, 'team'> }) {
  switch (view) {
    case 'events':
      return <EventsView />;
    case 'docs':
      return <DocsView />;
    case 'pages':
      return <PagesView />;
    case 'catalog':
      return <KnowledgeView />;
    case 'settings':
      return <SettingsView />;
  }
}

// Los sitios, agrupados por cliente; los que no tienen, al final.
function SiteOptions({ sites }: { sites: SiteRef[] }) {
  const clients = [...new Set(sites.map(s => s.client))].sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b));
  return clients.map(client => {
    const options = sites
      .filter(s => s.client === client)
      .map(s => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ));
    return clients.length > 1 || client ? (
      <optgroup key={client} label={client || 'Sin asignar'}>
        {options}
      </optgroup>
    ) : (
      options
    );
  });
}

// Qué IA responde y cómo está. Lleva a Ajustes.
function AiButton({ ai, onClick }: { ai: Ai | null; onClick: () => void }) {
  const status = (): [name: string, text: string, tone: Tone] => {
    if (!ai) return ['ChatGPT', '…', ''];
    const { chat, key } = ai,
      paused = chat.paused > Date.now();
    if (key.active === 'key') return [key.name, key.model, 'green'];
    return [
      'ChatGPT',
      !chat.connected ? 'Desconectado' : paused ? 'En pausa' : 'Conectado' + (chat.model ? ' · ' + chat.model : ''),
      !chat.connected || !chat.plan ? '' : chat.error || paused ? 'amber' : 'green'
    ];
  };
  const [name, text, tone] = status();
  return (
    <button className="ai" onClick={onClick}>
      <span id="aiDot" className={`dot ${tone}`} />
      <span>
        <b id="aiName">{name}</b>
        <span className="s" id="aiTxt">
          {text}
        </span>
      </span>
    </button>
  );
}
