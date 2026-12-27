// Respuesta de un modelo: el JSON que escribe, comprobado solo lo justo. Lo demás se valida al usarlo.
import { isObj, isText, readJson, type Json } from '../shared/guards.ts';

export const AI_MS = 90e3; // tiempo máximo de una respuesta de la IA (incluye leer el stream)

export interface Answer extends Json {
  event: string;
}
export const isAnswer = (x: unknown): x is Answer => isObj(x) && isText(x.event) && x.event !== '';

// Lo que respondió no sirve: falla ese elemento, no el proveedor.
export class BadAnswer extends Error {
  readonly bad = true;
}
export function modelJson(text: unknown): Json {
  const found = readJson(String(text).match(/\{[\s\S]*\}/)?.[0]);
  if (!isObj(found)) throw new BadAnswer('El modelo no devolvió JSON');
  return found;
}
// Cuerpo JSON de una respuesta de red; si no se entiende, un objeto vacío.
export const bodyOf = async (r: Response): Promise<Json> => {
  const j = readJson(await r.text().catch(() => ''));
  return isObj(j) ? j : {};
};
