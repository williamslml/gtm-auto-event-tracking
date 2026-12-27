// Instalar como app: Chrome y Edge avisan cuando se puede y dejan guardar su diálogo. Los demás navegadores solo lo permiten desde su menú.
// El aviso puede llegar antes de que se pinte nada, así que se escucha desde que se carga el código.
import { useSyncExternalStore } from 'react';
import { toast } from '../components/toast.ts';

type Prompt = () => Promise<unknown>;
type Installer = Prompt | 'done' | null;
let installer: Installer = null;
const watchers = new Set<() => void>();
const set = (next: Installer): void => {
  installer = next;
  watchers.forEach(f => f());
};
const canPrompt = (e: Event): e is Event & { prompt: Prompt } => 'prompt' in e && typeof e.prompt === 'function';
addEventListener('beforeinstallprompt', e => {
  if (!canPrompt(e)) return;
  e.preventDefault();
  set(() => e.prompt());
});
addEventListener('appinstalled', () => {
  toast('Argoz ya tiene su icono');
  set('done');
});
const watch = (f: () => void): (() => void) => {
  watchers.add(f);
  return () => watchers.delete(f);
};

export interface InstallerState {
  state: 'ready' | 'done' | 'unknown';
  install: () => void;
}
export function useInstaller(): InstallerState {
  const now = useSyncExternalStore(watch, () => installer);
  return {
    state: now === 'done' ? 'done' : now ? 'ready' : 'unknown',
    install: () => {
      if (typeof now !== 'function') return;
      set(null); // cada diálogo se puede mostrar una sola vez
      void now();
    }
  };
}
