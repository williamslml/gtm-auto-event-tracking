<!-- agentic-project-standard:start -->
## Organización del proyecto

Estándar: agentic-project-standard 0.1.0. Perfil: **Fullstack**. Una carpeta por funcionalidad que cruza interfaz, lógica y datos, respetando las rutas del framework. La interfaz no accede a la base de datos; pasa por la API de su funcionalidad.

### Comandos

| Acción | Comando |
|---|---|
| Instalar | `npm ci` |
| Ejecutar | `npm run dev` |
| Construir | `npm run build` |
| Probar | `npm test` |
| Revisar el código (linter y formato) | `npm run lint` |
| Dar formato | `npm run format` |

### Dónde va cada cosa

Cada archivo tiene un único sitio. Antes de crear uno, comprueba que encaja aquí; si no encaja en ninguno, pregunta. Nunca dejes borradores, notas ni descargas en el repositorio.

- Código nuevo: el Worker (API, IA y base) en `src/`, un archivo por tema (`ai.js`, `catalog.js`, `chatgpt.js`); lo que se sirve tal cual (el marcado del dashboard y el panel de depuración) en `public/`. El script del sitio y el código y los estilos del dashboard se escriben en `src/site/` (`argoz.js`, `dashboard.js`, `access.js`, `team.js`, `dashboard.css`); el archivo del mismo nombre en `public/` es su versión minificada, se genera con `npm run build` (`scripts/build.mjs`), se versiona y no se edita a mano. Lo nuevo sigue ese patrón.
- Pruebas: en `tests/` (`<tema>.test.js`), con lo común en `tests/helpers/`. Qué cubre cada una: `docs/guidelines/testing.md`.
- Documentación: solo en `docs/`. Las carpetas de documentos que se van sumando (`adr/`, `lessons/`, `specs/`, `runbooks/`, `postmortems/`) tienen en su `README.md` el índice y el formato.
- Reglas del proyecto: `docs/guidelines/` (código, seguridad, pruebas y Git, entre otras). Léelas antes de escribir código; mandan sobre cualquier skill.
- Términos del negocio: `docs/glossary.md`. Usa siempre esos nombres.
- Decisiones: `docs/adr/`. Especificaciones y planes: `docs/specs/<funcionalidad>/`. El diseño completo del sistema está en `docs/specs/argoz/spec.md`.
- Mapa de módulos: `docs/architecture.md`, al día en el mismo cambio que añade, quita o cambia las dependencias de un módulo, con la skill `archify` si el proyecto la tiene. Contrato: `docs/api/openapi.json`, mantenido a mano (no hay framework del que generarlo), en el mismo cambio que modifica la API.
- En la raíz, solo `README.md`, `AGENTS.md`, `CLAUDE.md`, `CHANGELOG.md` y `LICENSE`, además de la configuración de las herramientas. El roadmap va en `docs/roadmap.md`, y los documentos de la comunidad en `.github/`.

### Reglas

- Nombres de carpetas de estructura en inglés estándar; nombres de dominio en inglés; documentos y mensajes en español.
- Todo cambio empieza en su rama, creada desde la rama principal antes de tocar ningún archivo. Nombres, commits, solicitudes, merge y versiones: `docs/guidelines/git.md`.
- No hagas commit, push, solicitud de cambios ni merge sin que la persona lo pida para ese cambio: lo haces en local, muestras qué cambió y esperas su aprobación, que vale para una sola acción.
- Sin firmas de asistentes de IA en commits ni en solicitudes (`Co-Authored-By` de un modelo, "Generated with…"): si aparecen, se quitan antes de subir.
- Cada cambio, con su prueba. No está terminado hasta que pasan las pruebas (`npm test`).
- Actualiza en el mismo cambio los documentos que deje incorrectos.
- Antes de escribir código, sigue la skill `ponytail` si el proyecto la tiene: solo lo que se pidió y la solución más simple, sin recortar validación, errores, seguridad ni accesibilidad.
- Antes de empezar, consulta `docs/lessons/`; cuándo registrar una lección está en su `README.md`.
- Un problema que no se resuelve en el cambio actual va a un issue; si se decide resolverlo, entra en `docs/roadmap.md` enlazando su issue.
- Para especificar, planificar, probar, depurar y revisar, usa las skills de agent-skills. En Git, documentos y estructura mandan estas reglas y `docs/guidelines/`.
- Si un cambio añade una base de datos, una API, una interfaz, un despliegue, un secreto o el paso a producción, propón ejecutar `/aps:update` (en Codex, `$aps:update`).

### Herramientas del proyecto

- agent-skills 0.6.19, por persona: `claude plugin marketplace add addyosmani/agent-skills` y `claude plugin install agent-skills@addy-agent-skills`.
- Modern Web Guidance v1.0.4, por persona: `claude plugin marketplace add GoogleChrome/modern-web-guidance` y `claude plugin install modern-web-guidance@googlechrome`.
- Ponytail v5.3.3, en el proyecto: `.claude/skills/ponytail/` y `.agents/skills/ponytail/`. Viene con el repositorio.
- frontend-design (rama principal de anthropics/skills, 2026-12-11), en el proyecto: `.claude/skills/frontend-design/` y `.agents/skills/frontend-design/`. Viene con el repositorio.
- Archify v3.3.5, por persona: `git clone --depth 1 --branch v3.3.5 https://github.com/tt-a1i/archify.git` y copiar su carpeta `archify/`, con su licencia, a `~/.claude/skills/archify/` y `~/.agents/skills/archify/`. Necesita Node.js.
- aps, este estándar: `claude plugin marketplace add williamslml/agentic-project-standard` y `claude plugin install aps@agentic-project-standard` (en Codex, `codex plugin marketplace add williamslml/agentic-project-standard` y `codex plugin add aps@agentic-project-standard`).
<!-- agentic-project-standard:end -->
