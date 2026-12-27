# 0008. Otros proveedores de IA con clave, junto a ChatGPT

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
La IA principal es la cuenta de ChatGPT ([0007](0007-sign-in-with-chatgpt-con-tokens-cifrados.md)). Quien no la tiene, o llega al límite de su plan, solo podía poner una clave en los secretos del Worker, desde la terminal y para servicios compatibles con OpenAI.

## Decisión
Una tabla de proveedores en `src/ai/providers.ts` y una clave por instalación, que se pone en Ajustes. Hay dos formatos de llamada: chat completions, que comparten casi todos, y la API de mensajes de Claude. ChatGPT no cambia y va primero; se puede invertir el orden. Si el primero no está disponible, responde el otro, y al final queda `LLM_KEY`.

## Alternativas
- Una librería que unifique proveedores, o el SDK de cada uno: añade dependencias en ejecución, que este proyecto no usa ([0001](0001-sin-framework-ni-dependencias-en-ejecucion.md)).
- Claude por su modo compatible con OpenAI: no guarda en caché el prompt del sistema, que se repite en cada elemento.
- Varias claves a la vez: más pantalla y más secretos para un caso poco común. OpenRouter ya da acceso a muchos modelos con una sola.

## Consecuencias
- Añadir un proveedor es añadir una fila a la tabla; `tests/providers.test.js` lo prueba solo.
- La clave se guarda cifrada, como los tokens de ChatGPT, y no vuelve al navegador. Si cambia `ADMIN_TOKEN` sin `TOKEN_KEY`, hay que guardarla otra vez.
- Los modelos recomendados (`src/ai/providers.ts`) y los enlaces e instrucciones de cada página de claves (`src/site/dashboard/features/settings/providers.ts`) dependen de cada proveedor: hay que revisarlos de vez en cuando. Si un modelo recomendado desaparece, se pide elegir otro.
- El uso se cobra en la cuenta de ese proveedor, y los textos que se clasifican se le envían a él.
- Las pruebas simulan cada servicio. Si un proveedor cambia su API, se nota al usarlo: el dashboard muestra el error.
- El prompt está afinado con ChatGPT: otro modelo puede proponer peor, y por eso las propuestas las sigue decidiendo una persona.
