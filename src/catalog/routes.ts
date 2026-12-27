// Catálogo de eventos y parámetros: estándar GA4 (fijo) + propio del sitio (editable). La IA solo usa lo que está aquí.
import type { Panel } from '../app/door.ts';
import { deny, J } from '../platform/http.ts';
import { bust, saveKeys } from '../sites/data.ts';
import { catalogFor, validateCustom } from './catalog.ts';
import { ITEM_FIELDS, STD_EVENTS, STD_PARAMS } from './standard.ts';

export const readCatalog = ({ site }: Panel): Response =>
  J({
    standard: { events: STD_EVENTS, params: STD_PARAMS, item_fields: ITEM_FIELDS },
    custom: site.config.catalog || { events: {}, params: {}, disabled: [] },
    effective: catalogFor(site.config)
  });
export async function saveCatalog({ env, db, site, body }: Panel): Promise<Response> {
  const wrong = validateCustom(body);
  if (wrong.length) deny(400, wrong.join(' · '));
  await saveKeys(db, site.id, { catalog: { events: body.events || {}, params: body.params || {}, disabled: body.disabled || [] } });
  await bust(env, site.id);
  return J({ ok: 1 });
}
