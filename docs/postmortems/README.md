# Postmortems

Un análisis por incidente en producción, sin buscar culpables. Archivo `AAAA-MM-DD-titulo.md`.

<!-- Una fila por incidente: | [AAAA-MM-DD](AAAA-MM-DD-titulo.md) | Qué pasó | Duración | -->

| Fecha | Incidente | Duración |
|---|---|---|

## Formato

```markdown
# AAAA-MM-DD. Título del incidente

| Severity | Duration | Status |
|---|---|---|
| High | 0 h 00 min | Open |

## Resumen
Qué pasó y a quién afectó, en dos o tres frases.

## Cronología
| Hora | Hecho |
|---|---|

## Causa
La causa de fondo, no solo el síntoma.

## Acciones
| Acción | Responsable | Estado |
|---|---|---|
```

`Severity`: `High`, `Medium` o `Low`. `Status`: `Open` mientras queden acciones pendientes. Lo que se aprende va también a `docs/lessons/`.
