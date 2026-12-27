// El dashboard. Al abrirlo decide qué hace falta: activar, entrar, aceptar una invitación o ver los sitios.
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import type { Links } from './links.ts';
import './hooks/useInstaller.ts';

// Enlaces de un solo uso: activar (`npm run access`) o aceptar una invitación. Van tras el #, que el navegador no envía a ningún
// servidor, y se quita de la dirección al abrirlo.
const take = (name: string): string => new RegExp(`^#${name}=(.+)`).exec(location.hash)?.[1] || '';
const links: Links = { setup: take('activar'), invite: take('invitacion') };
if (links.setup || links.invite) history.replaceState(null, '', location.pathname + location.search);
// Con el dashboard ya abierto en esa pestaña, el navegador solo cambia el # y no recarga.
addEventListener('hashchange', () => {
  if (/^#(activar|invitacion)=/.test(location.hash)) location.reload();
});
localStorage.removeItem('argoz_tok'); // la clave que guardaban las versiones anteriores
// Safari no da el foco al botón que se pulsa: sin esto no se sabría a dónde devolverlo.
document.addEventListener(
  'click',
  e => {
    const button = e.target instanceof Element && e.target.closest('button');
    if (button && document.activeElement === document.body) button.focus({ preventScroll: true });
  },
  true
);

const root = document.getElementById('root');
if (root) createRoot(root).render(<App links={links} />);
