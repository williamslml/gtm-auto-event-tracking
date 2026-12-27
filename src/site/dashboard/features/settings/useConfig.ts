// Los ajustes del sitio. Al cambiar uno se ve enseguida; si no se pudo guardar, vuelve el que había.
import { useState } from 'react';
import type { Config } from '../../api/site.ts';
import { toast } from '../../components/toast.ts';
import { usePanel } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';

export interface ConfigState {
  config: Config;
  save: (patch: Partial<Config>, message?: string, saved?: () => void) => void;
}
export function useConfig(): ConfigState {
  const { run } = usePanel(),
    { api, config, update } = useSite(),
    [pending, setPending] = useState<Partial<Config>>({});
  return {
    config: { ...config, ...pending },
    save: (patch, message = 'Ajuste guardado', saved) =>
      void run(async () => {
        setPending(patch);
        try {
          await api.saveConfig(patch);
          toast(message);
          update(now => ({ config: { ...now.config, ...patch } }));
          saved?.();
        } finally {
          setPending({});
        }
      })
  };
}
