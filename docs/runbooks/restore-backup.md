# Restaurar una copia de seguridad

| Status | Verified |
|---|---|
| Needs review | Nunca |

<!-- Status: Active o "Needs review" si el sistema cambió y nadie lo ha comprobado. Verified: la última vez que se siguió entero. -->

## Cuándo usarlo

Cuando se perdieron o se dañaron datos.

## Requisitos previos

- Sesión de Cloudflare en la terminal: `npx wrangler login`.
- La base es D1 (`argoz`), que guarda su historial de los últimos días (Time Travel).

## Pasos

<!-- Elegir la copia, restaurarla primero en un entorno aparte, comprobarla y solo después en producción. Cada paso con el comando exacto. -->
1. Guardar el estado actual por si hay que volver: `npx wrangler d1 export argoz --remote --output=argoz-antes.sql`, fuera del repositorio.
2. Ver el punto de restauración disponible: `npx wrangler d1 time-travel info argoz --timestamp=<fecha ISO>`.
3. Restaurar: `npx wrangler d1 time-travel restore argoz --timestamp=<fecha ISO>`.

## Cómo comprobar que salió bien

<!-- Qué consulta o recuento confirma que los datos son los esperados. -->
`npx wrangler d1 execute argoz --remote --command "select count(*) from elements"` devuelve el recuento esperado y el dashboard muestra los eventos.

## Si algo falla

<!-- A quién avisar y cómo se comunica la pérdida de datos. -->
Por definir.
