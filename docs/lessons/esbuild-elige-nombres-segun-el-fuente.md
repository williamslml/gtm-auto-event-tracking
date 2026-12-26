# El minificado de esbuild depende de los nombres del fuente

| Status | Date | Occurrences |
|---|---|---|
| Active | 2026-12-26 | 1 |

## Cuándo aplica
Al renombrar variables de un fuente que se sirve minificado y querer demostrar que el resultado no cambia.

## Problema
Parecía que renombrar variables locales no podía cambiar el minificado, porque esbuild las renombra todas. No es así: esbuild elige las letras de los nombres cortos según la frecuencia de caracteres del fuente, y los nombres locales cuentan. Dos fuentes equivalentes pueden dar minificados del mismo tamaño y con bytes distintos.

## Solución
- Para demostrar que un cambio de formato o de nombres no altera el comportamiento, comparar el minificado del fuente nuevo con el del original: deben ser idénticos byte a byte.
- Si un nombre rompe la igualdad, probar otro. Se puede automatizar: cambiar un nombre, minificar y comparar.
- La igualdad es una comprobación de una vez. Después, `tests/build.test.js` solo vigila que `public/argoz.js` sea lo que genera `npm run build`.

## Prueba
`tests/build.test.js` falla si `public/argoz.js` no es lo que genera `npm run build` desde el fuente. La igualdad con el script anterior no se puede probar de forma permanente: se comprobó una vez, al crear el fuente legible.

## Evidencia
- 2026-12-26: `src/site/argoz.js`, el fuente legible del script. Unos 96 de sus 776 nombres llevan una segunda opción para conservar la igualdad.
