# Desplegar

| Status | Verified |
|---|---|
| Needs review | Nunca |

<!-- Status: Active o "Needs review" si el sistema cambió y nadie lo ha comprobado. Verified: la última vez que se siguió entero. -->

## Cuándo usarlo

Para llevar una versión a un entorno (pruebas o producción).

## Requisitos previos

- Node.js 22.13 o superior.
- Sesión de Cloudflare en la terminal: `npx wrangler login`.
- Para producción, `wrangler.prod.toml` (no se sube al repositorio).

## Pasos

1. Instalar las dependencias: `npm ci`.
2. Probar antes en el entorno de prueba: `npm run deploy:test`. Es otro Worker (`argoz-test`), con su base y su KV, que Cloudflare crea la primera vez.
3. Desplegar en producción:
   - Si hay `wrangler.prod.toml`: `npm run deploy:prod`.
   - Si no: `npm run deploy`. **Los dos usan el nombre `argoz`**: en una cuenta que ya tiene producción, `npm run deploy` también la sobrescribe.
4. La primera vez, activar la instalación: `npm run access -- https://argoz.TU-SUBDOMINIO.workers.dev` (en el entorno de prueba, con su dirección y `-c wrangler.test.toml`; con un dominio propio, añadiendo `--dominio-propio`). Abre en el navegador un enlace de un solo uso, y quien lo abre queda como propietario. Hasta entonces el dashboard dice que falta activarlo. Conviene decidir antes la dirección definitiva: las llaves de acceso solo valen en ella.
5. Si la instalación ya existía con la clave compartida (`ADMIN_TOKEN`), activarla justo después de desplegar: hasta entonces, quien tenga esa clave puede quedar como propietario. Después, cambiar la clave ([rotate-secrets](rotate-secrets.md)), porque una versión antigua la volvería a aceptar.
6. En `wrangler.prod.toml`, comprobar que están `preview_urls = false`, `[[ratelimits]]` y, solo en el plan gratis, `DAILY_ROWS`, como en `wrangler.toml`. Sobre `preview_urls`: sin eso, una versión antigua puede seguir abierta en otra dirección con la misma base.

La base no necesita migraciones: se actualiza sola al arrancar.

## Cómo comprobar que salió bien

`npm run doctor -- https://argoz.TU-SUBDOMINIO.workers.dev` (o `argoz-test.…`) y abrir el dashboard. En el de prueba, además, instalar el script en un sitio de prueba y seguir un evento entero: que se detecte, que la IA lo proponga, aprobarlo y verlo llegar al `dataLayer`.

## Volver atrás

`npx wrangler rollback` (en el entorno de prueba, con `-c wrangler.test.toml`) vuelve a la versión anterior del Worker. Los cambios de la base no se deshacen, pero solo suman tablas o columnas, así que la versión anterior sigue funcionando. **Una versión anterior a las llaves de acceso vuelve a dejar entrar a quien tenga `ADMIN_TOKEN`**: si la clave se compartió, hay que cambiarla antes de volver atrás. Si se perdieron datos, se restaura con [restore-backup](restore-backup.md).

## Si algo falla

Volver atrás con el apartado anterior y abrir un incidente si afecta a usuarios ([incident-response](incident-response.md)).
