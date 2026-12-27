// El único cliente de la API. Cada llamada dice cómo se lee su respuesta: lo que no se entiende es un error, nunca un dato.
import { isObj, isText } from '../../../shared/guards.ts';

const UNREACHABLE = 'No se pudo conectar con Argoz. Revisa tu conexión y vuelve a intentarlo.';
const FAILED = 'Argoz no pudo completar la acción. Vuelve a intentarlo en un momento.';

// Un fallo con un mensaje para la persona. again: hay que confirmar con la llave y repetir.
export class ApiError extends Error {
  readonly status: number;
  readonly again: boolean;
  constructor(message: string, status = 0, again = false) {
    super(message);
    this.status = status;
    this.again = again;
  }
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
// null: la respuesta no tiene la forma esperada.
export type Read<T> = (x: unknown) => T | null;
interface Options {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  signal?: AbortSignal;
  // Entrar, activar o recuperar: todavía no hay sesión, y un 401 dice que la llave o el código no valen.
  visitor?: boolean;
}
export interface Client {
  call<T>(url: string, read: Read<T>, options?: Options): Promise<T>;
  image(url: string, signal: AbortSignal): Promise<Blob | null>;
}
// Para lo que solo interesa que haya salido bien.
export const done: Read<true> = () => true;

// Un dato dañado que ya está guardado puede traer su propio toString: se quita, porque rompería cualquier texto que lo use.
const harmless = (key: string, value: unknown): unknown => (['toString', 'valueOf', 'toJSON'].includes(key) ? undefined : value);
const parse = (text: string): unknown => {
  try {
    return JSON.parse(text, harmless);
  } catch {
    return undefined;
  }
};

// onSignedOut: la sesión terminó. Lo que estaba a medias se abandona, y quien lo pidió no recibe respuesta: su pantalla desaparece.
export function createClient(fetcher: Fetch, onSignedOut: () => void): Client {
  const request = async (url: string, init: RequestInit, visitor = false): Promise<Response> => {
    const r = await fetcher(url, init).catch(() => {
      throw new ApiError(UNREACHABLE);
    });
    if (r.status !== 401 || visitor) return r;
    onSignedOut();
    return new Promise(() => {});
  };
  return {
    async call(url, read, { method = 'GET', body, signal, visitor } = {}) {
      const r = await request(url, { method, signal, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }) }, visitor);
      const data = parse(await r.text().catch(() => ''));
      if (!r.ok) {
        // Un fallo interno no se le muestra tal cual.
        const why = r.status !== 500 && isObj(data) && isText(data.error) && data.error;
        throw new ApiError(why || FAILED, r.status, isObj(data) && data.again === true);
      }
      const value = data === undefined ? null : read(data);
      if (value === null) throw new ApiError(UNREACHABLE, r.status);
      return value;
    },
    async image(url, signal) {
      const r = await request(url, { signal });
      return r.ok ? r.blob() : null;
    }
  };
}
