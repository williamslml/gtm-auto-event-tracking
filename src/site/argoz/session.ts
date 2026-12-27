// La sesión del visitante y los iframes propios con los que se comparte.
import { type Json } from '../../shared/guards.ts';
import { siteId } from './install.ts';

interface Session {
  id: string | null;
  steps: number;
  bridge: string | null; // origen de la página que nos contiene
  kids: { w: Window; o: string }[]; // iframes conectados
}
export const session: Session = { id: 'x', steps: 0, bridge: null, kids: [] },
  IN_FRAME = window.parent !== window;
export function startSession(): void {
  try {
    session.id = sessionStorage.getItem('az_s');
    if (!session.id) {
      session.id = Math.random().toString(36).slice(2);
      sessionStorage.setItem('az_s', session.id);
    }
    session.steps = Number(sessionStorage.getItem('az_n')) || 0;
  } catch (e) {}
}
export function postTo(target: Window, origin: string, message: Json): void {
  message.__argoz = siteId;
  try {
    target.postMessage(message, origin);
  } catch (e) {}
}
export function removeKid(frameWindow: Window): boolean {
  const before = session.kids.length;
  session.kids = session.kids.filter(child => child.w !== frameWindow);
  return session.kids.length < before;
}
// El recuento de pasos es uno solo entre la página y sus marcos.
export const catchUp = (steps: unknown): void => {
  session.steps = Math.max(session.steps, Math.floor(Number(steps)) || 0);
};
