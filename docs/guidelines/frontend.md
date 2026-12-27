# Frontend

Cómo se construye la interfaz de este proyecto.

## Componentes

<!-- Dónde viven los componentes compartidos y cuándo se crea uno nuevo. -->
- Sin framework. El dashboard son tres archivos: `public/dashboard.html` (solo el marcado), `src/site/dashboard.css` (todos los estilos) y `src/site/dashboard.js` (todo el código). Los dos últimos se sirven minificados desde `public/`, generados con `npm run build`; tras cambiarlos se ejecuta `npm run build` y se versionan el fuente y lo generado. No se escriben `<style>` ni `<script>` con contenido dentro del HTML.
- `dashboard.js` es un script clásico, cargado al final del `<body>`: sus funciones son globales porque los manejadores en línea del marcado (`onclick="go('settings')"`) las llaman por su nombre. No se carga con `type="module"`.
- Se instala como app con `public/argoz.webmanifest`, sin service worker: siempre carga la versión desplegada y no funciona sin conexión.
- Los datos de ejemplo están en `public/dashboard-demo.js` y `public/demo-data.json`; `dashboard.js` los pide solo en modo demo.
- El script del sitio es JavaScript sin dependencias, cargado con `async`. Se escribe en `src/site/argoz.js`, legible y con sus comentarios; lo que se sirve, `public/argoz.js`, es ese fuente minificado con `npm run build`. Tras cambiar el fuente se ejecuta `npm run build` y se versionan los dos archivos: `tests/build.test.js` falla si no coinciden.

## Estado

<!-- Cómo se gestiona el estado local y el compartido, y cómo se piden los datos al servidor. -->
- El dashboard pide los datos a `/api/*` con la cookie de la sesión. Es `HttpOnly`: el código no la lee ni la guarda.
- Con `?demo=1` usa los datos de ejemplo, sin base ni IA.

## Pantallas

- Toda pantalla que pide datos tiene estado de carga, de error y vacío.

## Rendimiento

<!-- Presupuesto de tamaño, carga diferida de rutas e imágenes. -->
- Peso del script servido (`public/argoz.js`), medido el 2026-12-26: 56 354 bytes (55,0 KiB) sin comprimir y 20 936 bytes (20,4 KiB) con gzip. Antes de minificarlo eran 81 691 bytes y 31 604 con gzip.
- Presupuesto de tamaño: `public/argoz.js` pesa como mucho 25 kB con gzip, porque lo descarga cada visitante. `tests/build.test.js` falla si se pasa.

## Compatibilidad

<!-- Navegadores y versiones que se soportan. -->
- No hay una lista de navegadores y versiones soportados. Lo que se sabe es dónde corren las pruebas.
- Las pruebas del script y del dashboard corren en la CI en Chromium, Firefox y WebKit, el motor de Safari. En local se elige con la variable `BROWSER` ([testing](testing.md)).
- Las versiones son las que instala Playwright (la versión está en `package.json`). No se prueba en navegadores más antiguos.
- El script del sitio (`public/argoz.js`) está escrito con `var` y `function`, sin funciones flecha, `let`, `const` ni plantillas de texto.
- El dashboard usa sintaxis y CSS modernos (funciones flecha, `100dvh`, `container-type`): necesita un navegador actual.
