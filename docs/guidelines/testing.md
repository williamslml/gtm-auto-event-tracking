# Pruebas

Qué se prueba en este proyecto y cómo.

## Qué se prueba

<!-- Qué lleva prueba siempre (lógica de negocio, rutas de la API) y qué no (código generado, configuración). -->
Por definir. Hoy no hay pruebas automáticas. Para probar a mano:

- Para arrancar en local: `npm ci`, `copy .dev.vars.example .dev.vars` (y completar `.dev.vars` a partir de [.dev.vars.example](../../.dev.vars.example)) y `npm run dev`.
- La tienda de ejemplo en `http://localhost:8787/` y el dashboard en `http://localhost:8787/dashboard`.
- `http://localhost:8787/dashboard?demo=1`: el dashboard con datos de ejemplo, sin base ni IA.
- `AI_MOCK=1` en `.dev.vars`: reglas simples en lugar de la IA.
- `npm run doctor -- <dirección del Worker>`: comprueba una instalación.

## Tipos

| Tipo | Carpeta | Herramienta |
|---|---|---|
| Por definir | Por definir | Por definir |

## Reglas

- Cada cambio lleva su prueba, y cada error corregido una prueba que lo reproduce.
- Una prueba por comportamiento, con un nombre que lo describa.
- Sin red real ni servicios externos en las unitarias.
- Comando: Por definir.
