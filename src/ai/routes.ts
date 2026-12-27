// La IA de la instalación: clasificar ahora, clave propia de un proveedor y conexión con ChatGPT (docs/specs/argoz/spec.md, 6.6).
import type { Panel } from '../app/door.ts';
import { catalogFor } from '../catalog/catalog.ts';
import { deny, J } from '../platform/http.ts';
import { messageOf } from '../shared/guards.ts';
import * as chatgpt from './chatgpt.ts';
import { classify } from './classify.ts';
import { aiStatus, models, removeKey, saveKey, setFirst, setModel, testKey } from './key.ts';

type Run = (p: Panel) => Promise<Response>;
// Un fallo del servicio de IA se responde con su motivo.
const orDeny =
  (status: number, run: Run): Run =>
  async p => {
    try {
      return await run(p);
    } catch (e) {
      return deny(status, messageOf(e));
    }
  };

export const classifyNow: Run = async ({ env, site }) => J({ classified: await classify(env, site) });

// ---- Clave propia ----
export const readKey: Run = async ({ env }) => J(await aiStatus(env));
// Una cosa cada vez: { provider, key, url } guarda la clave, { model } elige el modelo, { first } dice cuál va primero y
// { provider: null } quita la clave.
export const changeKey = orDeny(400, async ({ env, body }) => {
  let found;
  if (body.provider === null) await removeKey(env);
  else if (body.provider !== undefined) found = await saveKey(env, body);
  else if (body.model !== undefined) await setModel(env, body.model);
  else await setFirst(env, body.first);
  return J({ ...(await aiStatus(env)), ...(found ? { models: found } : {}) });
});
// Prueba la clave guardada con un botón de ejemplo.
export const tryKey = orDeny(502, async ({ env, site }) => J(await testKey(env, catalogFor(site.config))));
export const listModels = orDeny(502, async ({ env }) => J(await models(env)));

// ---- ChatGPT ----
export const chatgptStatus = orDeny(400, async ({ env }) => J(await chatgpt.status(env)));
// Las demás solo con POST. Se comprueba aquí, y no en la tabla, porque esta respuesta no lleva la cabecera Allow.
const posted = (run: Run): Run => {
  const safe = orDeny(400, run);
  return p => (p.req.method === 'POST' ? safe(p) : deny(405, 'método no permitido'));
};
export const chatgptStart = posted(async ({ env }) => J({ url: await chatgpt.start(env) }));
export const chatgptFinish = posted(async ({ env, body }) => J(await chatgpt.finish(env, body.url)));
export const chatgptModel = posted(async ({ env, body }) => {
  await chatgpt.setModel(env, body.model);
  return J(await chatgpt.status(env));
});
export const chatgptModels = posted(async ({ env }) => J(await chatgpt.refreshModels(env)));
export const chatgptDisconnect = posted(async ({ env }) => J(await chatgpt.disconnect(env)));
