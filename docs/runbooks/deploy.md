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
2. Desplegar:
   - Entorno por defecto: `npm run deploy`.
   - Producción: `npm run deploy:prod`.
3. La primera vez, guardar la clave del dashboard: `npx wrangler secret put ADMIN_TOKEN`.

La base no necesita migraciones: se actualiza sola al arrancar.

## Cómo comprobar que salió bien

`npm run doctor -- https://argoz.TU-SUBDOMINIO.workers.dev` y abrir el dashboard.

## Volver atrás

`npx wrangler rollback` vuelve a la versión anterior del Worker. Los cambios de la base no se deshacen, pero solo suman tablas o columnas, así que la versión anterior sigue funcionando. Si se perdieron datos, se restaura con [restore-backup](restore-backup.md).

## Si algo falla

Volver atrás con el apartado anterior y abrir un incidente si afecta a usuarios ([incident-response](incident-response.md)).
