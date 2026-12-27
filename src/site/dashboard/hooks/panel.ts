// Lo que comparten todas las vistas una vez dentro: quién es, en qué sitio está, la IA y cómo se ejecuta una acción.
import type { ReactNode } from 'react';
import type { Client } from '../api/client.ts';
import type { Ai, AiApi, Named, Proof, SiteRef } from '../api/install.ts';
import { required } from './context.ts';

export const VIEWS = [
  { id: 'events', label: 'Eventos' },
  { id: 'docs', label: 'Catálogo' },
  { id: 'pages', label: 'Páginas' },
  { id: 'catalog', label: 'Knowledge' },
  { id: 'team', label: 'Equipo' }, // solo para el propietario
  { id: 'settings', label: 'Ajustes' }
] as const;
export type View = (typeof VIEWS)[number]['id'];

export type Filter = 'review' | 'active' | 'discarded';
// La última prueba de la clave de IA: qué clasificó, por qué falló, o null si falta elegir un modelo para poder probar.
export type Trial = { proof: Proof | { error: string } | null; seen: boolean };
// Lo que se eligió en pantalla. Se conserva al cambiar de vista; picked y detail, solo dentro del mismo sitio.
export interface Ui {
  filter: Filter;
  picked: string | null; // el evento elegido en la lista
  detail: boolean; // en el móvil: se ve el detalle en lugar de la lista
  data: 'plain' | 'dl';
  knowledge: 'used' | 'all';
  group: string;
  query: string;
  install: 'gtm' | 'code';
  connecting: boolean; // se abrió ChatGPT y falta pegar la dirección con la que vuelve
  key: { choice: string; trial: Trial | null; models: Named[] }; // el asistente de la clave: proveedor elegido, última prueba y modelos
  visit: number; // cambia al cambiar de sitio: lo que llega tarde del anterior no toca lo elegido en este
}

// Lo que queda de la primera vez, después de entrar.
export const GUIDE_STEPS = ['ai', 'install'] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number];

export interface Panel {
  client: Client;
  signedIn: boolean; // sin sesión (demo, o en local sin clave) no hay acceso que administrar
  owner: boolean;
  canEdit: boolean;
  sites: SiteRef[];
  site: string;
  setSite: (id: string) => void;
  reloadSites: () => Promise<void>;
  view: View;
  go: (view: View) => void;
  guide: (step: GuideStep | null) => void; // abre los primeros pasos en uno de ellos; null los cierra
  ai: Ai;
  aiApi: AiApi;
  reloadAi: () => Promise<void>;
  ui: Ui;
  setUi: (change: (ui: Ui) => Partial<Ui>) => void;
  // Una acción cada vez: mientras hay una en curso, las demás no hacen nada. Si falla se dice por qué, y failed deja la vista como estaba.
  run: (work: () => Promise<void>, failed?: () => void | Promise<void>) => Promise<void>;
  busy: boolean;
  // Abre una ventana. Lo que se pinta recibe cómo cerrarla.
  openDialog: (render: (close: () => void) => ReactNode) => void;
}
export const [PanelContext, usePanel] = required<Panel>('el panel');
