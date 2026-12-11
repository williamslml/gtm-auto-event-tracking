<div align="center">

# Argoz

**Autotagging con IA para GA4 y Google Tag Manager.**
Observa cómo se usa tu sitio, propone los eventos y, cuando los apruebas, los envía al `dataLayer`.

<p>
  <img src="https://img.shields.io/badge/licencia-MIT-22c55e?style=for-the-badge" alt="Licencia MIT">
  <img src="https://img.shields.io/badge/se_instala_en-tu_Cloudflare-f38020?style=for-the-badge" alt="Se instala en tu cuenta de Cloudflare">
  <img src="https://img.shields.io/badge/IA-tu_ChatGPT-10a37f?style=for-the-badge" alt="Usa tu cuenta de ChatGPT">
</p>

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/TU-USUARIO/argoz)

[Instalación](#instalación) · [Primer uso](#primer-uso) · [En tu sitio](#en-tu-sitio) · [GTM y GA4](#gtm-y-ga4) · [Actualizar](#actualizar) · [Límites](#límites-del-plan-gratis) · [Privacidad](#privacidad) · [Desarrollo](#desarrollo)

</div>

---

Argoz es gratis y se instala **en tu propia cuenta de Cloudflare**. Los datos de tu sitio, tu base y tu sesión de ChatGPT quedan en tu cuenta: no pasan por ningún servidor de terceros.

## Instalación

Necesitas una cuenta de Cloudflare (sirve la gratis) y una cuenta de ChatGPT.

### Con un clic

1. Pulsa **Deploy to Cloudflare** (arriba).
2. Cloudflare copia el proyecto a tu GitHub, crea la base de datos y el almacenamiento, y te pide un valor:
   - **ADMIN_TOKEN**: la clave para entrar al dashboard. Usa una larga y difícil de adivinar.
3. Al terminar, abre la dirección de tu Worker (por ejemplo `https://argoz.TU-SUBDOMINIO.workers.dev`). Te lleva al dashboard.

Las tablas se crean solas la primera vez que se abre.

### Desde la terminal

Requiere Node.js 20 o superior.

```powershell
git clone https://github.com/TU-USUARIO/argoz.git
cd argoz
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put ADMIN_TOKEN
```

`wrangler deploy` crea la base D1 y el KV en tu cuenta. Para verificar la instalación:

```powershell
npm run doctor -- https://argoz.TU-SUBDOMINIO.workers.dev
```

**Recomendado:** protege el dashboard con Cloudflare Access (Zero Trust → Access → Applications) además de la clave.

## Primer uso

1. Abre el dashboard y escribe tu `ADMIN_TOKEN`.
2. **Ajustes → ChatGPT → Conectar.** Inicia sesión en ChatGPT y acepta los permisos. Al terminar, la pestaña va a `http://127.0.0.1:1455/auth/callback?...` y no carga: es lo esperado. Copia esa dirección, pégala en el dashboard y pulsa **Completar**.
3. **Ajustes → Instalación:** copia el script y ponlo en tu sitio (ver abajo).
4. Navega tu sitio. Cada 10 minutos Argoz analiza las acciones nuevas y las deja en **Eventos → Pendientes**.
5. Revisa cada evento y **apruébalo**. Desde ese momento se envía al `dataLayer`.

## En tu sitio

```html
<script src="https://argoz.TU-SUBDOMINIO.workers.dev/argoz.js" data-site="mi-sitio" async></script>
```

| Atributo | Para qué sirve |
|---|---|
| `data-site` | Identificador del sitio. Se crea solo la primera vez. |
| `data-consent="wait"` | Espera a tu banner de cookies. Al aceptar, ejecuta `window.dispatchEvent(new Event('argoz:consent'))`. Argoz también respeta Consent Mode de Google, OneTrust y Cookiebot. |

Para ver qué detecta y qué envía, abre tu sitio con `?argoz_debug=1`: aparece el panel de depuración.

## GTM y GA4

Argoz envía cada evento con una plantilla fija, así no hace falta crear un trigger por evento:

```js
{ event: 'atm_event', event_name: 'generate_lead', event_data: { … } }
{ event: 'atm_ecommerce', event_name: 'purchase', ecommerce: { … } }
```

**Ajustes → Exportar** descarga un contenedor con una etiqueta de GA4 por cada evento activo. En GTM: Administrar → Importar contenedor → Combinar.

Si tu sitio ya envía un evento igual (mismo nombre y parámetros), Argoz no lo duplica y lo marca en el dashboard.

## Actualizar

- **Instalado con el botón:** trae los cambios de este repositorio a tu copia en GitHub (botón **Sync fork**). Cloudflare vuelve a desplegar solo.
- **Desde la terminal:** `git pull` y `npx wrangler deploy`.

La base se actualiza sola: no hay que ejecutar migraciones.

## Límites del plan gratis

Cloudflare gratis alcanza para sitios pequeños y medianos. Los límites que más importan:

| Recurso | Límite gratis | Uso de Argoz |
|---|---|---|
| Peticiones al Worker | 100.000 al día | Unas pocas por visita (script, recetas y envío de señales) |
| Escrituras en KV | 1.000 al día | Caché de recetas (una vez por hora por sitio) y capturas de elementos nuevos |
| Base D1 | 5 GB · 100.000 escrituras al día | Elementos, recetas y estadísticas |

Para sitios con mucho tráfico, el plan Workers Paid (5 USD al mes) quita estos límites.

El análisis usa **tu** plan de ChatGPT. Si llegas al límite de uso, Argoz hace una pausa de una hora y sigue.

## Privacidad

- Argoz no lee lo que se escribe en los formularios y borra datos personales (correos, teléfonos, nombres) antes de enviar textos a la IA.
- De los eventos que tu sitio ya envía al `dataLayer`, solo guarda el nombre y los nombres de los parámetros, nunca sus valores.
- Los tokens de ChatGPT se guardan cifrados en tu base.

## Desarrollo

```powershell
npm install
copy .dev.vars.example .dev.vars
npm run dev
```

- Abre `http://localhost:8787/` para una tienda de ejemplo y `http://localhost:8787/dashboard` para el dashboard.
- `http://localhost:8787/dashboard?demo=1` muestra el dashboard con datos de ejemplo, sin base ni IA.

| Archivo | Contenido |
|---|---|
| `src/index.js` | Worker: API, recepción de señales, recetas y tareas programadas |
| `src/ai.js` | Clasificación con IA, validación y reparación de recetas |
| `src/chatgpt.js` | Sign in with ChatGPT |
| `src/catalog.js` | Catálogo de eventos y parámetros (estándar de GA4) |
| `src/schema.js` · `schema.sql` | Base de datos; se crea y actualiza sola |
| `public/argoz.js` | Script que se instala en el sitio |
| `public/argoz-debug.js` | Panel de depuración (`?argoz_debug=1`) |
| `public/dashboard.html` | Dashboard |
| `BLUEPRINT.md` | Diseño completo |

## Licencia

MIT. Ver [LICENSE](LICENSE).
