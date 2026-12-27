# 0010. Varios clientes en una instalación, aislados por permisos

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
Una agencia lleva varios clientes, cada uno con varios sitios. Cada persona debe ver solo lo suyo, y lo de un cliente no puede llegar a otro, tampoco a través de la IA.

## Decisión
Una sola base por instalación. Un proyecto es un sitio y pertenece a un cliente (`sites.client_id`). Las personas tienen un papel (propietario, editor o lector) y una lista de lo asignado (`access`): un cliente entero o un solo proyecto. Todo se comprueba en una única puerta (`refuse`, en `src/api.js`), en cada petición y otra vez tras recibir el cuerpo. Lo que no está en la tabla de rutas es solo del propietario.

Un sitio sin cliente solo lo ve el propietario. La IA aprende de los sitios del mismo cliente; un sitio sin cliente, solo de sí mismo.

## Alternativas
- **Una base por cliente:** la separación sería física, pero D1 no permite crear bases desde el Worker sin darle un permiso sobre toda la cuenta, y cada actualización tendría que aplicarse a todas.
- **Una instalación por cliente:** sigue siendo la opción cuando un cliente exige separación total. Cuesta más de mantener.
- **Un papel distinto por cliente para la misma persona:** nadie lo ha pedido. Se puede añadir en `access` sin cambiar lo demás.

## Consecuencias
- Un error en una consulta podría mezclar clientes: `tests/team.test.js` recorre todas las rutas con un sitio ajeno, uno sin asignar y uno inexistente.
- Un sitio que antes aprendía de otros deja de hacerlo hasta que comparten cliente.
- La IA conectada es una por instalación: su coste y sus límites los comparten todos los clientes.
