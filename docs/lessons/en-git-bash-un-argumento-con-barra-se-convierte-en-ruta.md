# En Git Bash, un argumento que empieza por / se convierte en ruta de Windows

| Status | Date | Occurrences |
|---|---|---|
| Active | 2026-12-25 | 1 |

## Cuándo aplica
Al pasar desde Git Bash, en Windows, un texto que empieza por `/` a un programa de Windows como `gh` o `node`: el título de un issue, una ruta de la API.

## Problema
Git Bash convierte en ruta de Windows los argumentos que parecen una ruta de Unix. Un título de issue `/collect …` llegó a GitHub como `C:/Program Files/Git/collect …`. No da error: el comando termina bien y el texto queda cambiado.

## Solución
- Anteponer `MSYS_NO_PATHCONV=1` al comando: `MSYS_NO_PATHCONV=1 gh issue create --title "/collect …"`.
- O pasar el texto por archivo, cuando el comando lo permite, para que no viaje como argumento.

## Evidencia
- 2026-12-25: issue #5, su título llegó a GitHub con la ruta de Git delante.
