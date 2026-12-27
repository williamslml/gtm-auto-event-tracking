// Equipo: clientes, proyectos, personas e invitaciones. Solo para el propietario.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Role } from '../../../../shared/roles.ts';
import { teamApi, type LogEntry, type Person, type Project, type Team, type TeamClient } from '../../api/team.ts';
import { ago, plural, shortDate } from '../../components/format.ts';
import { toast } from '../../components/toast.ts';
import { Badge, Card, Failure, Loading, Muted, PageHead, Tip } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { confirmed } from '../access/passkey.ts';
import { useTeamSheets, type TeamSheets } from './sheets.tsx';

const ROLE: Record<Role, string> = { owner: 'Propietario', editor: 'Puede editar', viewer: 'Solo mira' };
type Loaded = { team: Team; log: LogEntry[] };

export default function TeamView() {
  const { client } = usePanel(),
    api = useMemo(() => teamApi(client), [client]),
    [turn, setTurn] = useState(0),
    [loaded, setLoaded] = useState<Loaded | 'failed' | null>(null);
  // Tras un cambio se vuelve a pedir; mientras llega, se sigue viendo lo anterior.
  useEffect(() => {
    const stop = new AbortController();
    const show = (next: Loaded | 'failed'): void => {
      if (!stop.signal.aborted) setLoaded(next);
    };
    api.load(stop.signal).then(show, () => show('failed'));
    return () => stop.abort();
  }, [api, turn]);
  const reload = (): void => setTurn(t => t + 1);
  return (
    <div className="page" id="teamPage">
      <PageHead title="Equipo" />
      {!loaded && <Loading />}
      {loaded === 'failed' && (
        <Failure
          title="No se pudo cargar el equipo"
          text="Vuelve a intentarlo en un momento."
          onRetry={() => {
            setLoaded(null);
            reload();
          }}
        />
      )}
      {loaded && loaded !== 'failed' && <TeamCards {...loaded} api={api} reload={reload} />}
    </div>
  );
}

