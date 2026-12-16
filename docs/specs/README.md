# Especificaciones

Una carpeta por funcionalidad, `<funcionalidad>/`, en `kebab-case`, con dos archivos:

| Archivo | Contenido |
|---|---|
| `spec.md` | Qué debe hacer: el problema, los requisitos y los criterios de aceptación |
| `plan.md` | Cómo se construye: tareas pequeñas y comprobables, en orden; la funcionalidad completa va en una sola solicitud de cambios |

<!-- Una fila por funcionalidad: | [exportar-pedidos](exportar-pedidos/spec.md) | Qué hace | In progress | -->

| Funcionalidad | Contenido | Estado |
|---|---|---|
| [argoz](argoz/spec.md) | Diseño completo del sistema (antes `BLUEPRINT.md`) | In progress |

## Formato del plan

```markdown
# Plan: nombre de la funcionalidad

| Status | Spec |
|---|---|
| In progress | [spec.md](spec.md) |

## Tareas
- [ ] Tarea pequeña y comprobable (#issue)
- [ ] Siguiente tarea
```

`Status`: `Draft`, `In progress` o `Done`. Una especificación terminada no se borra. Si una decisión importa más allá de esta funcionalidad, va además a un ADR.
