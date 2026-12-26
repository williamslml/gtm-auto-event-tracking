# Arquitectura

## Módulos

<!-- Diagrama generado con Archify desde el código real: un nodo por módulo y una flecha por dependencia. -->
<!-- Escrito a mano desde los imports al instalar el estándar: regenéralo con la skill archify. -->

```mermaid
flowchart LR
  script["public/argoz.js"] -- "/collect · /recipes · /report · /capture" --> index
  debug["public/argoz-debug.js"] --> script
  dashboard["public/dashboard.html"] -- "/api/*" --> index
  index["src/index.js"] --> ai["src/ai.js"]
  index --> chatgpt["src/chatgpt.js"]
  index --> pages["src/pages.js"]
  index --> schema["src/schema.js"]
  index --> catalog["src/catalog.js"]
  index --> api["src/api.js"]
  index --> collect["src/collect.js"]
  index --> capture["src/capture.js"]
  index --> sites["src/sites.js"]
  index --> http["src/http.js"]
  api --> ai
  api --> chatgpt
  api --> pages
  api --> catalog
  api --> sites
  api --> capture
  api --> http
  collect --> body["src/body.js"]
  collect --> pages
  collect --> sites
  collect --> http
  capture --> body
  capture --> http
  sites --> pages
  sites --> http
  ai --> pages
  ai --> chatgpt
  ai --> catalog
  schema --> sql["schema.sql"]
```

| Módulo | Responsabilidad |
|---|---|
| `src/index.js` | Worker: reparte cada petición a su módulo, sirve las recetas y ejecuta las tareas programadas |
| `src/api.js` | API del dashboard (`/api/*`): una función por ruta, con su método y su validación |
| `src/collect.js` | Recepción de señales (`/collect`) y avisos de recetas que ya no resuelven (`/report`) |
| `src/capture.js` | Capturas: permiso firmado y recepción de la imagen (`/capture`) |
| `src/sites.js` | Configuración por defecto, lectura y alta de un sitio, nombres de salida |
| `src/http.js` | Cabeceras, respuestas JSON, formatos que se validan y comparación de claves |
| `src/ai.js` | Clasificación con IA, validación y reparación de recetas |
| `src/chatgpt.js` | Sign in with ChatGPT y cifrado de sus tokens |
| `src/pages.js` | Reglas por página (prioridad, vigilar, ignorar) con comodines |
| `src/body.js` | Lectura con tope del cuerpo de las rutas públicas |
| `src/catalog.js` | Catálogo de eventos y parámetros (estándar de GA4 y propios del sitio) |
| `src/schema.js` · `schema.sql` | Crea y actualiza la base sola |
| `public/argoz.js` | Script que se instala en el sitio: observa, ejecuta recetas y envía al `dataLayer` |
| `public/argoz-debug.js` | Panel de depuración (`?argoz_debug=1`) |
| `public/dashboard.html` | Dashboard |

## Reglas de dependencia

Una carpeta por funcionalidad que cruza interfaz, lógica y datos, respetando las rutas del framework. La interfaz no accede a la base de datos; pasa por la API de su funcionalidad.