function TeamCards({ team, log, api, reload }: Loaded & { api: ReturnType<typeof teamApi>; reload: () => void }) {
  const { client, run, reloadSites } = usePanel(),
    sheets = useTeamSheets(team, api, reload);
  const withdraw = (id: string): void =>
    void run(async () => {
      await confirmed(client, () => api.removeInvite(id));
      toast('Invitación retirada');
      await reloadSites();
      reload();
    });
  const loose = team.sites.filter(s => !s.client);
  return (
    <>
      <Card
        title="Clientes y proyectos"
        tip="Un proyecto es un sitio, con su propio dashboard. Quien invites solo verá los clientes o proyectos que elijas, y la IA nunca usa lo de un cliente para otro."
        actions={
          <>
            <button className="btn" onClick={() => sheets.project()}>
              Nuevo proyecto
            </button>
            <button className="btn primary" onClick={() => sheets.client()}>
              Nuevo cliente
            </button>
          </>
        }
      >
        {loose.length > 0 && (
          <>
            <div className="team-c">
              <h4>Sin asignar</h4>
              <Tip text="Solo los ves tú, hasta que les pongas un cliente. Aquí aparecen los sitios nuevos que empiezan a enviar datos." />
            </div>
            <Projects list={loose} sheets={sheets} />
          </>
        )}
        {team.clients.map(c => (
          <ClientGroup key={c.id} client={c} projects={team.sites.filter(s => s.client === c.id)} sheets={sheets} />
        ))}
        {!team.clients.length && !loose.length && <p className="muted">Crea tu primer cliente para empezar.</p>}
      </Card>
      <Card
        title="Personas"
        actions={
          <button className="btn primary" onClick={() => sheets.person()}>
            Invitar
          </button>
        }
      >
        <div className="locs">
          {team.people.map(p => (
            <Row
              key={p.id}
              title={
                <>
                  <b>{p.name}</b>
                  <Badge>{ROLE[p.role]}</Badge>
                </>
              }
              sub={scopeText(p, team) + (p.last ? ` · Entró ${ago(p.last)}` : '')}
            >
              {p.role !== 'owner' && (
                <>
                  <Action label="Editar" of={p.name} onClick={() => sheets.person(p)} />
                  <Action label="Enlace nuevo" of={p.name} onClick={() => sheets.renew(p)} />
                  <Action label="Quitar" of={p.name} danger onClick={() => sheets.removePerson(p)} />
                </>
              )}
            </Row>
          ))}
        </div>
        {team.invites.length > 0 && (
          <>
            <h4 className="team-c">Invitaciones pendientes</h4>
            <div className="locs">
              {team.invites.map(i => (
                <Row
                  key={i.id}
                  title={
                    <>
                      <b>{i.name}</b>
                      <Badge>{i.again ? 'Enlace nuevo' : ROLE[i.role]}</Badge>
                    </>
                  }
                  sub={'Vale hasta el ' + shortDate(i.expires)}
                >
                  <Action label="Retirar" of={i.name} danger onClick={() => withdraw(i.id)} />
                </Row>
              ))}
            </div>
          </>
        )}
      </Card>
      <Card title="Actividad de acceso" tip="Quién entró y qué cambió en clientes, personas y dispositivos. Se guarda un año.">
        <div className="chg">
          {log.slice(0, 20).map((a, k) => (
            <div key={k}>
              <Muted>{shortDate(a.t)}</Muted>
              <span>
                {`${a.name} · ${a.action}`}
                {a.detail && <Muted>{` · ${a.detail}`}</Muted>}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

const Row = ({ title, sub, children }: { title: ReactNode; sub: ReactNode; children?: ReactNode }) => (
  <div className="loc">
    <div className="loc-m">
      <div className="loc-t">{title}</div>
      <div className="loc-s">{sub}</div>
    </div>
    <div className="loc-a">{children}</div>
  </div>
);
// of: a quién afecta. Se lee, pero no se ve: la fila ya lo dice.
const Action = ({ label, of, danger, onClick }: { label: string; of: string; danger?: boolean; onClick: () => void }) => (
  <button className={danger ? 'btn sm ghost danger' : 'btn sm ghost'} aria-label={`${label}: ${of}`} onClick={onClick}>
    {label}
  </button>
);

function ClientGroup({ client, projects, sheets }: { client: TeamClient; projects: Project[]; sheets: TeamSheets }) {
  return (
    <>
      <div className="team-c">
        <h4>{client.name}</h4>
        <span className="grow" />
        <Action label="Renombrar" of={client.name} onClick={() => sheets.client(client)} />
        <Action label="Quitar" of={client.name} danger onClick={() => sheets.removeClient(client)} />
      </div>
      {projects.length ? <Projects list={projects} sheets={sheets} /> : <p className="muted">Aún no tiene proyectos.</p>}
    </>
  );
}
function Projects({ list, sheets }: { list: Project[]; sheets: TeamSheets }) {
  const { go, setSite } = usePanel();
  return (
    <div className="locs">
      {list.map(s => (
        <Row
          key={s.id}
          title={<b>{s.name}</b>}
          sub={
            <>
              <span className="mono">{s.id}</span>
              {` · ${plural(s.elements, 'elemento', 'elementos')}`}
            </>
          }
        >
          <Action
            label="Abrir"
            of={s.name}
            onClick={() => {
              setSite(s.id);
              go('events');
            }}
          />
          <Action label="Editar" of={s.name} onClick={() => sheets.project(s)} />
        </Row>
      ))}
    </div>
  );
}

function scopeText({ role, scopes }: Person, { clients, sites }: Team): string {
  if (role === 'owner') return 'Ve todo';
  const nameOf = (id: string): string | undefined => clients.find(c => c.id === id)?.name;
  const names = scopes.flatMap(scope => {
    const id = scope.slice(2);
    if (scope.startsWith('c')) return nameOf(id) || [];
    const project = sites.find(s => s.id === id);
    return project ? `${project.name} (${nameOf(project.client)})` : [];
  });
  return names.join(' · ') || 'Sin nada asignado';
}
