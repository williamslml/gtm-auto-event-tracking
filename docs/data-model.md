# Modelo de datos

## Entidades

<!-- Diagrama de entidades y relaciones, sacado de los modelos o migraciones reales. -->

```mermaid
erDiagram
  sites ||--o{ elements : "site"
  sites ||--o{ recipes : "site"
  recipes ||--o{ elements : "recipe_id"
  elements ||--o{ stats : "site, fp"
  elements ||--o{ steps : "site, fp"
  sites ||--o{ changes : "site"
  sites ||--o{ heal_log : "site"
```

| Entidad | Contenido | Tabla |
|---|---|---|
| Sitio | Identificador, nombre y configuración en JSON | `sites` |
| Elemento | Huella, contexto, resultado, rutas, estado, valores vistos y salud | `elements` |
| Receta | Evento, parámetros, confianza, confirmación y cómo se aprobó | `recipes` |
| Estadística | Envíos, fallos y acciones que ya cubrió el sitio (`covered`), por día y elemento | `stats` |
| Paso | Orden de las acciones dentro de una sesión | `steps` |
| Cambio | Historial del plan de medición | `changes` |
| Reparación | Huella anterior, nueva y similitud | `heal_log` |
| Estado interno | Clave y valor: sesión de ChatGPT, inventarios de páginas, bloqueo de clasificación por sitio, avisos de recetas que ya no resuelven (`report:`), clave, modelo y orden del proveedor de IA (`ai:`), dirección del webhook de avisos (`hook:`) y lo que ya se avisó (`hookstate:`) | `ai_state` |

## Reglas

- La base se crea y se actualiza sola al arrancar (`src/platform/schema.ts` con `schema.sql`): solo cambios que suman (`create table if not exists`), sin migraciones a mano.
- La purga diaria (03:00) borra los pasos de más de 30 días, las estadísticas de más de 14, el historial de más de 365, los avisos de recetas de más de 30 y los elementos descartados sin ver en 90.
- Los tokens de ChatGPT, la clave del proveedor de IA y la dirección del webhook de avisos se guardan cifrados (AES-GCM) en `ai_state`.
- `elements.vals` guarda como mucho 20 valores distintos por parámetro, ya limpiados de datos personales; nunca lo escrito en formularios.
