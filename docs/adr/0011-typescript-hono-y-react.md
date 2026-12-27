# 0011. TypeScript en las tres partes, Hono en el Worker y React en el dashboard

| Status | Date |
|---|---|
| Accepted | 2026-12-27 |

Sustituye a [0001](0001-sin-framework-ni-dependencias-en-ejecucion.md).

## Contexto
El Worker, el dashboard y el script crecieron: la API era una función con todas las rutas, los permisos se deducían del nombre de la ruta y el dashboard construía su HTML como texto. Un error de tipos o un permiso olvidado solo se veía al probarlo.

## Decisión
- **Las tres partes, en TypeScript estricto.** Lo que llega de fuera es `unknown` hasta que lo comprueba un validador propio de `src/shared/`.
- **Worker con Hono**, solo para repartir direcciones. Los permisos no dependen de él: una tabla (`src/app/routes.ts`) declara cada ruta y una única puerta (`src/app/door.ts`) la envuelve y la cierra por defecto.
- **Dashboard con React**, sin router ni gestor de estado, y con una política de contenido (CSP) que no admite código en línea.
- **El script de los sitios, sin librerías en ejecución**, dividido en módulos que se empaquetan en un solo archivo. Se carga en sitios de terceros: ahí cada kilobyte cuenta. Cada módulo es código del script anterior, movido: las huellas, los eventos y los paquetes son los mismos.
- Las versiones de las librerías en ejecución son exactas.

## Alternativas
- Next.js: necesita un adaptador para Workers y trae renderizado en servidor, que un panel privado no usa.
- Middleware de Hono con comodines para los permisos: el acceso dependería del orden de registro y de cómo se interpreta cada dirección.
- Una librería de validación o de tipos para el script o la API: los validadores ya existían, con mensajes que entiende quien usa Argoz.
- Vite: esbuild ya empaquetaba lo que se sirve.

## Consecuencias
- `npm run typecheck` forma parte de la CI.
- Las pruebas que importan archivos `.ts` necesitan Node.js 22.18 o posterior. Instalar y desplegar, no.
- El Worker mide unos 70 kB más sin comprimir. El tiempo de `/collect` y `/recipes` es el mismo.
- Hono, React y sus avisos de seguridad se siguen con Dependabot.
- El script pide los mismos navegadores que antes (los que tienen `fetch` y `URLSearchParams`). Como todos entienden ES2015, se sirve con esa sintaxis y pesa 3 kB menos sin comprimir (0,4 kB más con gzip).
- El contrato de la API se sigue manteniendo a mano y lo fija `tests/contract.test.js`.
