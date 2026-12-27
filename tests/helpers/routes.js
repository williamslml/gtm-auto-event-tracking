// La tabla de rutas del Worker, como la recorren las pruebas de permisos: direcciones sin /api/.
import { ROUTES } from '../../src/app/routes.ts';

const short = path => path.slice('/api/'.length);
// [método, ruta] de cada fila del panel. Las de ChatGPT responden a cualquier método y se prueban aparte.
export const PANEL = ROUTES.filter(r => r.door === 'panel' && r.method !== 'ANY').map(r => [r.method, short(r.path)]);
export const MEMBER = ROUTES.filter(r => r.door === 'access' && r.who === 'member').map(r => [r.method, short(r.path)]);
export const TEAM = ROUTES.filter(r => r.path.startsWith('/api/team')).map(r => [r.method, short(r.path)]);
