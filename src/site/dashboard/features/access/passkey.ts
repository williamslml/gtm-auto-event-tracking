// Llaves de acceso: pide el reto, espera la huella, el rostro o el PIN y envía la respuesta.
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { isObj, isText } from '../../../../shared/guards.ts';
import { ApiError, type Client, type Read } from '../../api/client.ts';

type Kind = 'login' | 'claim' | 'invite' | 'recover' | 'device';
type Registration = Parameters<typeof startRegistration>[0]['optionsJSON'];
type Authentication = Parameters<typeof startAuthentication>[0]['optionsJSON'];
// Las opciones las prepara la misma librería en el servidor: aquí basta con saber que son un reto de cada tipo.
const isAuthentication = (x: unknown): x is Authentication => isObj(x) && isText(x.challenge);
const isRegistration = (x: unknown): x is Registration => isAuthentication(x) && 'user' in x;

const nameOf = (e: unknown): string => (e instanceof Error ? e.name : '');
const codeOf = (e: unknown): unknown => (e instanceof Error && 'code' in e ? e.code : '');
function explain(e: unknown): Error {
  if (nameOf(e) === 'InvalidStateError' || codeOf(e) === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
    return new Error('Ese dispositivo ya estaba añadido.');
  if (nameOf(e) === 'NotAllowedError') return new Error('No se confirmó a tiempo. Hay que intentarlo de nuevo.');
  return new Error(
    'Este dispositivo o navegador no pudo crear la llave. Hace falta tener activado el bloqueo con huella, rostro o PIN, o usar otro.'
  );
}

export async function passkey<T>(client: Client, kind: Kind, read: Read<T>, body: unknown = {}): Promise<T> {
  const post = <R>(step: string, reader: Read<R>, content: unknown): Promise<R> =>
    client.call(`/api/auth/${kind}/${step}`, reader, { method: 'POST', body: content, visitor: kind !== 'device' });
  const { options, flow } = await post('start', x => (isObj(x) && isObj(x.options) ? { options: x.options, flow: x.flow } : null), body);
  const answer = async (): Promise<unknown> => {
    if (kind === 'login') return isAuthentication(options) ? startAuthentication({ optionsJSON: options }) : null;
    return isRegistration(options) ? startRegistration({ optionsJSON: options }) : null;
  };
  const response = await answer().catch((e: unknown) => {
    throw explain(e);
  });
  return post('finish', read, { flow, response });
}

// Cambiar el acceso exige haber entrado hace poco: si no, se confirma con la llave y se repite.
export async function confirmed<T>(client: Client, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (!(e instanceof ApiError) || !e.again) throw e;
    await passkey(client, 'login', () => true);
    return work();
  }
}
