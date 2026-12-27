// La página actual y la última acción del visitante.
import { count } from './batch.ts';

interface Visit {
  page: string | null;
  startedAt: number; // cuándo empezó la página (0 en la carga inicial); se anota en cada cambio de ruta, aunque Argoz aún no haya empezado
  open: string | null; // evento de página al que aún le falta un dato
  action: { x: unknown; t: number } | null; // la última acción
  fp: string | null; // su huella, para asociarle lo que pasa al volver de una ventana emergente
}
export const visit: Visit = { page: null, startedAt: 0, open: null, action: null, fp: null };
// Si se abandona la página, queda como no resuelto.
export function giveUp(): void {
  if (visit.open) {
    count('unresolved', visit.open);
    visit.open = null;
  }
}
