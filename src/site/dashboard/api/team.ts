// Clientes, proyectos, personas e invitaciones. Solo lo usa el propietario.
import { arr, isNumber, isObj, isText, optNumber, optText, texts } from '../../../shared/guards.ts';
import { isRole, type Role } from '../../../shared/roles.ts';
import { done, type Client, type Read } from './client.ts';

export interface TeamClient {
  id: string;
  name: string;
}
export interface Project {
  id: string;
  name: string;
  client: string;
  elements: number;
}
export interface Person {
  id: string;
  name: string;
  role: Role;
  last: number;
  scopes: string[]; // 'c:<cliente>' o 's:<sitio>'
}
export interface Invite {
  id: string;
  name: string;
  role: Role;
  expires: number;
  again: boolean; // enlace nuevo para alguien que ya estaba
}
export interface LogEntry {
  t: number;
  name: string;
  action: string;
  detail: string;
}
export interface Team {
  clients: TeamClient[];
  sites: Project[];
  people: Person[];
  invites: Invite[];
}
export interface InviteLink {
  link: string;
  hours: number;
}

const readTeam: Read<Team> = x =>
  isObj(x) && Array.isArray(x.clients) && Array.isArray(x.people)
    ? {
        clients: x.clients.flatMap(c => (isObj(c) && isText(c.id) ? [{ id: c.id, name: optText(c.name) || '' }] : [])),
        sites: arr(x.sites).flatMap(s =>
          isObj(s) && isText(s.id)
            ? [{ id: s.id, name: optText(s.name) || s.id, client: optText(s.client) || '', elements: optNumber(s.elements) || 0 }]
            : []
        ),
        people: x.people.flatMap(p =>
          isObj(p) && isText(p.id) && isRole(p.role)
            ? [{ id: p.id, name: optText(p.name) || '', role: p.role, last: optNumber(p.last) || 0, scopes: texts(p.scopes) }]
            : []
        ),
        invites: arr(x.invites).flatMap(i =>
          isObj(i) && isText(i.id) && isRole(i.role)
            ? [{ id: i.id, name: optText(i.name) || '', role: i.role, expires: optNumber(i.expires_at) || 0, again: !!i.again }]
            : []
        )
      }
    : null;
const readLog: Read<LogEntry[]> = x =>
  Array.isArray(x)
    ? x.flatMap(a =>
        isObj(a) && isNumber(a.t) && isText(a.action)
          ? [{ t: a.t, name: optText(a.name) || '', action: a.action, detail: optText(a.detail) || '' }]
          : []
      )
    : null;
const readLink: Read<InviteLink> = x => (isObj(x) && isText(x.link) && isNumber(x.hours) ? { link: x.link, hours: x.hours } : null);

export type PersonChange = { name: string; role: string; scopes: string[] };
export type TeamApi = ReturnType<typeof teamApi>;
export function teamApi(client: Client) {
  const post = <T>(path: string, body: unknown, read: Read<T>): Promise<T> =>
    client.call('/api/team/' + path, read, { method: 'POST', body });
  return {
    async load(signal: AbortSignal): Promise<{ team: Team; log: LogEntry[] }> {
      const [team, log] = await Promise.all([
        client.call('/api/team', readTeam, { signal }),
        client.call('/api/team/log', readLog, { signal })
      ]);
      return { team, log };
    },
    saveClient: (id: string | undefined, name: string) => post('client', { id, name }, done),
    removeClient: (id: string) => post('client/remove', { id }, done),
    saveProject: (site: string, name: string, owner: string) => post('site', { site, name, client: owner || null }, done),
    invite: (person: PersonChange): Promise<InviteLink> => post('invite', person, readLink),
    removeInvite: (id: string) => post('invite/remove', { id }, done),
    savePerson: (id: string, person: PersonChange) => post('person', { id, ...person }, done),
    renew: (id: string): Promise<InviteLink> => post('person/link', { id }, readLink),
    removePerson: (id: string) => post('person/remove', { id }, done)
  };
}
