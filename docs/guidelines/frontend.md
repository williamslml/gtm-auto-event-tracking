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
Por definir.
