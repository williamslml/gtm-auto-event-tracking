# Seguridad

Las reglas de seguridad de este proyecto.

## Secretos

- Nunca en el código ni en el repositorio: se leen de variables de entorno ([.dev.vars.example](../../.dev.vars.example) en local; `npx wrangler secret put <NOMBRE>` en Cloudflare).
- Un secreto que llegó a un commit se da por expuesto y se cambia ([rotate-secrets](../runbooks/rotate-secrets.md)).

## Entradas

<!-- Cómo se valida toda entrada externa (peticiones, archivos, variables) y con qué librería. -->
- Sin librería: cada ruta valida a mano lo que recibe. Las huellas con `/^[a-z0-9]{1,16}$/`, los sitios con `/^[\w-]{1,64}$/`, las imágenes solo JPEG y de unos 600 KB como mucho.
- El JSON mal formado no rompe nada: se descarta y la ruta responde con su error (o `204` en `/collect`).
- `/collect` y `/report` aceptan hasta 500 KB. Un cuerpo mayor se descarta sin guardarlo en memoria, también cuando llega sin `content-length`: se cuenta mientras llega (`src/platform/body.ts`). `/capture` hace lo mismo a partir de 1 MB y responde `400` sin llegar a comprobar el permiso. `/collect` valida cada elemento por separado: uno mal formado no descarta a los demás. Solo crea un sitio si el id es válido y trae al menos un elemento válido; `/recipes` y `/api/ping` nunca crean sitios.
- El catálogo propio de cada sitio se valida con `validateCustom` antes de guardarse.

## Acceso

<!-- Cómo se autentica y cómo se comprueban los permisos. -->
- Al dashboard se entra con una llave de acceso (WebAuthn) y siempre con huella, rostro o PIN. Decisión: [0009](../adr/0009-acceso-con-llaves-y-sesiones-propias.md); código: `src/access/`.
- La API del dashboard (`/api/*`, salvo `/api/ping`, `/api/auth/state` y las rutas de entrada) exige una sesión. Se comprueba en cada petición, así que cerrarla o desactivar a alguien vale al momento, también para lo que estaba a medias: la sesión se mira después de recibir el cuerpo, y los cambios de acceso la leen otra vez en el mismo lote que los guarda (`LIVE`, en `src/access/live.ts`).
- **Permisos:** el propietario lo ve todo; un editor cambia y un lector solo mira, y ambos únicamente en los clientes o proyectos asignados. La IA y el equipo son solo del propietario. Un sitio ajeno, uno sin cliente y uno que no existe responden igual (`403`). Decisión: [0010](../adr/0010-clientes-aislados-en-una-instalacion.md); código: `src/team/` y `src/app/`. Una ruta que no está en la tabla queda cerrada.
- **Invitaciones:** un enlace de 256 bits que vale 72 horas y una vez. Lo envía el propietario por su cuenta; quien lo abra primero entra. Quitar a alguien borra sus dispositivos, sesiones, códigos y enlaces.
- **Al cambiar un proyecto de cliente** se borran los accesos y las invitaciones que lo nombraban y su dirección de avisos. Al quitar a alguien, también los avisos que configuró. Lo nuevo que dé acceso o saque datos de un sitio tiene que borrarse ahí (`detach`, en `src/team/scope.ts`).
- **Sesión:** 256 bits al azar en una cookie `HttpOnly`, `SameSite=Strict` y, en https, `Secure` con el prefijo `__Host-`. Caduca a las 12 horas sin uso y, como mucho, a los 7 días.
- **Cambios:** solo se aceptan desde el propio dashboard (`Sec-Fetch-Site` u `Origin`). Cambiar dispositivos o códigos exige haber entrado en los últimos 10 minutos.
- **Alta del propietario:** solo con el enlace de un solo uso de `npm run access` (secreto `SETUP_KEY`, vale una hora) o, mientras no haya propietario, con `ADMIN_TOKEN`. Quien abra el enlace primero queda como propietario: no se comparte.
- **Recuperación:** diez códigos de 80 bits. Cada uno sirve una vez, para registrar un dispositivo, y cierra las demás sesiones.
- De sesiones, enlaces y códigos la base solo guarda su resumen: con una copia de ella no se puede entrar. Lo que hace cada usuario con su acceso queda en la tabla `audit` durante un año.
- Las rutas de entrada no escriben en la base hasta que alguien demuestra quién es. `/collect` sí escribe y es pública: guarda como mucho 1000 elementos por envío, pero muchos envíos pueden agotar el límite diario de D1. Ese día quien ya entró sigue dentro, aunque nadie más puede entrar. Por eso hay dos frenos (`src/platform/limit.ts`): `LIMIT` limita lo que envía cada conexión por minuto, y `DAILY_ROWS` deja de guardar señales antes de agotar el límite diario del plan gratis. No detienen un ataque desde muchas conexiones a la vez, que puede agotar las 100.000 peticiones diarias del plan gratis: con clientes reales, usa el plan de pago.
- El reto de entrada y el permiso de captura se firman con `ADMIN_TOKEN` y un valor al azar de la base: con uno de ellos no se puede probar claves hasta dar con la de la instalación.
- Sin `ADMIN_TOKEN` la API solo responde en local. Ahí rechaza lo que envíe otra página abierta en el navegador. Hasta que haya propietario acepta la cabecera `x-admin-token`; después, nunca.
- `/collect`, `/recipes`, `/report` y `/capture` son públicas porque las llama el script del sitio. `/capture` solo acepta una imagen con un permiso firmado (HMAC) que caduca en una hora. `/report` nunca cambia una receta activa: hace que la IA proponga otra, como mucho una vez por semana y elemento, y decide una persona.
- La lista `origins` de un sitio descarta las señales de `/collect` y `/report` que un navegador envía desde otro dominio. No es una barrera de seguridad: una petición hecha fuera de un navegador puede omitir la cabecera `Origin` o inventarla, y una petición sin ella se acepta. Lo que llega por esas rutas se trata siempre como no fiable: se valida y nunca cambia una receta activa.
- Un dominio que solo consta por sus señales no se da por bueno: "Ver en el sitio" abre la página con un permiso de captura, así que, si llegan señales de varios y `origins` no lo aclara, pregunta cuál es el del sitio y lo recuerda en ese navegador.
- Lo que llega a `/collect` se valida al recibirlo (`src/signals/packet.ts`): solo textos, números y listas de ellos. El dashboard tolera, además, lo dañado que ya estuviera guardado.
- Lo que se exporta a CSV se escribe como texto si empieza por `=`, `+`, `-` o `@`: una hoja de cálculo lo ejecutaría.
- **Riesgos aceptados:** `/recipes?preview=1` es pública, porque el panel de depuración funciona en el sitio sin iniciar sesión: quien conozca el identificador de un sitio puede ver sus propuestas sin aprobar, nunca las sensibles. La IA conectada es una para toda la instalación: un cliente con mucho tráfico puede gastar el cupo de los demás.
- Iframes: solo se leen valores de mensajes, y solo se aceptan eventos, de los dominios de `allowed_frame_origins`. Página e iframe comprueban cada uno el dominio del otro. Un dominio de la lista puede escribir en el `dataLayer`: añade solo los propios o de plena confianza.
- Recomendado: proteger el dashboard además con Cloudflare Access (Zero Trust → Access → Applications).

