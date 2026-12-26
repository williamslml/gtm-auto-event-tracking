# Una prueba negativa necesita un control positivo

| Status | Date | Occurrences |
|---|---|---|
| Active | 2026-12-25 | 1 |

## Cuándo aplica
Al escribir o revisar una prueba que afirma que algo no ocurre: no se envía un evento, no se guarda un dato, no se crea un sitio.

## Problema
Una prueba que solo afirma "no pasó nada" pasa también cuando nada funciona. Si la función no existe, el clic no llega o la página no carga, tampoco pasa nada y la prueba sigue en verde. No era obvio porque la prueba parecía correcta y nunca había fallado.

## Solución
- Afirmar además, en la misma prueba, que la acción ocurrió: el clic llegó, la petición salió, el script estaba listo.
- O tener una prueba gemela, con la misma preparación, donde el resultado sí ocurre.

## Evidencia
- 2026-12-25: solicitud de cambios #9, las pruebas negativas del script pasan a comprobar que la acción ocurrió.
