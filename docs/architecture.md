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
  index --> body["src/body.js"]
  ai --> pages
  ai --> chatgpt
  ai --> catalog
  schema --> sql["schema.sql"]
```

| Módulo | Responsabilidad |
|---|---|
| `src/index.js` | Worker: API del dashboard, recepción de señales, recetas, capturas y tareas programadas |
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
