# Changelog

Todos los cambios relevantes del proyecto. Formato [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versiones [SemVer](https://semver.org/lang/es/).

## [Unreleased]

### Added
- Otros proveedores de IA además de ChatGPT: Claude, OpenAI, Gemini, OpenRouter, Mistral, DeepSeek, Groq, Grok o cualquiera compatible con OpenAI, con tu clave (Ajustes → Conecte su IA).
- Inicio de sesión: el dashboard se abre con la huella, el rostro o el PIN del dispositivo, sin contraseñas. `npm run access` crea el enlace de un solo uso con el que se queda como propietario, y hay códigos de recuperación. En Ajustes → Acceso se añaden y se quitan dispositivos.
- El dashboard se instala como app desde el navegador (Ajustes → Argoz como app): su icono y su ventana, sin escribir la dirección.
- Equipo: clientes, proyectos y personas. Se invita con un enlace y cada quien ve solo los clientes o proyectos que se le asignan, para editar o solo mirar. El historial dice quién hizo cada cambio.
- Límites para las rutas públicas: por conexión (`LIMIT`) y filas al día (`DAILY_ROWS`), para que una avalancha no deje sin entrar a su dueño.
- Asistente «Conecte su IA»: eliges proveedor, abres su página de claves y pegas la clave. Argoz la comprueba, elige el modelo y la prueba con un botón de ejemplo; si algo falla, dice qué hacer.
- Primeros pasos: la primera vez, el dashboard guía en cuatro pasos (perfil, códigos de recuperación, proveedor de IA e instalación en el sitio) y avisa cuando llega la primera señal. Se puede dejar para después y seguir donde se quedó.
- Avisos por webhook: un mensaje en Slack, Discord u otro servicio cuando un evento activo deja de aparecer en el sitio (Ajustes → Avisos).
- "Ver en el sitio" abre también el panel de depuración, minimizado, para probar el evento en el mismo paso.
- Pruebas automáticas con `npm test`: lógica, Worker con base local, script en un navegador real y recorrido completo.
- `data-consent="wait"` empieza solo cuando Consent Mode, OneTrust o Cookiebot aceptan la analítica, sin código propio.
- Tres políticas para los eventos que el sitio ya envía: no repetirlos, usar los del sitio o enviar siempre los de Argoz.
- Iframes de dominios permitidos: Argoz lee datos de sus mensajes, con aprobación manual, y recibe los eventos de los que tienen el script.
- Si una receta activa deja de leer un dato obligatorio, la IA propone otra y la decides en el dashboard.

### Changed
- La IA solo aprende de los sitios del mismo cliente. Un sitio sin cliente aprende solo de sí mismo; antes aprendía de todos.
- **Incompatible al activar el inicio de sesión:** desde que hay propietario, la API solo acepta su sesión y la cabecera `x-admin-token` responde `401`. Hasta entonces, una instalación anterior funciona como siempre.
- Las rutas de `/api/` que cambian datos ya no se ejecutan con `GET`: cada ruta solo acepta su método y responde `405` con otro.
- El dashboard está hecho con React. Lo que se ve y se hace es lo mismo; si una vista falla, las demás siguen funcionando y se puede reintentar. Acceso, equipo y demo se descargan solo cuando hacen falta.
- Las pantallas de activar, entrar y recuperar el acceso tienen diseño propio: una tarjeta con un solo paso y el logo en la esquina, sin la barra lateral vacía.
- Argoz trata de usted en todo el dashboard, el panel de depuración y los mensajes de error de la API. Cambia solo el texto de esos mensajes: los códigos y el formato de las respuestas son los mismos.
- El Worker está escrito en TypeScript con Hono. La API no cambia.
- El navegador solo ejecuta en el dashboard el código propio de Argoz (CSP estricta): un script inyectado queda bloqueado.
- El script que se sirve (`/argoz.js`) va minificado: pesa 53,3 kB en vez de 81,7 kB (21,4 kB en vez de 31,6 kB con gzip). Su fuente está en `src/site/argoz/`, en módulos de TypeScript; el comportamiento no cambia.
- `/capture` rechaza con `400` cualquier cuerpo de más de 1 MB sin leer su contenido; antes, con un permiso inválido respondía `403`.
- El límite de nombres de evento (`max_event_names`, 150) ahora se aplica: al alcanzarlo, la IA solo reutiliza los que ya existen.

### Fixed
- Una instalación creada con la primera versión vuelve a guardar las estadísticas de sus eventos: al actualizarse le faltaba una columna.
- Al cambiar de sitio en el dashboard, lo del anterior desaparece al momento y lo que se guarda va siempre al sitio que se ve. Antes, durante la carga, una regla de página podía guardarse en otro sitio.
- Una acción que no se pudo guardar ya no se anuncia como hecha: el aviso dice qué pasó, y pulsar dos veces la envía una sola vez.
- Guardar un ajuste no borra lo que se escribía en otro campo, y al aprobar se conservan lo elegido y la posición de la lista.
- Una señal con datos mal formados, o un patrón inválido propuesto por la IA, ya no impide abrir Eventos.
- "Ver en el sitio" pregunta cuál es la dirección cuando llegan señales de varios dominios: antes abría la que más señales tenía, aunque fuera de otra persona.
- El CSV exportado sale con texto donde una hoja de cálculo leería una fórmula.
- Accesibilidad del dashboard: los avisos se anuncian, las ventanas retienen y devuelven el foco, y todo lo que se pulsa se alcanza con el teclado. Las ayudas se leen también con el teclado, los textos y los bordes contrastan más, y las letras que aprueban o descartan solo actúan con el foco en la lista o en el detalle.
- Los códigos de recuperación y el enlace de una invitación ya no se pierden al pulsar fuera de su ventana, y si no se pueden copiar se avisa.
- El CSV exportado tampoco lleva fórmulas en las hojas de cálculo que separan con punto y coma.
- Una regla por página con muchos comodines ya no puede dejar bloqueado el análisis de los sitios.
- «Ver en el sitio» solo abre el sitio instalado, aunque la ruta recibida apunte a otro.
- El permiso de captura ya no permite probar claves hasta dar con `ADMIN_TOKEN`, y `/collect` guarda como mucho 1000 elementos por envío (el script nunca envía tantos).
- En local y sin clave, la API rechaza lo que envíe otra página abierta en el navegador.
- El dashboard dice qué pasa si falta activarlo, el acceso no sirve o no hay conexión; antes se quedaba en "Cargando…".
- Privacidad: ya no salen valores de `localStorage`, `sessionStorage` ni de mensajes de iframes, ni datos personales en rutas, peticiones, filas u objetos leídos del sitio.
- Valores: los textos con varios números ("3 x $10.000") dan el precio correcto, los identificadores largos no se confunden con teléfonos y las cookies con `=` se leen completas.
- Conversiones: se confirman aunque la petición lleve un id, un doble clic cuenta una vez y las vistas no se repiten si la URL no cambia.
- Contenido que se pinta tarde, listados tardíos, formularios dentro de Shadow DOM y páginas abiertas antes de aceptar el consentimiento también se miden.
- Un formulario que comparte receta con un botón ya no se queda sin medir cuando los dos llevan a la misma página de conversión.
- Un id formado solo por números ya no se le señala a la IA como error, y un aviso de receta dañado ya no frena la reparación de los demás.
- La clave de administración y el permiso de captura se comparan en tiempo constante.
- Un valor dañado en la base (una receta, la configuración de un sitio o un dato interno) ya no hace fallar `/recipes` ni el dashboard: esa fila se ignora.
- Un cuerpo enorme enviado sin `content-length` a `/collect`, `/report` o `/capture` ya no se guarda en memoria antes de descartarse.
- Envíos de más de 64 KB o con la red caída: se dividen y se reintentan.
- Recetas mal formadas, el script instalado dos veces o un `dataLayer` recortado ya no causan errores ni duplicados.
- `/collect` no descarta el paquete por un elemento mal formado, y los sitios nuevos solo se crean con un id y una señal válidos.
- La configuración no se pierde al guardar a la vez desde el dashboard, el cron y la IA.
- El cron no se detiene por un sitio con error, no crea recetas duplicadas y la IA tiene un tiempo máximo.
- La auto-reparación ya no hereda la receta de una acción contraria o de un formulario distinto.
