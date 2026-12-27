import { useRef, useState } from 'react';
import { download } from '../../components/download.ts';
import { plural } from '../../components/format.ts';
import { toast } from '../../components/toast.ts';
import { Card } from '../../components/ui.tsx';
import { useSite } from '../../hooks/site.ts';
import { gtmContainer } from './gtm.ts';

export function ExportCard() {
  const site = useSite(),
    key = 'argoz_ga4_' + site.id,
    input = useRef<HTMLInputElement>(null),
    [ga4, setGa4] = useState(() => localStorage.getItem(key) || '');
  const save = (): void => {
    const id = ga4.trim().toUpperCase();
    if (!/^G-[A-Z0-9]{4,}$/.test(id)) {
      input.current?.focus();
      return toast('ID de GA4 no válido: debe empezar con G-', true);
    }
    localStorage.setItem(key, id);
    const { tags, json } = gtmContainer(site.id, id, site);
    if (!tags) return toast('No hay eventos activos para exportar', true);
    download(`argoz-gtm-${site.id}.json`, json, 'application/json');
    toast(`Archivo descargado · ${plural(tags, 'etiqueta', 'etiquetas')}`);
  };
  return (
    <Card
      title="Exportar"
      tip="Descargue un archivo con una etiqueta GA4 por cada evento activo. En GTM: Administrar → Importar contenedor → Combinar."
    >
      <div className="set-row">
        <label htmlFor="ga4" className="muted">
          ID de GA4
        </label>
        <input id="ga4" className="input" placeholder="G-XXXXXXXXXX" ref={input} value={ga4} onChange={e => setGa4(e.target.value)} />
        <button className="btn primary" onClick={save}>
          Descargar archivo
        </button>
      </div>
    </Card>
  );
}
