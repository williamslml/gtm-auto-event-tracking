# Pruebas

Qué se prueba en este proyecto y cómo.

## Qué se prueba

<!-- Qué lleva prueba siempre (lógica de negocio, rutas de la API) y qué no (código generado, configuración). -->
Siempre: la lectura de valores (números, datos personales, identificadores), las rutas del Worker, la clasificación y lo que el script deja en el `dataLayer`, comprobado con su contenido exacto. No llevan prueba la configuración ni los scripts de `scripts/`, salvo `build.mjs`: `tests/build.test.js` lo ejecuta para comprobar que el script servido sale de su fuente.

`npm test` lo ejecuta todo en local, con datos ficticios. La primera vez hay que instalar el navegador: `npx playwright install --only-shell chromium`. Para repetir las del navegador en Firefox o en el motor de Safari: `npx playwright install firefox webkit` y `npm test` con la variable `BROWSER` en `firefox` o `webkit`.

En GitHub, la CI (`.github/workflows/ci.yml`) ejecuta `npm test` con Node.js 22 en Chromium, Firefox y WebKit, cada uno en su trabajo, en cada solicitud de cambios y en la rama principal. Otro trabajo ejecuta `npm run typecheck` y `npm run lint`. Las pruebas importan archivos `.ts` sin compilarlos: necesitan Node.js 22.18 o posterior.

Para probar a mano:

- Para arrancar en local: `npm ci`, `copy .dev.vars.example .dev.vars` (y completar `.dev.vars` a partir de [.dev.vars.example](../../.dev.vars.example)) y `npm run dev`.
- La tienda de ejemplo en `http://localhost:8787/` y el dashboard en `http://localhost:8787/dashboard`.
- `http://localhost:8787/dashboard?demo=1`: el dashboard con datos de ejemplo, sin base ni IA.
- `AI_MOCK=1` en `.dev.vars`: reglas simples en lugar de la IA.
- `npm run doctor -- <dirección del Worker>`: comprueba una instalación.

## Tipos

| Tipo | Carpeta | Herramienta |
|---|---|---|
| Lógica del catálogo, de las páginas y de la lectura del cuerpo | `tests/catalog.test.js`, `tests/body.test.js` | `node:test` |
| Worker con D1 y KV locales; la IA la responde la prueba | `tests/worker.test.js`, `tests/ai.test.js` | Miniflare |
| Contrato de la API y de las rutas del script: cada dirección, método y papel, con su respuesta exacta | `tests/contract.test.js` | Miniflare |
| Script del sitio en un navegador real | `tests/script-values.test.js`, `tests/script-events.test.js` | Playwright (Chromium; con `BROWSER`, Firefox o WebKit) |
| Una visita completa: contenido y orden del `dataLayer` y de lo que se envía a `/collect` | `tests/script-packets.test.js` | Playwright |
| Recorrido completo y dashboard contra el Worker | `tests/e2e.test.js` | Miniflare y Playwright |
| Acceso: alta del propietario, llaves, sesión, recuperación y los ataques que deben fallar | `tests/auth.test.js` | Miniflare y un dispositivo simulado (`tests/helpers/passkey.js`) |
| Clientes, proyectos, papeles, invitaciones y límites de las rutas públicas | `tests/team.test.js` | Miniflare y varios dispositivos simulados |
| Comodines de las reglas por página | `tests/pages.test.js` | Ninguno |
| `npm run access`: cuándo se niega a cambiar una instalación | `tests/access.test.js` | El comando real, con la respuesta de la instalación simulada |
| Proveedores de IA con clave; cada servicio lo simula la prueba | `tests/providers.test.js` | Miniflare |
| Avisos por webhook cuando un evento cae; el servicio lo simula la prueba | `tests/alerts.test.js` | Miniflare |
| Dashboard en modo demo: qué se ve en cada vista y qué hace cada control | `tests/dashboard.test.js` | Playwright |
| Dashboard contra el Worker cuando algo va mal: fallos al guardar, respuestas tardías, datos dañados, doble pulsación y teclado | `tests/dashboard-safety.test.js` | Miniflare y Playwright |
| Lo que se sirve (`public/argoz.js`, `dashboard.js`, `dashboard.css` y `app/`) coincide con lo que genera `npm run build` desde `src/site/`, sin restos de versiones anteriores | `tests/build.test.js` | `node:test` y esbuild |

Lo común está en `tests/helpers/`: `worker.js` arranca el Worker, `browser.js` sirve páginas pequeñas con el script que se sirve (`public/argoz.js`, el minificado), `shop.js` tiene piezas de tienda y `dashboard.js` sirve `public/` y abre el dashboard, contra el Worker o en modo demo.

## Reglas

- Una ruta nueva se añade en `src/app/routes.ts`: `auth.test.js` las recorre todas y comprueba que ninguna responde sin sesión, y `team.test.js`, que ninguna responde sobre un sitio ajeno.
- El recorrido del primer inicio en el navegador solo se ejecuta en Chromium, el único que simula un dispositivo con huella.
- Cada cambio lleva su prueba, y cada error corregido una prueba que lo reproduce.
- Una prueba por comportamiento, con un nombre que lo describa.
- Sin red real ni servicios externos en las unitarias.
- Para esperar a que algo ocurra (una respuesta, un dato guardado) se espera esa condición, no un tiempo. La espera fija queda para demostrar que algo no ocurre, o que no se repite, dentro de un plazo del propio script.
- Se prueba el código real, nunca una copia de sus funciones.
- Las huellas de `script-values.test.js` no se cambian: si esa prueba falla, las recetas ya aprobadas dejarían de funcionar.
- Las huellas del texto visible de `dashboard.test.js` solo se actualizan en el cambio que regenera los datos de ejemplo (`npm run demo:snapshot`) o que cambia a propósito lo que se ve.
- `tests/fixtures/` guarda lo que responden la API (`contract.json`) y lo que envía el script (`packets.json`). Solo se vuelven a grabar en el cambio que los modifica a propósito: `CONTRACT_WRITE=1 node --test tests/contract.test.js` y `PACKETS_WRITE=1 node --test tests/script-packets.test.js`.
- Comando: `npm test`. Un solo archivo: `node --test tests/worker.test.js`.
