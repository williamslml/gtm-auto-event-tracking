# Frontend

Cómo se construye la interfaz de este proyecto.

## Componentes

<!-- Dónde viven los componentes compartidos y cuándo se crea uno nuevo. -->
- Sin framework. El dashboard es un único archivo, `public/dashboard.html`, con sus estilos y su código dentro; los datos de ejemplo están en `public/dashboard-demo.js` y `public/demo-data.json`.
- El script del sitio (`public/argoz.js`) es JavaScript sin dependencias, cargado con `async`.

## Estado

<!-- Cómo se gestiona el estado local y el compartido, y cómo se piden los datos al servidor. -->
- El dashboard pide los datos a `/api/*` con la cabecera `x-admin-token`.
- Con `?demo=1` usa los datos de ejemplo, sin base ni IA.

## Pantallas

- Toda pantalla que pide datos tiene estado de carga, de error y vacío.

## Rendimiento

<!-- Presupuesto de tamaño, carga diferida de rutas e imágenes. -->
Por definir.

## Compatibilidad

<!-- Navegadores y versiones que se soportan. -->
- No hay una lista de navegadores y versiones soportados. Lo que se sabe es dónde corren las pruebas.
- Las pruebas del script y del dashboard corren en Chromium, en la CI y en local. En local se repiten en Firefox y en WebKit, el motor de Safari, con la variable `BROWSER` ([testing](testing.md)).
- Las versiones son las que instala Playwright (la versión está en `package.json`). No se prueba en navegadores más antiguos.
- El script del sitio (`public/argoz.js`) está escrito con `var` y `function`, sin funciones flecha, `let`, `const` ni plantillas de texto.
- El dashboard usa sintaxis y CSS modernos (funciones flecha, `100dvh`, `container-type`): necesita un navegador actual.
