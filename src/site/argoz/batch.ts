// Lo que se juntará en el próximo envío. No sabe de dónde sale ni cómo se envía.
import { type Json } from '../../shared/guards.ts';
import { type Context } from './context.ts';
import { type Outcome } from './outcome.ts';

export interface Report {
  fp: string;
  ctx?: Context | null;
  outcome?: Outcome | null;
}
export interface Batch {
  changed: number;
  items: Record<string, Report>;
  fires: Record<string, number>; // enviados al dataLayer
  covered: Record<string, number>; // los que ya había enviado el sitio
  unresolved: Record<string, number>; // sin un dato obligatorio
  steps: { fp: string; n: number }[];
  vals: Record<string, Record<string, string[]>>; // muestras de valores
  pres: Json[]; // qué elementos con evento están en la página
  dl: Json[]; // eventos nuevos del propio sitio
}
export const emptyBatch = (): Batch => ({
  changed: 0,
  items: {},
  fires: {},
  covered: {},
  unresolved: {},
  steps: [],
  vals: {},
  pres: [],
  dl: []
});
export const batch = emptyBatch();
export function count(what: 'fires' | 'covered' | 'unresolved', fp: string): void {
  batch[what][fp] = (batch[what][fp] || 0) + 1;
  batch.changed = 1;
}
export const resetBatch = (): void => {
  Object.assign(batch, emptyBatch());
};
export const seenKeys: Record<string, number> = {};
