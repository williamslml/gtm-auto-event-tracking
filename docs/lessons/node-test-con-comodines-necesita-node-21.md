# `node --test` con comodines necesita Node 21 o superior

| Status | Date | Occurrences |
|---|---|---|
| Active | 2026-12-25 | 1 |

## Cuándo aplica
Al elegir la versión de Node.js de la CI o de un equipo nuevo, o al cambiar el comando de pruebas.

## Problema
`npm test` ejecuta `node --test "tests/*.test.js"`. El comodín va entre comillas: lo resuelve Node, no la terminal. Node solo entiende comodines en `--test` desde la versión 21. Con una anterior, el patrón se toma como un nombre de archivo y las pruebas no se encuentran.

## Solución
- Usar Node 21 o superior. La CI usa Node 22 (`.github/workflows/ci.yml`).
- Si las pruebas no aparecen en un equipo, mirar primero `node --version`.

## Evidencia
- 2026-12-25: solicitud de cambios #8, la CI ejecuta las pruebas con Node 22.
