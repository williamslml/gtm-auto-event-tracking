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

Escalar a: Por definir. <!-- Quién y por qué canal. --> Después, escribir el postmortem en docs/postmortems/.
