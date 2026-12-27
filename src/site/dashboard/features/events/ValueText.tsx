import { isNumber, obj } from '../../../../shared/guards.ts';
import { plural } from '../../components/format.ts';
import { Muted } from '../../components/ui.tsx';
import { known } from './simulate.ts';

// Un valor de ejemplo: entre comillas si es texto; de una lista de productos, el primero y cuántos más hay.
export function ValueText({ value }: { value: unknown }) {
  if (!known(value)) return <span className="dl-unk">al disparar</span>;
  if (!Array.isArray(value)) return <b>{isNumber(value) ? value : `“${String(value)}”`}</b>;
  const first = obj(value[0]),
    name = known(first.item_name) ? first.item_name : first.item_id;
  return known(name) ? (
    <>
      <b>{`“${String(name)}”`}</b>
      {value.length > 1 && <Muted>{` +${value.length - 1}`}</Muted>}
    </>
  ) : (
    plural(value.length, 'producto', 'productos')
  );
}
