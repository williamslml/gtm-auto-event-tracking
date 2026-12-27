# 0004. `/collect` y `/report` responden siempre 204

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
Estas dos rutas las llama el script desde sitios de terceros, muchas veces al cerrar la página (`sendBeacon`). Un error del Worker no puede afectar al sitio ni dejar rastro en él. Son públicas: cualquiera puede enviarles lo que quiera.

## Decisión
`/collect` y `/report` responden siempre `204` sin cuerpo: con datos válidos, con un cuerpo ilegible o demasiado grande, con un sitio desconocido o un origen no permitido, y también si algo falla dentro.

## Alternativas
- Responder `400` o `500` con el motivo: el script no puede hacer nada con él, y le diría a quien prueba la ruta qué se valida.
- Responder `413` a un cuerpo grande: mismo problema. El cuerpo se descarta igual, sin guardarlo en memoria (`src/platform/body.ts`).

## Consecuencias
- El sitio nunca ve un error de Argoz en estas rutas.
- Lo descartado solo se ve en los registros: `trace` escribe dónde ocurrió, el sitio y el mensaje ([observability](../guidelines/observability.md)).
- Una prueba no puede afirmar un fallo por el código de respuesta: comprueba qué quedó guardado.
- El resto de rutas sí responde con su código: `/capture` usa `400` y `403`, y la API del dashboard responde los errores como JSON ([api](../guidelines/api.md)).
