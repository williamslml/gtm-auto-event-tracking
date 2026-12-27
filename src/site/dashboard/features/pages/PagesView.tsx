// Páginas: cuáles se miden.
import { useState } from 'react';
import type { PageRule } from '../../../../shared/page-rules.ts';
import { toast } from '../../components/toast.ts';
import { Badge, Muted, PageHead, Switch } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';

const TYPES: Record<string, string> = {
  home: 'Inicio',
  listado: 'Listado',
  producto: 'Producto',
  carrito: 'Carrito',
  checkout: 'Pago',
  confirmacion: 'Confirmación',
  articulo: 'Artículo',
  contacto: 'Contacto',
  cuenta: 'Cuenta',
  busqueda: 'Búsqueda',
  otra: 'Otra'
};
export function PagesView() {
  const { items, pages, api, update } = useSite(),
    { run, canEdit } = usePanel(),
    [saving, setSaving] = useState<PageRule[] | null>(null), // se ve lo elegido mientras se guarda; si falla, vuelve lo guardado
    rules = saving || pages.rules;
  const types = new Map(items.filter(i => i.ctx.tag === 'route' && i.section).map(i => [i.ctx.path, i.section]));
  // Las páginas vistas y las reglas que no son de ninguna en concreto.
  const patterns = [...new Set([...pages.paths.map(p => p.path), ...pages.rules.map(r => r.pattern)])];

  const measure = (pattern: string, on: boolean): void => {
    const rule = pages.rules.find(r => r.pattern === pattern) || { pattern },
      next = [...pages.rules.filter(r => r.pattern !== pattern), { ...rule, ignore: !on }].filter(r => r.priority || r.watch || r.ignore);
    void run(async () => {
      setSaving(next);
      try {
        await api.saveRules(next);
        toast('Ajuste guardado');
        const fresh = await api.pages().catch(() => null); // ya está guardado: si no llega, vale lo elegido
        update(now => ({ pages: fresh || { ...now.pages, rules: next } }));
      } finally {
        setSaving(null);
      }
    });
  };
  return (
    <div className="page">
      <PageHead title="Páginas" tip="Todas se miden por defecto. Desactiva las que no quieras medir." />
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Página</th>
              {types.size > 0 && <th>Tipo</th>}
              <th className="narrow">Medir</th>
            </tr>
          </thead>
          <tbody>
            {patterns.map(pattern => {
              const type = types.get(pattern);
              return (
                <tr key={pattern}>
                  <td>
                    <span className="mono small">{pattern}</span>
                  </td>
                  {types.size > 0 && <td>{type ? <Badge>{TYPES[type] || type}</Badge> : <Muted>—</Muted>}</td>}
                  <td>
                    <Switch
                      label={`Medir ${pattern}`}
                      checked={!rules.find(r => r.pattern === pattern)?.ignore}
                      disabled={!canEdit}
                      onChange={on => measure(pattern, on)}
                    />
                  </td>
                </tr>
              );
            })}
            {!patterns.length && (
              <tr>
                <td colSpan={3} className="empty">
                  Sin páginas.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
