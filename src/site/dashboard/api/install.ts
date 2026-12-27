// Lo que es de toda la instalación: quién entra, sus sitios y la IA.
import { arr, isObj, isText, messageOf, optNumber, optText } from '../../../shared/guards.ts';
import { isRole, type Role } from '../../../shared/roles.ts';
import { done, type Client, type Read } from './client.ts';

// owner: la instalación ya tiene propietario. open: en local y sin clave no hace falta entrar.
export interface Access {
  owner: boolean;
  open: boolean;
  role: Role | null;
}
const readAccess: Read<Access> = x =>
  isObj(x) ? { owner: !!x.owner, open: !!x.open, role: isObj(x.user) && isRole(x.user.role) ? x.user.role : null } : null;
export const accessState = (client: Client): Promise<Access> => client.call('/api/auth/state', readAccess);

export interface SiteRef {
  id: string;
  name: string;
  client: string;
}
const readSites: Read<SiteRef[]> = x =>
  arr(x).flatMap(s => (isObj(s) && isText(s.id) ? [{ id: s.id, name: optText(s.name) || s.id, client: optText(s.client) || '' }] : []));
export const listSites = (client: Client): Promise<SiteRef[]> => client.call('/api/sites', readSites);

// ---- ChatGPT ----
export interface Chat {
  connected: boolean;
  plan: boolean;
  email: string;
  model: string; // con su nombre legible
  paused: number; // hasta cuándo descansa por el límite del plan
  error: string;
}
const NO_CHAT: Chat = { connected: false, plan: false, email: '', model: '', paused: 0, error: '' };
const readChat: Read<Chat> = x => {
  if (!isObj(x)) return null;
  const model = arr(x.models)
    .filter(isObj)
    .find(m => m.slug === x.model);
  return {
    connected: !!x.connected,
    plan: !!x.plan,
    email: optText(x.email) || '',
    model: optText(model?.name) || '',
    paused: optNumber(x.paused_until) || 0,
    error: optText(x.error) || ''
  };
};

// ---- Clave de otro proveedor ----
export interface Named {
  id: string;
  name: string;
}
export interface Key {
  providers: Named[];
  provider: string;
  name: string;
  host: string;
  model: string;
  first: string; // 'chatgpt' o 'key'
  active: string; // quién responde ahora
  lost: boolean; // la clave de cifrado cambió: hay que guardarla otra vez
}
const NO_KEY: Key = { providers: [], provider: '', name: '', host: '', model: '', first: 'chatgpt', active: '', lost: false };
const readNamed = (x: unknown): Named[] =>
  arr(x).flatMap(m => (isObj(m) && isText(m.id) ? [{ id: m.id, name: optText(m.name) || m.id }] : []));
const readKey: Read<Key> = x =>
  isObj(x)
    ? {
        providers: readNamed(x.providers),
        provider: optText(x.provider) || '',
        name: optText(x.name) || '',
        host: optText(x.host) || '',
        model: optText(x.model) || '',
        first: optText(x.first) || 'chatgpt',
        active: optText(x.active) || '',
        lost: !!x.lost
      }
    : null;
export type SavedKey = Key & { models: Named[] };
const readSaved: Read<SavedKey> = x => {
  const key = readKey(x);
  return key && isObj(x) ? { ...key, models: readNamed(x.models) } : null;
};
// Cómo clasificó el botón de ejemplo.
export interface Proof {
  text: string;
  event: string;
}
const readProof: Read<Proof> = x => (isObj(x) && isText(x.event) ? { text: optText(x.text) || '', event: x.event } : null);

export interface Ai {
  chat: Chat;
  key: Key;
}
// Mientras no se sabe cómo está la IA.
export const NO_AI: Ai = { chat: NO_CHAT, key: NO_KEY };
// A quien no es el propietario no se le enseña la IA: se da por conectada.
export const HIDDEN_AI: Ai = { chat: { ...NO_CHAT, connected: true, plan: true }, key: NO_KEY };

export type KeyChange = { provider: string; key: string; url?: string } | { provider: null } | { model: string } | { first: string };
export const aiApi = (client: Client) => ({
  async load(): Promise<Ai> {
    const [chat, key] = await Promise.all([
      client.call('/api/chatgpt/status', readChat).catch((e: unknown) => ({ ...NO_CHAT, error: messageOf(e) })),
      client.call('/api/ai', readKey).catch(() => NO_KEY)
    ]);
    return { chat, key };
  },
  save: (change: KeyChange): Promise<SavedKey> => client.call('/api/ai', readSaved, { method: 'PUT', body: change }),
  prove: (): Promise<Proof> => client.call('/api/ai', readProof, { method: 'POST' }),
  models: (): Promise<Named[]> => client.call('/api/ai_models', readNamed),
  // Devuelve la página donde se inicia sesión.
  start: (): Promise<string> =>
    client.call('/api/chatgpt/start', x => (isObj(x) && isText(x.url) && /^https:\/\//.test(x.url) ? x.url : null), { method: 'POST' }),
  finish: (url: string) => client.call('/api/chatgpt/finish', done, { method: 'POST', body: { url } }),
  disconnect: () => client.call('/api/chatgpt/disconnect', done, { method: 'POST' })
});
export type AiApi = ReturnType<typeof aiApi>;
