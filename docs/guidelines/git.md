# Git

Cómo se nombran y se suben los cambios en este proyecto. Las reglas que el asistente cumple siempre (trabajar en una rama, subir solo con aprobación y sin firmas de IA) están en `AGENTS.md`.

## Ramas

- `tipo/efecto-corto`, en minúsculas y con guiones: `feat/exportar-pedidos`, `fix/total-negativo`.
- El tipo es el mismo que el de los commits. Salen de la rama principal y se borran después del merge.

## Commits

- Conventional Commits: `tipo(ámbito): efecto`. El tipo en inglés; el asunto dice qué notará alguien, sin punto final.
- Un cambio no trivial lleva cuerpo: qué pasaba, qué cambia, qué no cambia y cómo probarlo.

## Solicitudes

- Una por funcionalidad o arreglo completo, no una por cada paso, con su plantilla (`.github/pull_request_template.md`).
- Antes del merge: la CI en verde (`.github/workflows/ci.yml` ejecuta `npm test` en cada solicitud) y una revisión contra `docs/guidelines/`.

## Merge

- Con squash. El asunto se escribe sin el número de la solicitud: GitHub añade `(#42)` y hay que quitarlo (`gh pr merge <número> --squash --subject "<asunto>"`, o editando el título en la web antes de confirmar).
- El mensaje sigue el formato de commit, y la rama se borra después.

## Versiones

- SemVer y tag `vX.Y.Z`, publicadas solo cuando hay algo que entregar y cuando la persona lo decide.
- Entrada en `CHANGELOG.md` en el mismo cambio.
