# API

Las reglas de la API de este proyecto. El contrato está en `docs/api/openapi.json`.

## Rutas

<!-- Formato de los nombres: plural, minúsculas, con guiones (/orders, /order-items). Anidamiento máximo: dos niveles (/orders/{id}/items). -->
- Las del script del sitio, en la raíz y públicas: `/collect`, `/recipes`, `/report` y `/capture`.
- Las del dashboard, bajo `/api/`, en minúsculas y con guion bajo (`/api/approve_all`, `/api/health_events`); las de un mismo tema, agrupadas (`/api/chatgpt/start`).
- El sitio se indica con `?site=<id>`.

## Errores

<!-- El formato de un error, con un ejemplo. Recomendado: RFC 9457 (application/problem+json). -->
- JSON con un mensaje y su código: `{ "error": "unauthorized" }` con `401`, `{ "error": "estado o huella inválidos" }` con `400`, `{ "error": "ADMIN_TOKEN no configurado" }` con `503`.
- Un cuerpo ilegible o con tipos incorrectos responde `400`; un fallo interno, `500` con `{ "error": "error interno" }`.
- `PUT /api/config` cambia solo las claves que recibe; las demás quedan como estaban.
- `/collect` y `/report` responden siempre `204`, para no afectar al sitio. Lo que descartan queda en los registros ([observability](observability.md)).

## Versiones

<!-- Cómo se versiona (/v1 en la ruta o en una cabecera) y cuándo un cambio es incompatible. -->
Por definir. Hoy las rutas no llevan versión.

## Listados

<!-- Paginación, orden y filtros, con un ejemplo de petición. -->
Por definir. Hoy no hay paginación: los listados devuelven todo o un límite fijo (el historial, los últimos 50 cambios).
