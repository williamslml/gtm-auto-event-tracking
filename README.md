<div align="center">

# GTM Auto Event Tracking · Argoz

**Una herramienta que, con IA, observa tu sitio, propone eventos de GA4 y envía al `dataLayer` los que apruebas.**

*AI auto event tracking for Google Tag Manager and GA4: it detects user interactions on any site and pushes GA4 events to the `dataLayer`, with no manual tagging. Free, open source and self-hosted on your own Cloudflare account.*

<p>
  <img src="https://img.shields.io/badge/licencia-MIT-22c55e?style=for-the-badge" alt="Licencia MIT">
  <img src="https://img.shields.io/badge/se_instala_en-tu_Cloudflare-f38020?style=for-the-badge" alt="Se instala en tu cuenta de Cloudflare">
  <img src="https://img.shields.io/badge/IA-tu_ChatGPT-10a37f?style=for-the-badge" alt="Usa tu cuenta de ChatGPT">
</p>

[Instalación](#instalación) · [Uso](#uso) · [Seguridad](#seguridad) · [Desarrollo](#desarrollo)

</div>

---

## Instalación

Necesitas una cuenta de Cloudflare (sirve la gratis), una cuenta de ChatGPT y, para instalar desde la terminal, Node.js 20 o superior.

```bash
git clone https://github.com/williamslml/gtm-auto-event-tracking.git
cd gtm-auto-event-tracking
npm ci
npx wrangler login
npx wrangler deploy                    # crea la base D1 y el KV en tu cuenta
npx wrangler secret put ADMIN_TOKEN    # la clave del dashboard: larga y difícil de adivinar
npm run doctor -- https://argoz.TU-SUBDOMINIO.workers.dev   # comprueba la instalación
```

Sin terminal, pulsa el botón: Cloudflare copia el proyecto a tu GitHub, crea la base y el almacenamiento y te pide el `ADMIN_TOKEN`.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/williamslml/gtm-auto-event-tracking)

Al terminar, abre la dirección de tu Worker, entra con tu `ADMIN_TOKEN`, pulsa **Conectar** en **Ajustes → ChatGPT** y pon en tu sitio el script de **Ajustes → Instalación**. Al conectar, la pestaña de ChatGPT acaba en `http://127.0.0.1:1455/auth/callback?...` y no carga, es lo esperado: copia esa dirección en el dashboard y pulsa **Completar**.

Para actualizar, pulsa **Sync fork** en tu copia de GitHub si usaste el botón (Cloudflare vuelve a desplegar solo), o ejecuta `git pull` y `npx wrangler deploy`; la base se actualiza sola, sin migraciones.

## Uso

Pones el script en tu sitio y lo navegas: cada 10 minutos Argoz analiza las acciones nuevas y las deja en **Eventos → Pendientes**. Cuando apruebas un evento, se envía al `dataLayer` desde ese momento.

| Parte | Contenido |
|---|---|
| Dashboard | Entras con tu `ADMIN_TOKEN` |
| Ajustes → ChatGPT | La conexión con tu cuenta de ChatGPT, que hace el análisis |
| Ajustes → Instalación | El script: `<script src="…/argoz.js" data-site="mi-sitio" async></script>` |
| `data-site` | Identificador del sitio; se crea solo la primera vez |
| `data-consent="wait"` | Espera el consentimiento de tu banner, Consent Mode, OneTrust o Cookiebot ([consentimiento](docs/specs/argoz/spec.md#57-compatibilidad-con-stacks)) |
| Eventos → Pendientes | Los eventos propuestos, para revisarlos y aprobarlos |
| Ajustes → Exportar | Un contenedor de GTM con una etiqueta de GA4 por evento activo |
| `?argoz_debug=1` | En tu sitio, abre el panel de depuración: qué detecta y qué envía |

Cada evento llega al `dataLayer` con una plantilla fija, así no hace falta un trigger por evento en GTM ni se duplican los que tu sitio ya envía ([configuración en GTM](docs/specs/argoz/spec.md#12-configuración-en-gtm)), y Cloudflare gratis alcanza para sitios pequeños y medianos ([límites](docs/specs/argoz/spec.md#14-rendimiento-y-límites-del-plan-gratuito)).

## Seguridad

Argoz se instala en tu propia cuenta de Cloudflare y usa tu cuenta de ChatGPT. Los datos de tu sitio, tu base y tu sesión de ChatGPT quedan en tu cuenta: no pasan por ningún servidor de terceros.

| Dato | Lugar |
|---|---|
| Elementos, recetas y estadísticas | Base D1 de tu cuenta de Cloudflare |
| Caché de recetas y capturas de elementos nuevos | KV de tu cuenta de Cloudflare |
| Tokens de ChatGPT | Tu base, cifrados |
| Textos de las páginas | La IA, sin datos personales: se borran correos, teléfonos y nombres antes de enviarlos |
| `ADMIN_TOKEN` | Secreto del Worker en tu cuenta |

Argoz no lee lo que se escribe en los formularios y, de los eventos que tu sitio ya envía al `dataLayer`, solo guarda el nombre y los nombres de los parámetros, nunca sus valores. Los detalles están en [security.md](docs/guidelines/security.md).

## Desarrollo

| Carpeta | Contenido |
|---|---|
| `src/` | Worker: API, señales, recetas, IA (`ai.js`), Sign in with ChatGPT (`chatgpt.js`), catálogo de GA4 (`catalog.js`) y base (`schema.js`) |
| `public/` | Script del sitio (`argoz.js`), panel de depuración (`argoz-debug.js`) y dashboard (`dashboard.html`) |
| `scripts/` | Comprobación de una instalación (`doctor.mjs`) y datos de la demo (`demo-snapshot.mjs`) |
| `docs/` | Arquitectura, guías, runbooks y el [diseño completo](docs/specs/argoz/spec.md) |
| `schema.sql` | Tablas de la base; se crean y actualizan solas |

Cómo arrancarlo en local, con la tienda de ejemplo y el dashboard de demostración, está en [testing.md](docs/guidelines/testing.md); el mapa de módulos, en [architecture.md](docs/architecture.md).

**Licencia:** [MIT](LICENSE).
