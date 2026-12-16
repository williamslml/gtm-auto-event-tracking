# Procedimientos

Las operaciones que alguien hace a mano, paso a paso.

<!-- Una fila por procedimiento: | [deploy](deploy.md) | Cuándo usarlo | AAAA-MM-DD | -->

| Procedimiento | Uso | Comprobado |
|---|---|---|
| [deploy](deploy.md) | Llevar una versión a pruebas o producción, y volver atrás | Nunca |
| [incident-response](incident-response.md) | Producción falla o se comporta mal | Nunca |
| [restore-backup](restore-backup.md) | Se perdieron o se dañaron datos | Nunca |
| [rotate-secrets](rotate-secrets.md) | Una clave caducó, se filtró o la tenía alguien que ya no está | Nunca |

## Formato

Los habituales tienen nombre fijo: `deploy.md`, `incident-response.md`, `restore-backup.md`, `rotate-secrets.md` y `release.md`. Uno propio lleva su título en `kebab-case`:

```markdown
# Título del procedimiento

| Status | Verified |
|---|---|
| Active | AAAA-MM-DD |

## Cuándo usarlo
## Requisitos previos
## Pasos
1. Paso con el comando exacto.
## Cómo comprobar que salió bien
## Si algo falla
```

`Status`: `Active`, o `Needs review` si es nuevo o el sistema cambió y nadie lo ha comprobado. `Verified`: la última vez que se siguió entero, o `Nunca`.
