# Una espera fija puede ser la prueba

| Status | Date | Occurrences |
|---|---|---|
| Active | 2026-12-25 | 1 |

## Cuándo aplica
Al quitar esperas fijas de las pruebas para que sean más rápidas o más estables.

## Problema
De 92 esperas fijas en las pruebas, 88 no eran una espera perezosa. Eran ventanas ligadas a plazos del propio script, y demuestran que algo no ocurre o no se repite dentro de ese plazo. Convertirlas en "esperar hasta que llegue" parece una mejora, pero la prueba terminaría al ver el primer evento y dejaría de detectar un duplicado tardío.

## Solución
- Antes de cambiar una espera, preguntar qué demuestra: ¿espera a que algo ocurra, o comprueba que no ocurre?
- Solo se convierte la que espera a que algo ocurra (una respuesta, un dato guardado): se espera esa condición.
- La que demuestra que algo no ocurre, o que no se repite, se queda fija y ligada al plazo del script.
- La regla está en [testing](../guidelines/testing.md).

## Evidencia
- 2026-12-25: solicitud de cambios #11, las pruebas del dashboard esperan la condición y no un tiempo; las demás esperas se quedaron.
