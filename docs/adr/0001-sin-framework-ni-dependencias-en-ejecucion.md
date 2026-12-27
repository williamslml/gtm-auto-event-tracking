# 0001. Sin framework ni dependencias en tiempo de ejecución

| Status | Date |
|---|---|
| Superseded by [0011](0011-typescript-hono-y-react.md) | 2026-12-26 |

## Contexto
El script se carga en sitios de terceros y no puede pesar ni romper nada. El Worker corre en el plan gratuito de Cloudflare, con poco tiempo de CPU por petición. Lo instala una sola persona, que también lo mantiene.

## Decisión
Todo es JavaScript en módulos ES, sin framework y sin dependencias en tiempo de ejecución. `package.json` solo tiene dependencias de desarrollo (`wrangler`, `miniflare` y `playwright`).

## Alternativas
- Un framework de rutas para el Worker: añade una dependencia que actualizar para repartir unas pocas rutas, que hoy resuelve una cadena de `if` en `src/index.js`.
- Un framework de interfaz para el dashboard: obliga a un paso de compilación. Hoy el dashboard solo se minifica: su marcado se sirve tal cual, y su código y sus estilos (`src/site/dashboard.js` y `dashboard.css`) pasan por `npm run build`.
- Una librería de validación: cada ruta valida a mano lo que recibe ([security](../guidelines/security.md)).

## Consecuencias
- No hay paso de compilación: lo que está en `src/` y `public/` es lo que se despliega.
- Las rutas, la validación y el cifrado se escriben a mano, con las API de la plataforma (`fetch`, `crypto.subtle`).
- El contrato de la API no se puede generar: se mantiene a mano en [openapi.json](../api/openapi.json).
- Hay una excepción: la librería que comprueba las llaves de acceso ([0009](0009-acceso-con-llaves-y-sesiones-propias.md)).
- Una dependencia nueva en ejecución cambia esta decisión y se justifica en la solicitud de cambios.
