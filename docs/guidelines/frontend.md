# Frontend

Cómo se construye la interfaz de este proyecto.

## Componentes

<!-- Dónde viven los componentes compartidos y cuándo se crea uno nuevo. -->
- El dashboard usa React y TypeScript, sin router ni gestor de estado ([0011](../adr/0011-typescript-hono-y-react.md)). Está en `src/site/dashboard/`: `components/` (piezas comunes), `features/` (una carpeta por vista), `hooks/` y `api/`. Los estilos son un solo archivo, `src/site/dashboard.css`. Una pieza pasa a `components/` cuando la usan dos vistas.
- Lo que se sirve lo genera `npm run build`: `public/dashboard.js`, `public/dashboard.css` y los trozos de `public/app/`. Tras cambiar un fuente se ejecuta y se versionan el fuente y lo generado: `tests/build.test.js` falla si no coinciden.
- El texto que viene de datos se pinta siempre como texto: sin `dangerouslySetInnerHTML`, `innerHTML` ni `eval` (el linter los rechaza). La política de contenido de `public/_headers` solo admite código propio (`script-src 'self'`): un script, un estilo o un manejador escritos en el HTML no se ejecutan.
- Acceso, equipo y demo se cargan solo cuando hacen falta (`lazy` e `import()`).
- Las direcciones que vienen de datos se abren a través de `src/site/dashboard/links.ts`, que comprueba que son del sitio.
- Se instala como app con `public/argoz.webmanifest`, sin service worker: siempre carga la versión desplegada y no funciona sin conexión.
- Los datos de ejemplo están en `public/demo-data.json`; los sirve `src/site/dashboard/api/demo.ts`, solo en modo demo.
- El script del sitio es TypeScript sin librerías en ejecución, cargado con `async`. Está en `src/site/argoz/`, un módulo por tema, y se sirve en un solo archivo, `public/argoz.js`. `main.ts` decide el orden de arranque; un módulo no hace nada al cargarse: lo hace su función `install…`, después de comprobar la etiqueta.

## Estado

<!-- Cómo se gestiona el estado local y el compartido, y cómo se piden los datos al servidor. -->
- El dashboard pide los datos con `src/site/dashboard/api/client.ts`, el único que llama a `/api/*`. Comprueba cada respuesta, queda ligado a su sitio y cancela lo que ya no hace falta. La sesión va en una cookie `HttpOnly`: el código no la lee ni la guarda.
- Al cambiar de sitio se descarta el estado del anterior.
- Un formulario conserva lo escrito y se bloquea mientras se envía. Si falla, dice qué pasó y qué hacer.
- Con `?demo=1` usa los datos de ejemplo, sin base ni IA.

## Pantallas

- Toda pantalla que pide datos tiene estado de carga, de error con reintento y vacío, y su propio límite de errores: una vista que falla no se lleva a las demás.

## Rendimiento

<!-- Presupuesto de tamaño, carga diferida de rutas e imágenes. -->
- Peso del script servido (`public/argoz.js`), medido el 2026-12-27: 53 398 bytes sin comprimir y 21 360 con gzip.
- Presupuesto de tamaño: `public/argoz.js` pesa como mucho 25 kB con gzip, porque lo descarga cada visitante. `tests/build.test.js` falla si se pasa.

## Compatibilidad

<!-- Navegadores y versiones que se soportan. -->
- No hay una lista de navegadores y versiones soportados. Lo que se sabe es dónde corren las pruebas.
- Las pruebas del script y del dashboard corren en la CI en Chromium, Firefox y WebKit, el motor de Safari. En local se elige con la variable `BROWSER` ([testing](testing.md)).
- Las versiones son las que instala Playwright (la versión está en `package.json`). No se prueba en navegadores más antiguos.
- El script del sitio necesita `fetch`, `URLSearchParams` y ES2015 (Chrome 49, Safari 10.1, Firefox 44 o Edge 17, y posteriores). `npm run build` baja la sintaxis a ES2016, pero no añade métodos: en `src/site/argoz/` y en lo que usa de `src/shared/` no se llama sin comprobarlo a uno más nuevo, como `Object.entries` o `flatMap`.
- El dashboard necesita un navegador actual: Chrome o Edge 111, Firefox 115 o Safari 16.4 (`scripts/build.mjs`).
