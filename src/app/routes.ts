// Todas las rutas del Worker: dirección, método, quién puede pedirla y si es de un sitio. Lo hace cumplir la puerta (door.ts).
// Una ruta que no está aquí no existe, y si empieza por /api/ solo el propietario llega a saberlo.
import * as access from '../access/handlers.ts';
import { isLocal } from '../access/session.ts';
import * as ai from '../ai/routes.ts';
import * as captures from '../captures/routes.ts';
import * as catalog from '../catalog/routes.ts';
import * as events from '../events/routes.ts';
import * as health from '../health/routes.ts';
import { deny, J } from '../platform/http.ts';
import { recipes } from '../recipes/serve.ts';
import type { Role } from '../shared/roles.ts';
import * as signals from '../signals/routes.ts';
import * as sites from '../sites/routes.ts';
import * as team from '../team/routes.ts';
import type { AccessRoute, Member, Open, OpenRoute, Panel, PanelRoute, Route, Visitor } from './door.ts';

type Run<T> = (x: T) => Response | Promise<Response>;
const open = (method: OpenRoute['method'], path: string, run: Run<Open>): Route => ({ door: 'open', method, path, who: 'public', run });
const visitor = (method: 'GET' | 'POST', path: string, run: Run<Visitor>): Route => ({ door: 'access', method, path, who: 'visitor', run });
type Fresh = { fresh?: true };
const member = (method: 'GET' | 'POST', path: string, run: Run<Member>, { fresh }: Fresh = {}): AccessRoute => ({
  door: 'access',
  method,
  path,
  who: 'member',
  run,
  fresh
});
const owner = (method: 'GET' | 'POST', path: string, run: Run<Member>, { fresh }: Fresh = {}): AccessRoute => ({
  door: 'access',
  method,
  path,
  who: 'owner',
  run,
  fresh
});
const panel = (method: PanelRoute['method'], path: string, who: Role, run: Run<Panel>, site = true): Route => ({
  door: 'panel',
  method,
  path,
  who,
  run,
  site
});
const FRESH: Fresh = { fresh: true };

// demo: solo en local (wrangler dev)
const home = ({ req, env, url }: Open): Response | Promise<Response> =>
  isLocal(url) ? env.ASSETS.fetch(req) : Response.redirect(url.origin + '/dashboard', 302);

