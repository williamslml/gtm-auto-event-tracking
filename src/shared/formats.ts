// Formatos que se comprueban en más de una parte.
export const FP = /^[a-z0-9]{1,16}$/; // huellas generadas por argoz.js (hash en base 36)
export const SITE = /^[\w-]{1,64}$/; // id de un sitio nuevo
export const ORIGIN = /^https?:\/\/[\w.-]+(:\d+)?$/;
export const isFp = (x: unknown): x is string => typeof x === 'string' && FP.test(x);
// Una dirección escrita o recibida; null si no se entiende.
export const parseUrl = (x: string): URL | null => {
  try {
    return new URL(x);
  } catch {
    return null;
  }
};
