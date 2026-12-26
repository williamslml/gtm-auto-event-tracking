# 0006. `/report` nunca cambia una receta activa: propone otra y decide una persona

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
Cuando el sitio cambia, una receta activa puede dejar de leer un dato obligatorio. El script lo nota y avisa en `/report`. Esa ruta es pública: cualquiera puede enviar avisos falsos. Y cambiar una receta activa cambia lo que llega a GA4.

## Decisión
`/report` solo guarda el aviso (clave `report:` en `ai_state`), y solo para un elemento activo con receta. Con tres sesiones distintas, y si falla la mayoría de los intentos de sus dos últimos días con uso, la IA propone otra receta, como mucho una vez por semana y elemento. La activa sigue igual: la nueva queda como alternativa ("Por decidir") y la elige una persona en el dashboard.

## Alternativas
- Sustituir la receta sola: un aviso falso, o una respuesta mala de la IA, cambiaría los datos de GA4 sin que nadie lo viera.
- Desactivar el evento al recibir avisos: bastaría enviar avisos para apagar la medición de un sitio.
- No aceptar avisos del script: la receta rota solo se vería por la salud del evento, sin el contexto actual para repararla.

## Consecuencias
- Un aviso falso puede, como mucho, provocar una llamada a la IA por semana y elemento, y una propuesta que alguien descarta.
- La reparación no es inmediata: mientras nadie decide, el evento no se envía cuando le falta ese dato.
- Los avisos de más de 30 días se borran en la purga diaria.
- Distinto es volver a encontrar un elemento cuya huella cambió: ahí la receta es la misma, no cambia lo que llega a GA4 y el elemento queda activo solo (`heal_log`).
