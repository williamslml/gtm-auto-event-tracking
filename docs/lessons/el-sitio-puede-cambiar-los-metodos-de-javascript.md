# El sitio que carga el script puede haber cambiado los métodos de JavaScript

| Status | Date | Occurrences |
|---|---|---|
| Active | 2026-12-27 | 1 |

## Cuándo aplica
Al escribir o pasar a una sintaxis más moderna el código de `src/site/argoz/`, que se ejecuta en páginas ajenas.

## Problema
Un `for` con índice se cambió por `for (const [i, x] of lista.entries())`, que hace lo mismo en cualquier navegador. Prototype.js 1.7, que aún usan sitios antiguos, reemplaza `Array.prototype.entries` por una función que devuelve los elementos: el bucle lanzaba un error, que se traga en silencio, y los eventos con listas de productos dejaban de salir. Ninguna prueba lo veía, porque sus páginas no cambian nada.

## Solución
- En el script, usar `for` con índice y los métodos que ya usaba. Antes de estrenar uno, buscar si alguna librería conocida lo redefine.
- Probarlo en una página que lo redefine: `init` en `site()` de `tests/helpers/browser.js` ejecuta código antes que el script.

## Prueba
`tests/script-events.test.js`: «un listado se mide en un sitio que cambia los métodos de las listas».

## Evidencia
- 2026-12-27: `rowGroups` en `src/site/argoz/structure.ts`, encontrado al comparar el script antiguo con el nuevo.
