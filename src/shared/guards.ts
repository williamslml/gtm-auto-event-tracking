// Validadores comunes al servidor, al dashboard y al script: lo que llega de fuera es unknown hasta que uno de estos dice qué es.
export type Guard<T> = (x: unknown) => x is T;
export type Json = Record<string, unknown>;

export const isObj = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
export const isText = (x: unknown): x is string => typeof x === 'string';
export const isNumber = (x: unknown): x is number => typeof x === 'number';
export const isUnknown = (x: unknown): x is unknown => true;
export const orNull =
  <T>(is: Guard<T>): Guard<T | null> =>
  (x): x is T | null =>
    x === null || is(x);

type Shape = Record<string, Guard<unknown>>;
type Shaped<S extends Shape> = { [K in keyof S]: S[K] extends Guard<infer T> ? T : never };
// Un objeto con esos campos, cada uno de su tipo. Lo que traiga de más se conserva.
export const shape =
  <S extends Shape>(fields: S): Guard<Shaped<S>> =>
  (x): x is Shaped<S> =>
    isObj(x) && Object.keys(fields).every(k => fields[k]?.(x[k]));

export const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
export const obj = (x: unknown): Json => (isObj(x) ? x : {});
export const texts = (x: unknown): string[] => arr(x).filter(isText);
export const optText = (x: unknown): string | undefined => (isText(x) ? x : undefined);
export const optNumber = (x: unknown): number | undefined => (isNumber(x) ? x : undefined);

// Lectura tolerante: un JSON dañado no debe detener al resto. Sin nada que leer devuelve null.
export const readJson = (s: unknown): unknown => {
  try {
    return isText(s) ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};
export const messageOf = (e: unknown): string => (e instanceof Error && e.message) || String(e);
