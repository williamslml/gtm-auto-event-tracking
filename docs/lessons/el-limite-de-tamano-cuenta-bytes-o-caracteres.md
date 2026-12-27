# El límite de tamaño cuenta bytes o caracteres según llegue la cabecera

| Status | Date | Occurrences |
|---|---|---|
| Active | 2026-12-25 | 1 |

## Cuándo aplica
Al poner o probar un límite de tamaño en una ruta que lee el cuerpo de una petición.

## Problema
Con `content-length`, el límite se compara con esa cabecera, que cuenta bytes. Sin ella, el límite se aplica al texto ya leído, que cuenta caracteres. Un carácter puede ocupar hasta 3 bytes, así que el mismo cuerpo puede pasar sin cabecera y no pasar con ella. Además, comprobar el tamaño después de leer obliga a tener antes el cuerpo entero en memoria.

## Solución
- Un cuerpo sin cabecera se cuenta mientras llega. Al pasar el tope se suelta lo guardado y el resto solo se cuenta (`readBody` en `src/platform/body.ts`).
- El tope de lo que se guarda va en bytes: por defecto, 3 veces el límite de caracteres, para no rechazar un texto válido.
- Probar los dos caminos: con `content-length` y sin ella.

## Evidencia
- 2026-12-25: solicitud de cambios #12, un cuerpo sin límite ya no se guarda en memoria en `/collect`, `/report` y `/capture`.
