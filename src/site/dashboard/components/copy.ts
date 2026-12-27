import { toast } from './toast.ts';

// Copia un texto y dice si se pudo: hay navegadores que lo niegan, y sin https no existe.
export async function copy(text: string, copied: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(copied);
  } catch {
    toast('No se pudo copiar. Seleccione el texto y cópielo a mano', true);
  }
}
