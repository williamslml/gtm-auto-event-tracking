# Lecciones aprendidas

Algo no obvio que costó tiempo y puede repetirse. Un archivo por lección, `titulo-en-kebab-case.md`.

## Cuándo registrar

- Un error no era obvio y puede repetirse, o la persona corrige algo que el asistente debía saber: lección nueva, con 1 aparición.
- La lección vuelve a servir en un caso independiente: se suma una aparición con su evidencia.
- Con 3 apariciones se propone convertirla en regla de la guía que corresponda o de `AGENTS.md`. Nunca se aplica sin aprobación.

## Vigentes

<!-- Una fila por lección: | [Título](titulo.md) | Cuándo vuelve a servir | 1 | -->

| Lección | Aplica | Apariciones |
|---|---|---|
| [Una prueba negativa necesita un control positivo](una-prueba-negativa-necesita-un-control-positivo.md) | Al escribir una prueba que afirma que algo no ocurre | 1 |
| [Una espera fija puede ser la prueba](una-espera-fija-puede-ser-la-prueba.md) | Al quitar esperas fijas de las pruebas | 1 |
| [El límite de tamaño cuenta bytes o caracteres según llegue la cabecera](el-limite-de-tamano-cuenta-bytes-o-caracteres.md) | Al poner o probar un límite de tamaño en una ruta | 1 |
| [En Git Bash, un argumento que empieza por / se convierte en ruta de Windows](en-git-bash-un-argumento-con-barra-se-convierte-en-ruta.md) | Al pasar a `gh` un texto que empieza por `/` desde Git Bash | 1 |
| [`node --test` con comodines necesita Node 21 o superior](node-test-con-comodines-necesita-node-21.md) | Al elegir la versión de Node.js de la CI o de un equipo | 1 |
| [El minificado de esbuild depende de los nombres del fuente](esbuild-elige-nombres-segun-el-fuente.md) | Al renombrar variables de un fuente que se sirve minificado | 1 |
| [El sitio puede haber cambiado los métodos de JavaScript](el-sitio-puede-cambiar-los-metodos-de-javascript.md) | Al escribir código del script de los sitios | 1 |

## Adoptadas

<!-- Las que ya son una regla, con el enlace a la regla. -->

| Lección | Regla |
|---|---|

## Formato

```markdown
# Título corto de la lección

| Status | Date | Occurrences |
|---|---|---|
| Active | AAAA-MM-DD | 1 |

## Cuándo aplica
La situación en la que vuelve a servir.

## Problema
Qué pasó y por qué no era obvio.

## Solución
Qué hacer, de forma concreta.

## Evidencia
- AAAA-MM-DD: dónde se vio (solicitud de cambios o incidente).
```

`Status`: `Active`, `Adopted` (con el enlace a la regla) u `Obsolete` (con el motivo). `Occurrences`: las veces independientes que ha vuelto a servir.