export const ROUTES: Route[] = [
  // Públicas: el script de los sitios, el panel de depuración y la entrada.
  open('ANY', '/collect', signals.collect),
  open('POST', '/report', signals.report),
  open('POST', '/capture', captures.saveCapture),
  open('ANY', '/recipes', ({ env, url }) => recipes(env, url.searchParams)),
  open('ANY', '/api/ping', () => J({ ok: 1 })),
  open('ANY', '/', home),
  open('ANY', '/index.html', home),

  // Entrar y gestionar el acceso propio.
  visitor('GET', '/api/auth/state', access.state),
  visitor('POST', '/api/auth/claim/start', access.claimStart),
  visitor('POST', '/api/auth/claim/finish', access.claimFinish),
  visitor('POST', '/api/auth/login/start', access.loginStart),
  visitor('POST', '/api/auth/login/finish', access.loginFinish),
  visitor('POST', '/api/auth/recover/start', access.recoverStart),
  visitor('POST', '/api/auth/recover/finish', access.recoverFinish),
  visitor('POST', '/api/auth/invite/start', access.inviteStart),
  visitor('POST', '/api/auth/invite/finish', access.inviteFinish),
  member('GET', '/api/auth/devices', access.devices),
  member('POST', '/api/auth/logout', access.logout),
  member('POST', '/api/auth/device/start', access.deviceStart, FRESH),
  member('POST', '/api/auth/device/finish', access.deviceFinish, FRESH),
  member('POST', '/api/auth/device/remove', access.deviceRemove, FRESH),
  member('POST', '/api/auth/codes', access.codes, FRESH),

  // Clientes, proyectos y personas. Lo que amplía lo que alguien ve pide haber entrado hace poco.
  owner('GET', '/api/team', team.readTeam),
  owner('GET', '/api/team/', team.readTeam),
  owner('GET', '/api/team/log', team.readLog),
  owner('POST', '/api/team/client', team.saveClient),
  owner('POST', '/api/team/client/remove', team.removeClient),
  owner('POST', '/api/team/site', team.saveSite, FRESH),
  owner('POST', '/api/team/invite', team.invite, FRESH),
  owner('POST', '/api/team/invite/remove', team.removeInvite),
  owner('POST', '/api/team/person', team.savePerson, FRESH),
  owner('POST', '/api/team/person/link', team.renewPerson, FRESH),
  owner('POST', '/api/team/person/remove', team.removePerson),

  // Los datos de un sitio.
  panel('GET', '/api/sites', 'viewer', sites.listSites, false),
  panel('GET', '/api/elements', 'viewer', events.listElements),
  panel('GET', '/api/changes', 'viewer', events.listChanges),
  panel('GET', '/api/flows', 'viewer', events.listFlows),
  panel('POST', '/api/status', 'editor', events.setStatus),
  panel('POST', '/api/approve_all', 'editor', events.approveAll),
  panel('POST', '/api/review', 'editor', events.resolveReview),
  panel('POST', '/api/rename', 'editor', events.rename),
  panel('GET', '/api/alerts', 'viewer', health.listAlerts),
  panel('GET', '/api/health_events', 'viewer', health.eventHealth),
  panel('GET', '/api/activity', 'viewer', health.activity),
  panel('GET', '/api/health', 'viewer', health.siteStatus),
  panel('GET', '/api/webhook', 'viewer', health.readWebhook),
  panel('PUT', '/api/webhook', 'editor', health.saveWebhook),
  panel('POST', '/api/webhook', 'editor', health.tryWebhook),
  panel('GET', '/api/captoken', captures.CAPTURE_ROLE, captures.askPermit),
  panel('GET', '/api/captures', 'viewer', captures.listCaptures),
  panel('GET', '/api/capture', 'viewer', captures.readCapture),
  panel('GET', '/api/catalog', 'viewer', catalog.readCatalog),
  panel('PUT', '/api/catalog', 'editor', catalog.saveCatalog),
  panel('GET', '/api/config', 'viewer', sites.readConfiguration),
  panel('PUT', '/api/config', 'editor', sites.saveConfiguration),
  panel('GET', '/api/pages', 'viewer', sites.readPages),
  panel('PUT', '/api/pages', 'editor', sites.savePages),
  panel('POST', '/api/classify', 'editor', ai.classifyNow),

  // La IA es de toda la instalación: solo del propietario.
  panel('GET', '/api/ai', 'owner', ai.readKey),
  panel('PUT', '/api/ai', 'owner', ai.changeKey),
  panel('POST', '/api/ai', 'owner', ai.tryKey),
  panel('GET', '/api/ai_models', 'owner', ai.listModels),
  panel('ANY', '/api/chatgpt/status', 'owner', ai.chatgptStatus),
  panel('ANY', '/api/chatgpt/start', 'owner', ai.chatgptStart),
  panel('ANY', '/api/chatgpt/finish', 'owner', ai.chatgptFinish),
  panel('ANY', '/api/chatgpt/model', 'owner', ai.chatgptModel),
  panel('ANY', '/api/chatgpt/models', 'owner', ai.chatgptModels),
  panel('ANY', '/api/chatgpt/disconnect', 'owner', ai.chatgptDisconnect)
];

// Lo que responde una dirección de la API que no está en la tabla: solo el propietario sabe que no existe.
export const UNKNOWN: Route = panel('ANY', '', 'owner', ({ req, url }) =>
  url.pathname.startsWith('/api/chatgpt/') && req.method !== 'POST' ? deny(405, 'método no permitido') : deny(404, 'not found')
);
