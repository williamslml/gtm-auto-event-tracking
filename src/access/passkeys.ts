// Llaves de acceso (WebAuthn). La firma de cada llave la comprueba @simplewebauthn/server; aquí se decide quién puede registrar una.
// Quien aún no ha demostrado quién es nunca provoca escrituras: el reto viaja cifrado con el navegador y solo se anota al usarlo.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { getState, many } from '../platform/db.ts';
import type { Env } from '../platform/env.ts';
import { deny, J } from '../platform/http.ts';
import { installSalt, open, seal } from '../platform/seal.ts';
import { arr, isNumber, isObj, isText, readJson, shape, type Json } from '../shared/guards.ts';
import { LIVE, type Proof } from './live.ts';
import { isLocal } from './session.ts';

const FLOW = 5 * 60e3; // para completar un registro o una entrada
export interface User {
  id: string;
  name: string;
}
export const isUser = shape({ id: isText, name: isText });

// ---- El reto, cifrado con una clave que se entrega a cualquiera que abra la entrada ----
export interface Flow extends Json {
  kind: string;
  ch: string;
  exp: number;
}
const isFlow = (x: unknown): x is Flow => isObj(x) && isText(x.kind) && isText(x.ch) && isNumber(x.exp);
async function flowKey(env: Env): Promise<{ TOKEN_KEY: string }> {
  const raw = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`flow|${await installSalt(env)}|${env.TOKEN_KEY || ''}|${env.ADMIN_TOKEN || ''}`)
  );
  return { TOKEN_KEY: btoa(String.fromCharCode(...new Uint8Array(raw))) };
}
const sealFlow = async (env: Env, kind: string, ch: string, extra: Json = {}): Promise<string> =>
  seal(await flowKey(env), { kind, ch, exp: Date.now() + FLOW, ...extra });
export async function flowOf(env: Env, kind: string, text: unknown): Promise<Flow> {
  const f = isText(text) ? await open(await flowKey(env), text).catch(() => null) : null;
  return isFlow(f) && f.kind === kind && f.exp > Date.now() ? f : deny(400, 'Se agotó el tiempo. Vuelve a intentarlo.');
}
export const flowUser = (flow: Flow): User => (isUser(flow.user) ? flow.user : deny(400, 'Se agotó el tiempo. Vuelve a intentarlo.'));

// Las llaves quedan ligadas a la dirección donde se activó Argoz. En local se admite cualquier puerto.
export async function place(env: Env, url: URL): Promise<string> {
  const origin = isLocal(url) ? url.origin : (await getState(env, 'auth:origin')) || url.origin;
  if (origin !== url.origin) deny(409, `Entra desde ${origin}/dashboard`);
  return origin;
}

// ---- Registrar un dispositivo ----
export async function registration(
  env: Env,
  url: URL,
  kind: string,
  user: User,
  extra: Json & { replace?: boolean } = {}
): Promise<Response> {
  const known = await many(env.DB.prepare('select id from credentials where user_id=?').bind(user.id), shape({ id: isText }));
  const options = await generateRegistrationOptions({
    rpName: 'Argoz',
    rpID: url.hostname,
    userName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: extra.replace ? [] : known,
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
  });
  return J({ options, flow: await sealFlow(env, kind, options.challenge, { user, ...extra }) });
}
const isPublicKey = (x: unknown): x is Json & { response: Json } =>
  isObj(x) && isText(x.id) && isText(x.rawId) && x.type === 'public-key' && isObj(x.response) && isText(x.response.clientDataJSON);
const isRegistration = (x: unknown): x is RegistrationResponseJSON => isPublicKey(x) && isText(x.response.attestationObject);
const isAuthentication = (x: unknown): x is AuthenticationResponseJSON =>
  isPublicKey(x) && isText(x.response.authenticatorData) && isText(x.response.signature);

export function device(req: Request, response: unknown): string {
  if (isObj(response) && response.authenticatorAttachment === 'cross-platform') return 'Móvil o llave externa';
  return /iPhone|iPad|Android|Windows|Mac|Linux/.exec(req.headers.get('user-agent') || '')?.[0] || 'Dispositivo';
}
export async function registered(
  { req, env, url }: { req: Request; env: Env; url: URL },
  flow: Flow,
  response: unknown,
  by: Proof,
  id: string
): Promise<D1PreparedStatement> {
  const v = isRegistration(response)
    ? await verifyRegistrationResponse({
        response,
        expectedChallenge: flow.ch,
        expectedOrigin: url.origin,
        expectedRPID: url.hostname,
        requireUserVerification: true
      }).catch(() => null)
    : null;
  if (!v?.verified) return deny(400, 'No se pudo comprobar tu dispositivo. Vuelve a intentarlo.');
  const c = v.registrationInfo.credential,
    now = Date.now();
  return env.DB.prepare(
    `insert into credentials(id,user_id,public_key,counter,transports,name,created_at,used_at) values(?,${LIVE[by]},?,?,?,?,?,?)`
  ).bind(c.id, id, isoBase64URL.fromBuffer(c.publicKey), c.counter, JSON.stringify(c.transports || []), device(req, response), now, now);
}

// ---- Entrar con uno ----
export const isCredential = shape({ id: isText, public_key: isText, counter: isNumber, transports: isText, name: isText });
type Credential = { id: string; public_key: string; counter: number; transports: string };
const TRANSPORTS: AuthenticatorTransport[] = ['ble', 'hybrid', 'internal', 'nfc', 'usb'];

export async function authentication(env: Env, url: URL): Promise<Response> {
  const options = await generateAuthenticationOptions({ rpID: url.hostname, userVerification: 'required' }); // sin lista: no revela quién tiene cuenta
  return J({ options, flow: await sealFlow(env, 'login', options.challenge) });
}
// El contador nuevo de la llave, o null si la firma no vale.
export async function authenticated(url: URL, flow: Flow, response: unknown, c: Credential): Promise<number | null> {
  if (!isAuthentication(response)) return null;
  const known = arr(readJson(c.transports));
  const v = await verifyAuthenticationResponse({
    response,
    expectedChallenge: flow.ch,
    expectedOrigin: url.origin,
    expectedRPID: url.hostname,
    requireUserVerification: true,
    credential: {
      id: c.id,
      publicKey: isoBase64URL.toBuffer(c.public_key),
      counter: c.counter,
      transports: TRANSPORTS.filter(t => known.includes(t))
    }
  }).catch(() => null);
  return v?.verified ? v.authenticationInfo.newCounter : null;
}
