# Arquitectura

## Módulos

<!-- Diagrama generado con Archify desde el código real: un nodo por módulo y una flecha por dependencia. -->
<!-- Escrito a mano desde los imports al instalar el estándar: regenéralo con la skill archify. -->

```mermaid
flowchart LR
  source["src/site/argoz.js"] -- "npm run build (scripts/build.mjs)" --> script
  script["public/argoz.js"] -- "/collect · /recipes · /report · /capture" --> index
  debug["public/argoz-debug.js"] --> script
  dsrc["src/site/dashboard.js · dashboard.css"] -- "npm run build" --> dashboard
  dsrc -- "npm run build" --> css
  html["public/dashboard.html"] --> css["public/dashboard.css"]
  html --> dashboard["public/dashboard.js"]
  dashboard -- "/api/*" --> index
  dashboard -- "?demo=1" --> demo["public/dashboard-demo.js"]
  demo --> data["public/demo-data.json"]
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
  index --> alerts["src/alerts.js"]
  api --> alerts
  api --> health["src/health.js"]
  alerts --> health
  alerts --> seal["src/seal.js"]
  alerts --> sites
  alerts --> pages
  health --> pages
  chatgpt --> seal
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
  ai --> aikey["src/aikey.js"]
  repair --> aikey
  api --> aikey
  api --> auth["src/auth.js"]
  api --> routes["src/routes.js"]
  index --> auth
  api --> team["src/team.js"]
  api --> limit["src/limit.js"]
  collect --> limit
  auth --> limit
  team --> auth
  team --> alerts
  capture --> auth
  capture --> routes
  team --> sites
  team --> http
  auth --> http
  auth --> body
  auth --> seal
  auth --> webauthn["@simplewebauthn/server"]
  dashboard -- "al entrar y en Ajustes" --> access["public/access.js · team.js · webauthn.js"]
  access -- "/api/auth/* · /api/team/*" --> index
  aikey --> providers["src/providers.js"]
  aikey --> chatgpt
  aikey --> seal
  llm --> providers
  providers --> http
  providers --> chatgpt
  alerts --> http
  ai --> catalog
  ai --> llm["src/llm.js"]
  ai --> recipe["src/recipe.js"]
  ai --> similarity["src/similarity.js"]
  ai --> examples["src/examples.js"]
  ai --> templates["src/templates.js"]
  ai --> repair["src/repair.js"]
  ai --> conversion["src/conversion.js"]
  ai --> store["src/store.js"]
  llm --> chatgpt
  llm --> prompt["src/prompt.js"]
  prompt --> catalog
  recipe --> catalog
  examples --> pages
  examples --> similarity
  templates --> pages
  templates --> store
  repair --> pages
  repair --> catalog
  repair --> llm
  repair --> recipe
  repair --> store
  conversion --> catalog
  schema --> sql["schema.sql"]
```

| Módulo | Responsabilidad |
|---|---|
| `src/index.js` | Worker: reparte cada petición a su módulo, sirve las recetas y ejecuta las tareas programadas |
| `src/api.js` | API del dashboard (`/api/*`): una función por ruta, con su método y su validación |
| `src/routes.js` | Qué rutas tiene la API, qué métodos acepta cada una y qué papel hace falta |
| `src/auth.js` | Acceso: alta del propietario, llaves de acceso, sesiones, códigos de recuperación y dispositivos |
| `src/team.js` | Clientes, proyectos, personas e invitaciones |
| `src/limit.js` | Límites de las rutas públicas: por conexión y por día |
| `src/collect.js` | Recepción de señales (`/collect`) y avisos de recetas que ya no resuelven (`/report`) |
| `src/capture.js` | Capturas: permiso firmado y recepción de la imagen (`/capture`) |
| `src/sites.js` | Configuración por defecto, lectura y alta de un sitio, nombres de salida |
| `src/http.js` | Cabeceras, respuestas JSON, formatos que se validan y comparación de claves |
| `src/ai.js` | Clasificación por lotes: bloqueo por sitio, herencia por similitud, propuesta de la IA con doble pasada y guardado |
| `src/prompt.js` | Prompt del sistema que recibe la IA |
| `src/llm.js` | Pregunta a la IA elegida: ChatGPT, un proveedor con clave, `LLM_KEY` o reglas de prueba (`AI_MOCK`) |
| `src/aikey.js` | Clave del proveedor de IA puesta en el dashboard, y qué IA responde |
| `src/providers.js` | Tabla de proveedores de IA y sus dos formatos de llamada |
| `src/recipe.js` | Recetas: normalización, validación (problemas que vuelven a la IA) y limpieza |
| `src/similarity.js` | Palabras de un elemento y similitud entre elementos |
| `src/examples.js` | Ejemplos: recetas aprobadas a mano parecidas al elemento |
| `src/templates.js` | Plantillas de página (`/productos/:item`) |
| `src/repair.js` | Reparación de recetas activas que dejan de leer un dato |
| `src/conversion.js` | Confirmación de conversiones y regla contra duplicados |
| `src/store.js` | Escrituras compartidas: configuración del sitio, historial y receta propia |
| `src/chatgpt.js` | Sign in with ChatGPT y cifrado de sus tokens |
| `src/pages.js` | Reglas por página (prioridad, vigilar, ignorar) con comodines |
| `src/body.js` | Lectura con tope del cuerpo de las rutas públicas |
| `src/catalog.js` | Catálogo de eventos y parámetros (estándar de GA4 y propios del sitio) |
| `src/health.js` | Salud de cada evento activo: correcto, con problemas o caído |
| `src/alerts.js` | Avisos por webhook cuando un evento cae |
| `src/seal.js` | Cifrado de los secretos que se guardan en la base |
| `src/schema.js` · `schema.sql` | Crea y actualiza la base sola |
| `src/site/argoz.js` | Fuente del script que se instala en el sitio: observa, ejecuta recetas y envía al `dataLayer` |
| `public/argoz.js` | El mismo script, minificado: es lo que se sirve. Lo genera `npm run build` desde `src/site/argoz.js`; no se edita a mano |
| `scripts/build.mjs` | Genera `public/argoz.js` con esbuild |
| `public/argoz-debug.js` | Panel de depuración (`?argoz_debug=1`) |
| `public/dashboard.html` | Dashboard: el marcado; carga los estilos y el código |
| `src/site/dashboard.css` | Dashboard: los estilos |
| `public/argoz.webmanifest` · `public/icon*` | Nombre e iconos con los que el navegador instala el dashboard como app |
| `src/site/dashboard.js` | Dashboard: el código (vistas, acciones y llamadas a `/api/*`) |
| `public/dashboard.css` · `public/dashboard.js` | Los mismos, minificados: es lo que se sirve. Los genera `npm run build`; no se editan a mano |
| `public/dashboard-demo.js` · `public/demo-data.json` | Modo demo del dashboard (`?demo=1`): responde a `/api/*` con datos de ejemplo |

## Reglas de dependencia

Una carpeta por funcionalidad que cruza interfaz, lógica y datos, respetando las rutas del framework. La interfaz no accede a la base de datos; pasa por la API de su funcionalidad.
