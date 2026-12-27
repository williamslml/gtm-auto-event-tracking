# Arquitectura

## Módulos

<!-- Diagrama generado con Archify desde el código real: un nodo por módulo y una flecha por dependencia. -->
<!-- Escrito a mano desde los imports al instalar el estándar: regenéralo con la skill archify. -->

```mermaid
flowchart LR
  source["src/site/argoz"] -- "npm run build (scripts/build.mjs)" --> script
  script["public/argoz.js"] -- "/collect · /recipes · /report · /capture" --> index
  debug["public/argoz-debug.js"] --> script
  shared --> source
  shared --> dsrc
  dsrc["src/site/dashboard"] -- "npm run build" --> dashboard
  dcss["src/site/dashboard.css"] -- "npm run build" --> css
  dsrc --> react["react · react-dom"]
  html["public/dashboard.html"] --> css["public/dashboard.css"]
  html --> dashboard["public/dashboard.js"]
  dashboard -- "/api/*" --> index
  dashboard -- "al entrar, en Equipo y con ?demo=1" --> chunks["public/app"]
  chunks -- "/api/auth/* · /api/team/*" --> index
  chunks --> data["public/demo-data.json"]
  index["src/index.js"] --> app["src/app"]
  app --> hono["hono"]
  app --> acc["src/access"]
  app --> team["src/team"]
  app --> sites["src/sites"]
  app --> events["src/events"]
  app --> health["src/health"]
  app --> ai["src/ai"]
  app --> catalog["src/catalog"]
  app --> recipes["src/recipes"]
  app --> signals["src/signals"]
  app --> captures["src/captures"]
  acc --> webauthn["@simplewebauthn/server"]
  captures --> acc
  team --> acc
  team --> health
  team --> sites
  sites --> acc
  sites --> catalog
  catalog --> recipes
  catalog --> sites
  recipes --> catalog
  recipes --> sites
  events --> recipes
  events --> sites
  health --> ai
  health --> signals
  health --> sites
  signals --> sites
  ai --> catalog
  ai --> recipes
  ai --> sites
  platform["src/platform"] --> shared["src/shared"]
  platform --> sql["schema.sql"]
```

| Módulo | Responsabilidad |
|---|---|
| `src/index.js` | Entrada del Worker: solo exporta `src/app/worker.ts` |
| `src/app` | La tabla de rutas (`routes.ts`), la puerta que comprueba quién pide cada una (`door.ts`) y las tareas programadas (`worker.ts`) |
| `src/access` | Llaves de acceso, sesiones, códigos de recuperación, invitaciones y dispositivos |
| `src/team` | Clientes, proyectos, personas e invitaciones, y qué se retira al cambiarlos (`scope.ts`) |
| `src/sites` | Sitios: alta, configuración, nombres de salida, reglas por página e historial |
| `src/events` | Elementos y eventos del dashboard, y lo que una persona decide sobre ellos |
| `src/health` | Salud de cada evento activo, caídas, actividad y avisos por webhook |
| `src/signals` | Recepción de señales (`/collect`) y avisos de recetas que ya no leen un dato (`/report`) |
| `src/recipes` | Recetas: normalización, problemas que vuelven a la IA, limpieza y lo que lee el script (`/recipes`) |
| `src/catalog` | Catálogo de eventos y parámetros (estándar de GA4 y propios del sitio) |
| `src/captures` | Capturas: permiso firmado y recepción de la imagen (`/capture`) |
| `src/ai` | Clasificación por lotes, herencia por similitud, reparación, prompt, ChatGPT y proveedores con clave |
| `src/platform` | Base, cifrado, límites, cuerpo con tope, respuestas y registros |
| `src/shared` | Tipos y validadores comunes al Worker, al dashboard y al script |
| `schema.sql` | Lo aplica `src/platform/schema.ts`: crea y actualiza la base sola |
| `src/site/argoz` | Script que se instala en el sitio, en módulos por tema: observa, ejecuta recetas y envía al `dataLayer`. `main.ts` decide el orden de arranque; nada toca la página antes de `install()` |
| `public/argoz.js` | Esos módulos en un solo archivo minificado: es lo que se sirve. Lo genera `npm run build`; no se edita a mano |
| `scripts/build.mjs` | Genera con esbuild lo que se sirve desde `src/site/`, y borra de `public/app/` lo de versiones anteriores |
| `public/argoz-debug.js` | Panel de depuración (`?argoz_debug=1`) |
| `public/dashboard.html` | Dashboard: la página, sin contenido propio; carga los estilos y el código |
| `public/_headers` | Las cabeceras de seguridad de lo que se sirve, con la política de contenido (CSP) |
| `src/site/dashboard.css` | Dashboard: los estilos |
| `public/argoz.webmanifest` · `public/icon*` | Nombre e iconos con los que el navegador instala el dashboard como app |
| `src/site/dashboard` | Dashboard en React: `api/` (el único cliente de la API y sus validadores), `components/` (piezas comunes), `features/` (una carpeta por vista) y `hooks/` |
| `public/dashboard.css` · `public/dashboard.js` · `public/app` | Lo que se sirve del dashboard, minificado. En `app/`, lo que solo se carga cuando hace falta: acceso, equipo y demo. Los genera `npm run build`; no se editan a mano |
| `public/demo-data.json` | Datos de ejemplo del modo demo (`?demo=1`), que responde a `/api/*` sin servidor (`src/site/dashboard/api/demo.ts`) |

## Reglas de dependencia

- Todos los módulos del Worker pueden usar `src/platform` y `src/shared`; el diagrama no dibuja esas flechas. Ellos no usan ningún otro.
- Ningún archivo importa, ni siquiera a través de otros, uno que lo importa a él.
- El dashboard y el script solo comparten código con el Worker a través de `src/shared`.
- Las rutas de una funcionalidad (`routes.ts`) no comprueban permisos: los declara la tabla de `src/app/routes.ts`.
Una carpeta por funcionalidad que cruza interfaz, lógica y datos, respetando las rutas del framework. La interfaz no accede a la base de datos; pasa por la API de su funcionalidad.
