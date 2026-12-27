# 0007. Sign in with ChatGPT como proveedor de IA, con los tokens cifrados

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
Clasificar necesita un modelo de IA. Quien instala Argoz suele tener ya un plan de ChatGPT y no quiere contratar ni guardar otra clave de API. La sesión de ChatGPT da acceso a ese plan: es un secreto y hay que guardarlo en la base.

## Decisión
El proveedor principal es "Sign in with ChatGPT" (`src/ai/chatgpt.ts`): OAuth con PKCE desde el dashboard y llamadas a la Responses API con `store: false`. Los tokens se guardan en `ai_state` cifrados con AES-GCM, con la clave `TOKEN_KEY` o, si falta, una derivada de `ADMIN_TOKEN`. Como respaldo vale una clave de API de un servicio compatible con chat completions (`LLM_KEY`, `LLM_URL`, `LLM_MODEL`). Desde [0008](0008-otros-proveedores-de-ia-con-clave.md) también vale la clave de otro proveedor, puesta en el dashboard.

## Alternativas
- Solo clave de API: otro secreto y otro gasto para quien instala. Se queda como respaldo.
- Guardar los tokens sin cifrar: quien pudiera leer la base tendría la sesión de ChatGPT.

## Consecuencias
- El análisis usa el plan de quien instala. Con un `429`, Argoz hace una pausa de una hora y sigue.
- OpenAI exige volver a `http://127.0.0.1:1455/auth/callback`, y el Worker no puede escuchar ahí: esa dirección se copia en el dashboard y se pulsa "Completar".
- Si cambia `ADMIN_TOKEN` y no hay `TOKEN_KEY`, los tokens guardados ya no se pueden leer: hay que volver a conectar ChatGPT ([rotate-secrets](../runbooks/rotate-secrets.md)).
- La sesión se renueva sola: al usarla, y con el cron si lleva más de 7 días sin renovarse. Si OpenAI la da por caducada o revocada, se borra y el dashboard pide conectar de nuevo.
- El flujo depende de un servicio externo que puede cambiar; por eso existe el respaldo.
