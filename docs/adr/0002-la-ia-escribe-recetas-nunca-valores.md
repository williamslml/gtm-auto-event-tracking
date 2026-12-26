# 0002. La IA escribe recetas, nunca valores

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
Los datos de un evento (precio, producto, número de pedido) cambian en cada visita. La IA ve el elemento una vez, en el servidor, y con el contexto ya limpio de datos personales. Un valor escrito por la IA sería el de esa vez, o uno inventado.

## Decisión
La IA devuelve una receta: de dónde leer cada dato (`dom`, `item`, `page`, `jsonld`, `url_param`…). El script lee el valor real en el navegador cuando ocurre el evento.

## Alternativas
- Que la IA devuelva los valores: quedarían fijos o inventados, y llegarían mal a GA4.
- Llamar a la IA en cada evento: los eventos tendrían que pasar por el servidor, con su coste y su retraso.

## Consecuencias
- La IA se usa al clasificar, no en cada visita. El evento sale del navegador sin pasar por el Worker.
- `const` queda para datos que no cambian. El servidor rechaza una receta que fija un texto visto en la página y le pide a la IA que la corrija (`problems` en `src/ai.js`).
- Si una fuente no da valor, el parámetro no se envía. Si es un dato obligatorio del evento, el evento no sale y se cuenta como sin resolver. Nunca se rellena con otro valor.
- Una receta puede dejar de leer un dato cuando el sitio cambia. De eso se ocupa el [ADR 0006](0006-report-propone-y-decide-una-persona.md).
