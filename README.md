<div align="center">

# Argoz

**Una herramienta que, con IA, observa tu sitio, propone eventos de GA4 y envía al `dataLayer` los que apruebas.**

<p>
  <img src="https://img.shields.io/badge/licencia-MIT-22c55e?style=for-the-badge" alt="Licencia MIT">
  <img src="https://img.shields.io/badge/se_instala_en-tu_Cloudflare-f38020?style=for-the-badge" alt="Se instala en tu cuenta de Cloudflare">
  <img src="https://img.shields.io/badge/IA-tu_ChatGPT-10a37f?style=for-the-badge" alt="Usa tu cuenta de ChatGPT">
</p>

[Instalación](#instalación) · [Uso](#uso) · [Seguridad](#seguridad) · [Desarrollo](#desarrollo)

</div>

---

## Instalación

Necesitas una cuenta de Cloudflare (sirve la gratis), una cuenta de ChatGPT o la clave de otro proveedor de IA y, para instalar desde la terminal, Node.js 22.13 o superior.

```bash
git clone https://github.com/williamslml/gtm-auto-event-tracking.git
cd gtm-auto-event-tracking
npm ci
npx wrangler login
npx wrangler deploy                    # crea la base D1 y el KV en tu cuenta
npm run access -- https://argoz.TU-SUBDOMINIO.workers.dev   # abre el navegador para que quedes como propietario
npm run doctor -- https://argoz.TU-SUBDOMINIO.workers.dev   # comprueba la instalación
```

Sin terminal, usa el botón: Cloudflare copia el proyecto a tu GitHub y te pide el `ADMIN_TOKEN`.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/williamslml/gtm-auto-event-tracking)

La página te pedirá tu nombre y la huella, el rostro o el PIN de tu equipo: así entrarás siempre, sin contraseñas. Guarda los códigos de recuperación que te da. Si instalaste con el botón, abre `/dashboard` y escribe una sola vez ese `ADMIN_TOKEN` para quedar como propietario.

Una vez dentro, conecta ChatGPT en **Ajustes → ChatGPT** ([cómo](docs/specs/argoz/spec.md#66-proveedor-de-ia)) y pon en tu sitio el script de **Ajustes → Instalación**.

Para actualizar, trae los cambios con `git pull https://github.com/williamslml/gtm-auto-event-tracking main` y súbelos a tu copia: Cloudflare vuelve a desplegar solo si usaste el botón; si no, ejecuta también `npx wrangler deploy`. El botón crea un repositorio nuevo, no un fork, así que **Sync fork** no aparece.

## Uso

Navega tu sitio con el script puesto: cada 10 minutos Argoz analiza las acciones nuevas y te las propone como eventos.

| Pantalla | Contenido |
|---|---|
| Eventos → Pendientes | Los eventos propuestos, para revisarlos y aprobarlos |
| Ajustes → ChatGPT | La conexión con tu cuenta, que hace el análisis |
| Ajustes → Conecte su IA | En tres pasos, la clave de Claude, OpenAI, Gemini, OpenRouter, Mistral, DeepSeek, Groq, Grok u otro compatible, además de ChatGPT o en su lugar |
| Ajustes → Instalación | El script para tu sitio |
| Equipo | Solo para el propietario: tus clientes, sus proyectos, y a quién invitas y qué puede ver |
| Ajustes → Argoz como app | Un icono propio en tu ordenador o tu móvil, para abrirlo sin escribir la dirección |
| Ajustes → Acceso | Tus dispositivos, los códigos de recuperación y el cierre de sesión |
| Ajustes → Exportar | Un contenedor de GTM con una etiqueta de GA4 por evento activo |

Las opciones del script, la configuración en GTM y los límites del plan gratis están en la [especificación](docs/specs/argoz/spec.md#5-script-del-cliente).

## Seguridad

Argoz se instala en tu propia cuenta de Cloudflare y usa tu cuenta de ChatGPT o la clave del proveedor de IA que elijas. Los datos de tu sitio, tu base, tu sesión de ChatGPT y tu clave quedan en tu cuenta, salvo los textos de las páginas, que se envían a esa IA sin datos personales para analizarlos.

| Dato | Lugar |
|---|---|
| Elementos, recetas y estadísticas | Base D1 de tu cuenta de Cloudflare |
| Caché de recetas y capturas de elementos nuevos | KV de tu cuenta de Cloudflare |
| Tokens de ChatGPT y clave del proveedor de IA | Tu base, cifrados |
| Textos de las páginas | La IA, sin datos personales: se borran correos, teléfonos y nombres antes de enviarlos |
| Usuarios, llaves públicas y sesiones | Tu base. Tu huella o tu rostro nunca salen de tu dispositivo |
| `ADMIN_TOKEN` | Secreto del Worker en tu cuenta |

Argoz no lee lo que se escribe en los formularios y, de los eventos que tu sitio ya envía al `dataLayer`, solo guarda el nombre y los nombres de los parámetros, nunca sus valores. Los detalles están en [security.md](docs/guidelines/security.md).

## Desarrollo

| Carpeta | Contenido |
|---|---|
| `src/` | Worker: API, IA, recetas y base |
| `public/` | Script del sitio, panel de depuración y dashboard |
| `scripts/` | Construcción, activación y comprobación de una instalación, y datos de la demo |
| `docs/` | Arquitectura, guías, runbooks y especificación |
| `schema.sql` | Tablas de la base, que se crean solas |

Cómo arrancarlo en local está en [testing.md](docs/guidelines/testing.md). Para entender cómo está construido, empieza por [architecture.md](docs/architecture.md); lo pendiente está en [roadmap.md](docs/roadmap.md).

**Licencia:** [MIT](LICENSE).
