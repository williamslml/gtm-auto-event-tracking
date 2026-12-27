// Los datos del sitio elegido. Al cambiar de sitio se descartan los del anterior y se cancela lo que quedara por llegar.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Client } from '../api/client.ts';
import { siteApi, type SiteApi, type SiteData } from '../api/site.ts';
import { required } from './context.ts';

type Change = (data: SiteData) => Partial<SiteData>;
export interface Site extends SiteData {
  id: string;
  api: SiteApi;
  update: (change: Change) => void;
  // Vuelve a pedir los elementos. Sin respuesta se queda lo que se ve.
  refresh: () => Promise<void>;
}
export const [SiteContext, useSite] = required<Site>('el sitio');

type Loaded = { id: string; turn: number } & ({ data: SiteData } | { failed: true });
export type SiteState = { status: 'loading' } | { status: 'failed'; retry: () => void } | { status: 'ready'; site: Site };

export function useSiteData(client: Client, id: string): SiteState {
  const [loaded, setLoaded] = useState<Loaded | null>(null),
    [turn, setTurn] = useState(0),
    api = useMemo(() => siteApi(client, id), [client, id]);
  useEffect(() => {
    const stop = new AbortController();
    const settle = (next: Loaded): void => {
      if (!stop.signal.aborted) setLoaded(next);
    };
    api.load(stop.signal).then(
      data => settle({ id, turn, data }),
      () => settle({ id, turn, failed: true })
    );
    return () => stop.abort();
  }, [api, id, turn]);

  const update = useCallback(
      (change: Change) =>
        setLoaded(now => (now && now.id === id && 'data' in now ? { ...now, data: { ...now.data, ...change(now.data) } } : now)),
      [id]
    ),
    refresh = useCallback(async () => {
      const items = await api.items().catch(() => null);
      if (items) update(() => ({ items }));
    }, [api, update]);

  // Lo cargado para otro sitio, o antes de reintentar, ya no vale.
  if (!loaded || loaded.id !== id || loaded.turn !== turn) return { status: 'loading' };
  if ('failed' in loaded) return { status: 'failed', retry: () => setTurn(turn + 1) };
  return { status: 'ready', site: { id, api, update, refresh, ...loaded.data } };
}
