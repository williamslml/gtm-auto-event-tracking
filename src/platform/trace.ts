import { messageOf } from '../shared/guards.ts';

// Rastro de un fallo que no se muestra a nadie (se ve con `npx wrangler tail`). Nunca incluye datos recibidos.
export const trace = (at: string, site: string | null, e: unknown): void =>
  console.error(JSON.stringify({ at, site, error: messageOf(e).slice(0, 200) }));
