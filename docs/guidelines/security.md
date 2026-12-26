# Seguridad

Las reglas de seguridad de este proyecto.

## Secretos

- Nunca en el código ni en el repositorio: se leen de variables de entorno ([.dev.vars.example](../../.dev.vars.example) en local; `npx wrangler secret put <NOMBRE>` en Cloudflare).
- Un secreto que llegó a un commit se da por expuesto y se cambia ([rotate-secrets](../runbooks/rotate-secrets.md)).

## Entradas

<!-- Cómo se valida toda entrada externa (peticiones, archivos, variables) y con qué librería. -->
- Sin librería: cada ruta valida a mano lo que recibe. Las huellas con `/^[a-z0-9]{1,16}$/`, los sitios con `/^[\w-]{1,64}$/`, las imágenes solo JPEG y de unos 600 KB como mucho.
- El JSON mal formado no rompe nada: se descarta y la ruta responde con su error (o `204` en `/collect`).
- `/collect` y `/report` aceptan hasta 500 KB. Un cuerpo mayor se descarta sin guardarlo en memoria, también cuando llega sin `content-length`: se cuenta mientras llega (`src/body.js`). `/capture` hace lo mismo a partir de 1 MB y responde `400` sin llegar a comprobar el permiso. `/collect` valida cada elemento por separado: uno mal formado no descarta a los demás. Solo crea un sitio si el id es válido y trae al menos un elemento válido; `/recipes` y `/api/ping` nunca crean sitios.
- El catálogo propio de cada sitio se valida con `validateCustom` antes de guardarse.

## Acceso

<!-- Cómo se autentica y cómo se comprueban los permisos. -->
- La API del dashboard (`/api/*`, salvo `/api/ping`) exige la cabecera `x-admin-token` igual a `ADMIN_TOKEN`. Sin `ADMIN_TOKEN` configurado, solo responde en local.
- `/collect`, `/recipes`, `/report` y `/capture` son públicas porque las llama el script del sitio. `/capture` solo acepta una imagen con un permiso firmado (HMAC) que caduca en una hora. `/report` nunca cambia una receta activa: hace que la IA proponga otra, como mucho una vez por semana y elemento, y decide una persona.
- La lista `origins` de un sitio descarta las señales de `/collect` y `/report` que un navegador envía desde otro dominio. No es una barrera de seguridad: una petición hecha fuera de un navegador puede omitir la cabecera `Origin` o inventarla, y una petición sin ella se acepta. Lo que llega por esas rutas se trata siempre como no fiable: se valida y nunca cambia una receta activa.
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
