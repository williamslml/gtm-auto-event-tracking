# Decisiones de arquitectura

Una decisión por archivo, `NNNN-titulo-en-kebab-case.md`, numerado desde `0001` y sin reutilizar números.

## Vigentes

<!-- Una fila por ADR: | [0001](0001-titulo.md) | Qué se decidió | Accepted | -->

| Número | Decisión | Estado |
|---|---|---|
| [0002](0002-la-ia-escribe-recetas-nunca-valores.md) | La IA escribe recetas (de dónde leer cada dato), nunca valores | Accepted |
| [0003](0003-la-base-se-crea-y-se-actualiza-sola.md) | La base se crea y se actualiza sola al arrancar, solo con cambios que suman | Accepted |
| [0004](0004-collect-y-report-responden-siempre-204.md) | `/collect` y `/report` responden siempre `204` y fallan en silencio | Accepted |
| [0005](0005-el-script-no-depende-del-stack-del-sitio.md) | El script no depende del stack del sitio: ni clases ni reglas por plataforma | Accepted |
| [0006](0006-report-propone-y-decide-una-persona.md) | `/report` nunca cambia una receta activa: propone otra y decide una persona | Accepted |
| [0007](0007-sign-in-with-chatgpt-con-tokens-cifrados.md) | Sign in with ChatGPT como proveedor de IA, con los tokens cifrados (AES-GCM) | Accepted |
| [0008](0008-otros-proveedores-de-ia-con-clave.md) | Otros proveedores de IA con clave propia, junto a ChatGPT | Accepted |
| [0009](0009-acceso-con-llaves-y-sesiones-propias.md) | Acceso al dashboard con llaves de acceso y sesiones propias | Accepted |
| [0010](0010-clientes-aislados-en-una-instalacion.md) | Varios clientes en una instalación, aislados por permisos | Accepted |
| [0011](0011-typescript-hono-y-react.md) | TypeScript en las tres partes, Hono en el Worker y React en el dashboard | Accepted |

## Reemplazadas

| Número | Decisión | Reemplazo |
|---|---|---|
| [0001](0001-sin-framework-ni-dependencias-en-ejecucion.md) | Sin framework ni dependencias en tiempo de ejecución | [0011](0011-typescript-hono-y-react.md) |

## Formato

```markdown
# NNNN. Título de la decisión

| Status | Date |
|---|---|
| Proposed | AAAA-MM-DD |

## Contexto
Qué problema hay y qué restricciones lo condicionan.

## Decisión
Qué se elige, en una o dos frases.

## Alternativas
- Opción considerada: por qué no se eligió.

## Consecuencias
- Qué se gana, qué se pierde y qué cambia para quien trabaja en el proyecto.
```

`Status`: `Proposed`, `Accepted`, `Deprecated` o `Superseded by NNNN`. Un ADR reemplazado no se borra: pasa a "Reemplazadas".
