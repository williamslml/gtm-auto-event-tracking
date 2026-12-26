# Responder a un incidente

| Status | Verified |
|---|---|
| Needs review | Nunca |

<!-- Status: Active o "Needs review" si el sistema cambió y nadie lo ha comprobado. Verified: la última vez que se siguió entero. -->

## Cuándo usarlo

Cuando producción falla o se comporta mal para los usuarios.

## Requisitos previos

Acceso a la cuenta de Cloudflare y sesión en la terminal: `npx wrangler login`.

## Pasos

<!-- Confirmar el alcance, avisar, mitigar (volver atrás con deploy.md si hace falta), resolver y comunicar el cierre. Cada paso con el comando exacto. -->
1. Confirmar el alcance: `npm run doctor -- <dirección del Worker>` y ver los errores en vivo con `npx wrangler tail`.
2. Si empezó con un despliegue, volver atrás con [deploy](deploy.md#volver-atrás).
3. Si un evento envía datos erróneos a GA4, desactivarlo en el dashboard mientras se arregla.
4. Resolver y comunicar el cierre.

## Cómo comprobar que salió bien

El servicio funciona y se comunicó el cierre a quien estaba afectado.

## Si algo falla

No hay equipo de guardia: cada instalación la atiende quien la hizo en su cuenta de Cloudflare.

- Si falla Cloudflare (D1, KV o Workers), mirar <https://www.cloudflarestatus.com> y esperar. El sitio no se ve afectado: el script falla en silencio y usa las recetas que guardó en el navegador.
- Si falla Argoz, abrir un issue en el repositorio con la salida de `npm run doctor` y los errores de `npx wrangler tail`, sin claves ni datos de visitantes.
- Si el script causa un problema en un sitio, quitar su etiqueta de GTM o del HTML. Es lo más rápido y no borra nada: las recetas siguen en la base.

Después, escribir el postmortem en [docs/postmortems/](../postmortems/README.md).
