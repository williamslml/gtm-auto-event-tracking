// Método de cada ruta de la API: las que cambian datos no se ejecutan con GET. Las de /api/chatgpt/ lo comprueban aparte.
const READ = ['GET'],
  WRITE = ['POST'],
  EDIT = ['GET', 'PUT'];
export const METHODS = {
  sites: READ,
  elements: READ,
  changes: READ,
  flows: READ,
  alerts: READ,
  health_events: READ,
  activity: READ,
  health: READ,
  captoken: READ,
  captures: READ,
  capture: READ,
  status: WRITE,
  approve_all: WRITE,
  review: WRITE,
  rename: WRITE,
  classify: WRITE,
  catalog: EDIT,
  config: EDIT,
  pages: EDIT,
  webhook: ['GET', 'PUT', 'POST'],
  ai: ['GET', 'PUT', 'POST'],
  ai_models: READ
};
// Qué papel hace falta. La IA es de toda la instalación: solo del propietario. Un lector lee; el resto pide ser editor.
// Una ruta que no está en la tabla es solo del propietario: olvidarse de una la cierra, no la abre.
const OWNER = ['ai', 'ai_models'],
  EDITOR = ['captoken']; // se lee con GET, pero permite guardar una captura
const RANK = { viewer: 1, editor: 2, owner: 3 };
export function permits(role, route, method) {
  const needs =
    !Object.hasOwn(METHODS, route) || OWNER.includes(route) ? 'owner' : method === 'GET' && !EDITOR.includes(route) ? 'viewer' : 'editor';
  return RANK[role] >= RANK[needs];
}
