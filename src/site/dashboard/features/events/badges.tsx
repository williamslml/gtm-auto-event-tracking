import type { Duplicates, SiteData } from '../../api/site.ts';
import { Badge } from '../../components/ui.tsx';
import type { Filter } from '../../hooks/panel.ts';
import { conflictOf, groupHealth, hasDoubt, healthOf, isIncomplete, isOn, type Conflict, type Group } from './groups.ts';
import type { Item } from '../../api/site.ts';
import { HEALTH } from './labels.ts';

export function ConflictBadge({ conflict: { name, same }, policy, inside }: { conflict: Conflict; policy: Duplicates; inside?: boolean }) {
  const why =
    policy === 'replace'
      ? `El sitio también envía “${name}” y Argoz lo envía igualmente. Desactiva el del sitio para no contarlo dos veces.`
      : same
        ? `El sitio ya envía “${name}” con los mismos parámetros. Argoz no lo duplica en la página, pero conviene descartarlo aquí.`
        : `El sitio envía “${name}” con otros parámetros. Revisa si es el mismo evento antes de aprobarlo.`;
  return (
    <Badge tone={same ? 'red' : 'amber'} tip={why} inside={inside}>
      {same ? 'Duplicado' : 'Similar'}
    </Badge>
  );
}
const DoubtBadge = ({ active, inside }: { active: boolean; inside?: boolean }) => (
  <Badge
    tone="amber"
    inside={inside}
    tip={
      active
        ? 'La receta activa dejó de leer un dato: elige si usas la nueva'
        : 'La IA propuso dos eventos distintos para esta acción: elige cuál usar'
    }
  >
    Por decidir
  </Badge>
);

// Una etiqueta por fila, la más importante: primero los problemas (rojo), luego lo que requiere tu acción (ámbar) y luego lo informativo.
export function GroupBadge({ group: g, tab, site }: { group: Group; tab: Filter; site: SiteData }) {
  const conflict = conflictOf(g, site.health),
    health = tab === 'active' ? groupHealth(g, site.states) : null,
    duplicate = conflict && <ConflictBadge conflict={conflict} policy={site.config.duplicate_policy} inside />;
  if (g.proposed.some(i => isIncomplete(i, site.catalog)))
    return (
      <Badge inside tone="red" tip="Falta un parámetro obligatorio: no se enviará">
        Incompleto
      </Badge>
    );
  if (conflict?.same) return duplicate;
  if (health?.state === 'caido')
    return (
      <Badge inside tone="red" tip={health.reason}>
        {HEALTH.caido[0]}
      </Badge>
    );
  if (g.on.some(hasDoubt)) return <DoubtBadge active inside />;
  if (g.proposed.some(hasDoubt)) return <DoubtBadge active={false} inside />;
  if (g.proposed.length && duplicate) return duplicate;
  if (health?.state === 'problemas')
    return (
      <Badge inside tone="amber" tip={health.reason}>
        {HEALTH.problemas[0]}
      </Badge>
    );
  if (tab === 'review' && g.on.length && g.proposed.length)
    return (
      <Badge inside tone="amber" tip="El evento ya está activo; hay ubicaciones nuevas por revisar">
        Pendiente
      </Badge>
    );
  return !g.proposed.length && !g.on.length && g.analyzing.length ? <Badge>En análisis</Badge> : null;
}
// Lo mismo, para una sola ubicación.
export function ItemBadge({ item, site }: { item: Item; site: SiteData }) {
  if (hasDoubt(item)) return <DoubtBadge active={isOn(item)} />;
  if (isIncomplete(item, site.catalog)) return <Badge tone="red">Incompleto</Badge>;
  const health = healthOf(item, site.states),
    [label, tone] = HEALTH[health.state];
  return isOn(item) && health.state !== 'ok' ? (
    <Badge tone={tone} tip={health.reason}>
      {label}
    </Badge>
  ) : null;
}