## Dependencias

- Las actualizaciones de dependencias se revisan con regularidad (en GitHub las propone Dependabot); las de seguridad se aplican primero.
- Una dependencia nueva se justifica en la solicitud de cambios.

## Datos

<!-- Qué datos personales o sensibles maneja el proyecto, dónde se guardan y cómo se protegen. Si maneja datos personales o pagos, añade el modelo de amenazas: qué se protege, de quién y cómo. -->
- **Qué se protege:** los textos de las páginas de los sitios, los valores vistos de cada parámetro y la sesión de ChatGPT de quien instala Argoz.
- **De quién:** de cualquiera que conozca la dirección del Worker, y de que datos personales de los visitantes lleguen a la IA o a GA4.
- **Cómo:**
  - El script no lee lo escrito en formularios y oculta correos, teléfonos, documentos, nombres y direcciones antes de enviar nada.
  - Al servidor, del almacenamiento del navegador y de los mensajes de iframes solo viajan claves y tipos (y el nombre del evento, en los mensajes).
  - Un `transaction_id` o `item_id` largo se conserva. Si la página lo muestra como teléfono, o viene escrito como tal, no se envía. Un teléfono sin ninguna pista en la página no se distingue de un id.
  - Del `dataLayer` del sitio solo se guardan nombres de eventos y de parámetros, nunca sus valores.
  - Los tokens de ChatGPT, la clave del proveedor de IA y la dirección del webhook de avisos se guardan cifrados con AES-GCM (clave `TOKEN_KEY` o derivada de `ADMIN_TOKEN`). Ni la clave ni la dirección vuelven al navegador.
  - La clave de IA solo se envía a la dirección fija de su proveedor o, en "Otro", a un dominio público por `https`. No se siguen redirecciones.
  - El webhook solo acepta `https` con un dominio público y no sigue redirecciones. El mensaje lleva el evento, la página y el motivo, nunca datos de visitantes, y no puede mencionar a nadie.
  - Todo queda en la cuenta de Cloudflare de quien lo instala.
