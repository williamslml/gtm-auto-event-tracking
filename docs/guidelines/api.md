# API

Las reglas de la API de este proyecto. El contrato está en [openapi.json](../api/openapi.json). Se mantiene a mano, en el mismo cambio que modifica la API: no se genera desde el código. `tests/contract.test.js` fija lo que responde cada ruta.

## Rutas

<!-- Formato de los nombres: plural, minúsculas, con guiones (/orders, /order-items). Anidamiento máximo: dos niveles (/orders/{id}/items). -->
- Las del script del sitio, en la raíz y públicas: `/collect`, `/recipes`, `/report` y `/capture`.
- Las del dashboard, bajo `/api/`, en minúsculas y con guion bajo (`/api/approve_all`, `/api/health_events`); las de un mismo tema, agrupadas (`/api/chatgpt/start`).
- Las de acceso, bajo `/api/auth/`. Las que usan la llave van en dos pasos: `start` da el reto y `finish` recibe la respuesta (`/api/auth/login/start`). No llevan `?site=`.
- Las de clientes, proyectos y personas, bajo `/api/team/`, solo para el propietario. Tampoco llevan `?site=`.
- El sitio se indica con `?site=<id>`.

## Errores

<!-- El formato de un error, con un ejemplo. Recomendado: RFC 9457 (application/problem+json). -->
- JSON con un mensaje y su código: `{ "error": "unauthorized" }` con `401`, `{ "error": "estado o huella inválidos" }` con `400`, `{ "error": "ADMIN_TOKEN no configurado" }` con `503`. Sin permiso sobre ese sitio o esa acción, `403` con `{ "error": "sin permiso" }`.
- Las rutas de `/api/` solo aceptan su método: las que cambian datos, `POST`; las de ajustes, `GET` y `PUT`; `/api/ai` y `/api/webhook`, además, `POST` para hacer una prueba; las demás, `GET`. Con otro responden `405` con `{ "error": "método no permitido" }` y la cabecera `allow`.
- Un cuerpo ilegible o con tipos incorrectos responde `400`; un fallo interno, `500` con `{ "error": "error interno" }`.
- `PUT /api/config` cambia solo las claves que recibe; las demás quedan como estaban.
- `/collect` y `/report` responden siempre `204`, para no afectar al sitio. Lo que descartan queda en los registros ([observability](observability.md)).

## Versiones

<!-- Cómo se versiona (/v1 en la ruta o en una cabecera) y cuándo un cambio es incompatible. -->
- Las rutas no llevan versión, ni en la ruta ni en una cabecera. Hay una sola API, y el script y el dashboard se despliegan junto con el Worker.
- Es un cambio incompatible: quitar o renombrar una ruta, quitar o renombrar un campo de una petición o de una respuesta, y cambiar un código de respuesta.
- Añadir una ruta o un campo opcional no lo es.
- Un cambio incompatible se anuncia en `CHANGELOG.md`, en "Changed" o "Removed", en el mismo cambio. Ejemplo: `/capture` pasó de `403` a `400` para un cuerpo de más de 1 MB.

## Listados

<!-- Paginación, orden y filtros, con un ejemplo de petición. -->
No hay paginación ni parámetros de orden o de filtro. El único parámetro es `?site=<id>`. Cada listado devuelve todo, o un límite fijo:

| Ruta | Devuelve | Orden |
|---|---|---|
| `/api/changes` | Los últimos 50 cambios | Del más reciente al más antiguo |
| `/api/flows` | Las 30 transiciones más frecuentes | De más a menos frecuente |
| `/api/elements` | Todos los elementos del sitio, salvo los sustituidos por otro (`merged`) | De más a menos visto |
| `/api/sites` | Los sitios que puede ver quien pregunta | De más a menos elementos |
| `/api/pages` | Todas las reglas y todas las rutas vistas | De más a menos elementos |
| `/api/alerts` | Todos los avisos de las páginas vigiladas | Sin orden fijo |
| `/api/captures` | Las huellas con captura que KV lista en una sola llamada | El de KV |
| `/api/health_events` | Todos los eventos activos, con los intentos de los últimos 14 días | No es una lista: un objeto con una clave por huella |
| `/api/activity` | Los últimos 7 días, hoy incluido | No es una lista: un objeto con una clave por huella |

Ejemplo de petición. La cabecera solo vale mientras la instalación no tenga propietario; después se usa la cookie de la sesión:

```sh
curl -H "x-admin-token: $ADMIN_TOKEN" "https://argoz.TU-SUBDOMINIO.workers.dev/api/changes?site=mi-sitio"
```

```json
[{ "t": 1798156800000, "fp": "k3x9a1", "event": "add_to_cart", "action": "aprobado", "detail": null }]
```
