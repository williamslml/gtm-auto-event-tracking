# 0003. La base se crea y se actualiza sola, solo con cambios que suman

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
Argoz se instala con un botón en la cuenta de Cloudflare de cada persona. Quien lo instala no debería ejecutar comandos de D1, ni al instalar ni al actualizar.

## Decisión
El Worker prepara la base al arrancar (`ensureSchema` en `src/platform/schema.ts`). Ejecuta `schema.sql`, que solo crea lo que falta (`create table if not exists`), y añade las columnas nuevas de la lista `COLS` con `alter table … add column`. La versión aplicada se guarda en `ai_state` (clave `schema`).

## Alternativas
- Migraciones de D1 con `wrangler`: piden un comando en cada instalación y en cada actualización.
- Un archivo de migración por cambio, aplicado por el Worker: más piezas de las que hoy hacen falta para cambios que solo suman.

## Consecuencias
- Instalar y actualizar no requieren pasos a mano sobre la base.
- Solo caben cambios que suman: tablas, índices y columnas nuevas. Este mecanismo no renombra ni borra columnas, ni cambia su tipo.
- Al cambiar `schema.sql` o `COLS` hay que subir `VERSION` en `src/platform/schema.ts`. Si no, las bases que ya existen no reciben el cambio.
- Cada petición comprueba la versión una vez por instancia del Worker; después se reutiliza el resultado.
