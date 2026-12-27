# Argoz: Blueprint

Sistema de autotagging que aprende del uso real, propone eventos con IA, se repara solo cuando el sitio cambia y publica únicamente `dataLayer.push`. Los destinos (GA4, Meta, TikTok) se configuran en GTM.

**Índice**
1. [Resumen](#1-resumen)
2. [Principios](#2-principios)
3. [Flujo](#3-flujo)
4. [Arquitectura en Cloudflare](#4-arquitectura-en-cloudflare)
5. [Script del cliente](#5-script-del-cliente)
6. [Backend](#6-backend)
7. [Modelo de datos](#7-modelo-de-datos)
8. [Huella del elemento](#8-huella-del-elemento)
9. [Recetas](#9-recetas)
10. [Salida: nombres, ecommerce y plantillas](#10-salida-nombres-ecommerce-y-plantillas)
11. [Endpoints](#11-endpoints)
12. [Configuración en GTM](#12-configuración-en-gtm)
13. [Seguridad, privacidad y aprobaciones](#13-seguridad-privacidad-y-aprobaciones)
14. [Rendimiento y límites del plan gratuito](#14-rendimiento-y-límites-del-plan-gratuito)
15. [Estructura del repositorio](#15-estructura-del-repositorio)
16. [Criterios de aceptación](#16-criterios-de-aceptación)
17. [Límites residuales](#17-límites-residuales)
18. [Pendientes por confirmar](#18-pendientes-por-confirmar)

---

## 1. Resumen

| Aspecto | Decisión |
|---|---|
| **Qué hace** | Observa a usuarios reales, descubre qué eventos importan, los nombra y los publica en el `dataLayer` |
| **Quién interpreta** | La IA, en el backend. El script solo percibe y ejecuta recetas |
| **Quién decide** | Tú, desde el dashboard (con aprobación automática opcional y limitada) |
| **Dónde corre** | Cloudflare (Workers, D1, KV, Cron, Access) |
| **IA** | "Sign in with ChatGPT" (suscripción) con API key de respaldo |
| **Destinos** | Solo GTM. El script no conoce GA4, Meta ni TikTok |
| **Formato de salida** | Configurable por sitio: nombres, envoltorios y estructura (con soporte nativo del esquema ecommerce de GA4) |

---

## 2. Principios

1. **El script percibe, la IA interpreta.** El cliente no contiene eventos, listas de palabras ("gracias", "comprar"), regex de precios ni reglas por plataforma. Envía lo que ve en bruto.
2. **Lo fijo es formato y seguridad, no negocio.** Son fijos: los límites de GA4, el esquema de los eventos de ecommerce (solo como validador), el filtro anti-PII y las validaciones. Los nombres de GA4 sirven como vocabulario sugerido para la IA, no como reglas de detección.
3. **La IA nunca escribe valores.** Escribe recetas (de dónde leer cada dato). El script lee el valor real en el momento del evento.
4. **La IA propone, tú decides.** La aprobación automática es opcional, se apaga con un interruptor y tiene excepciones obligatorias (sección 13).
5. **Solo `dataLayer.push`.** Todo lo demás se resuelve en GTM.
6. **Nombre interno y nombre de salida separados.** Renombrar lo que ve GTM nunca rompe el aprendizaje ni la auto-reparación.
7. **Falla en silencio.** Ningún error del script o del backend puede afectar al sitio.
8. **Privacidad por diseño.** Nunca se envían valores de formularios, y todo texto pasa por anti-PII antes de salir del navegador.
9. **Los eventos no pasan por Cloudflare.** El `dataLayer.push` ocurre en el navegador. Al backend solo llega lo necesario para aprender.

---

## 3. Flujo

### 3.1 Alto nivel

```
Ver → Enviar → Interpretar → Aprobar → Etiquetar
```

1. **Ver:** el script observa acciones reales y qué pasa después.
2. **Enviar:** un paquete por sesión al backend; allí se agrupa por huella.
3. **Interpretar:** la IA propone nombre, tipo (estándar, ecommerce o personalizado), receta y confianza.
4. **Aprobar:** revisas en el dashboard (o pasa solo, si cumple la política).
5. **Etiquetar:** el script lee los valores reales y hace el `dataLayer.push` con la plantilla del sitio.

### 3.2 Detallado

```
Usuario real
  → script percibe (acciones, resultado, red, iframes, almacenes)
  → paquete por sesión → /collect → D1 (huellas con contador)
  → Cron: ¿se parece a una huella conocida?
        sí → hereda receta (alias "healed")
        no → IA clasifica por lotes → propuesta (evento + tipo + receta + confianza)
  → Dashboard: aprobar / editar / renombrar / rechazar
  → KV: recetas y plantilla de salida del sitio
  → script descarga /recipes → acción → lee valores → valida (esquema) → anti-PII
  → aplica nombres de salida y plantilla → dataLayer.push
  → GTM → GA4 / Meta / TikTok
  → Monitor: cuenta disparos por receta y alerta si uno se apaga
```

### 3.3 Procesos de fondo

- **Auto-reparación:** reconoce elementos cambiados por similitud y les reasigna su receta.
- **Monitor:** alerta si un evento aprendido deja de dispararse.
- **Saturación:** una huella ya aprendida deja de reportarse y el tráfico hacia el backend tiende a cero.

---

## 4. Arquitectura en Cloudflare

| Pieza | Uso |
|---|---|
| **Worker** | Ingesta, recetas, capturas, API del dashboard y conexión con ChatGPT |
| **Archivos estáticos** | `public/`: el script (`argoz.js`), el panel de depuración y el dashboard |
| **D1** | Sitios (con su configuración y sus nombres de salida), huellas, recetas, estadísticas, pasos, historial, reparaciones y estado interno |
| **KV** | Caché de las recetas de cada sitio (clave `r:<sitio>`, una hora) y capturas de elementos (clave `cap:`) |
| **Cron Triggers** | Cada 10 minutos: clasificación, auto-reparación y renovación de la sesión de ChatGPT. A las 03:00: purga |
| **Access** | Opcional y recomendado, delante del dashboard. La API se protege con la sesión del dashboard (sección 13.2) |
| **Secrets** | `ADMIN_TOKEN` (clave de la instalación: cifra lo guardado y permite activar la primera vez), `SETUP_KEY` (enlace de un solo uso de `npm run access`), `TOKEN_KEY` (cifrado de tokens, opcional) y `LLM_KEY` (API key de respaldo, opcional). La dirección del webhook de avisos no es un secreto del Worker: se guarda cifrada en D1 |

D1 actúa como cola de trabajo (estado `pending`), así que no se necesita Queues.

### wrangler.toml

No lleva ids: al desplegar, Cloudflare crea la base D1 y el KV en la cuenta de quien instala.

```toml
name = "argoz"
main = "src/index.js"
compatibility_date = "2026-12-01"

[assets]
directory = "./public"
binding = "ASSETS"
run_worker_first = ["/", "/index.html"]   # "/" lleva al dashboard; la demo solo se sirve en local

[[d1_databases]]
binding = "DB"
database_name = "argoz"

[[kv_namespaces]]
binding = "CACHE"

[vars]
MODEL_FAMILY = "luna"   # solo modelos de ChatGPT cuyo nombre contenga "luna"

[triggers]
crons = ["*/10 * * * *", "0 3 * * *"]
# cada 10 min: clasificar y reparar · 03:00: purga
```

---

## 5. Script del cliente

Es genérico y asíncrono. No usa `eval`, no tiene dependencias y todo va envuelto en `try/catch`.

Se instala con la etiqueta que da **Ajustes → Instalación**: `<script src="https://argoz.TU-SUBDOMINIO.workers.dev/argoz.js" data-site="mi-sitio" async></script>`.

| Atributo o parámetro | Efecto |
|---|---|
| `data-site` | Identificador del sitio; se crea solo la primera vez |
| `data-consent="wait"` | Espera el consentimiento antes de enviar nada (sección 5.7) |
| `?argoz_debug=1` | En el sitio, abre el panel de depuración con lo que detecta y lo que envía. "Ver en el sitio" lo añade solo |

### 5.1 Observación

- **Acciones:** `click` y `submit` delegados en `document` (captura, pasivos). No engancha elementos uno a uno y funciona con SPAs.
- **Rutas:** `pushState`, `replaceState`, `popstate` y `hashchange`. Cada ruta se normaliza a un patrón (`/producto/123` → `/producto/:id`). Solo cuenta como página nueva si cambia la ruta, un parámetro que no sea de campaña o un `#/` de SPA. Si a un evento de página le falta un dato obligatorio, se reintenta durante unos segundos por si el contenido se pinta después.
- **Scroll:** por umbrales, como una huella por ruta normalizada.
- **Video:** reproductores HTML5. Los reproductores embebidos solo son visibles si envían `postMessage` (ver 5.5).
- **Shadow DOM:** los clics se resuelven con `event.composedPath()` y los selectores recorren shadow roots abiertos.

### 5.2 Percepción

Captura estructurada, sin interpretar:

- **Elemento:** rol, texto (limpio de PII), tipo, destino del enlace reducido, campos de formulario como `nombre:tipo`, encabezado de la sección.
- **Aspecto:** tamaño, posición vertical, color de fondo y tamaño de letra.
- **Vecinos:** textos cercanos con su selector CSS.
- **Captura de pantalla:** hoy solo manual. Quien revisa la toma desde el panel de depuración, con un permiso firmado que caduca en una hora, y se guarda con `/capture` para verla en el dashboard. Nunca se toma en el navegador de los visitantes ni se envía a la IA. Pendiente: captura opcional para la IA, apagada por defecto, solo para baja confianza y con textos sensibles enmascarados; requiere comprobar que el proveedor de IA admite imágenes.

### 5.3 Resultado de la acción y finalización

Tras cada acción, durante ~900 ms, se registra en bruto:

- **Diferencia del DOM:** textos y roles de los nodos que aparecen (por ejemplo, `role=dialog`).
- **Red:** método, ruta y código de estado de las peticiones `fetch`/XHR. Nunca contenido ni cabeceras.
- **Navegación:** si cambió la ruta.

**Entre páginas:** antes de navegar se guarda la acción pendiente en `sessionStorage`; la página siguiente envía una **continuación** (ruta, título, primer encabezado). La ventana es configurable (`continuation_minutes`, 30 por defecto) para cubrir pasos largos como un pago.

**Confirmación de conversiones (implementado, agnóstico al stack):** la IA solo marca si un evento es una conversión (`conversion: true`) y, si es una acción, el texto de éxito que vio (`success_text`). La mecánica la fija el servidor en `recipes.confirm`:
- **Acción** (envío AJAX, clic): se espera a que la petición de escritura observada responda 2xx **y**, si hay texto de éxito, a que ese texto aparezca en pantalla. Muchos backends (WordPress `admin-ajax`, CF7, GraphQL) responden 200 aunque fallen, y el script nunca lee cuerpos. Las peticiones se ven por el interceptor de `fetch`/XHR y, si la app lo esquiva, por `PerformanceObserver`. Los identificadores de la ruta se comparan como `:id`. Un doble clic o un reenvío mientras se espera cuenta una sola conversión, salvo en el carrito, donde cada clic suma. El mensaje se detecta si es un nodo nuevo, un texto cambiado o un nodo que pasa a verse.
- **Página de confirmación** (sea cual sea su URL): solo cuenta si se llegó tras una acción en la sesión o desde otro sitio (`referrer`, p. ej. pasarela de pago). Recargas, atrás/adelante y visitas directas no cuentan.
- Regla fija anti-duplicado: si una acción lleva a una página con el mismo evento, la conversión es la página y la acción pasa a `form_submit` / `<evento>_click`.

**Registros completados:** la IA compara acción y resultado. Un `POST` con 2xx más un mensaje de confirmación o una ruta nueva indica éxito; un 4xx/5xx o mensajes de validación indican fallo. Así separa `sign_up_attempt` de `sign_up`. Una receta puede declarar `confirm` (por ejemplo, un `POST` a cierta ruta con 2xx) para que el script retrase el push hasta verlo y no emita nada si falla.

### 5.4 Funnels

- Cada acción lleva un ID de sesión anónimo y aleatorio (sin cookies de terceros ni datos personales).
- El backend guarda el orden de las acciones de cada sesión (tabla `steps`) y `/api/flows` devuelve las 30 transiciones más frecuentes.
- Pendiente: que la IA detecte los caminos que terminan en conversión, nombre las etapas y proponga el funnel.
- Pendiente: que el dashboard muestre la tasa de paso y de abandono por etapa. Los eventos con nombres correctos también permiten armar embudos en GA4.

### 5.5 Iframes y `postMessage`

- **Iframe como paso intermedio:** se registra su aparición, dominio, tamaño, título y cuándo gana el foco (`document.activeElement`). La secuencia queda `acción → iframe → vuelta a una ruta propia`, y la IA deduce la conversión por el regreso.
- **`postMessage` del hijo:** se envía el `origin` y la **forma** del mensaje (claves y tipos), nunca los valores. Los valores se activan por origen desde el dashboard, con anti-PII. Las recetas pueden usar la fuente `message`, siempre con validación estricta de `origin` contra la lista permitida del sitio.
- **Iframe de subdominio propio:** como es otro origen, el padre no puede leer su DOM. Se instala el mismo script en el iframe: detecta `window !== window.top`, recibe el ID de sesión del padre por `postMessage`, observa por su cuenta y envía sus pushes al padre, que los reenvía a su `dataLayer` solo si el origen está en `allowed_frame_origins`. El iframe también comprueba el origen del padre, así que la lista lleva los dos dominios. Si el padre no contesta en 10 segundos, los eventos se quedan en el `dataLayer` del iframe; sigue llamando cada 5 segundos, por si la página acepta el consentimiento más tarde, y al conectar los siguientes ya van a la página.
- **Iframes de terceros:** solo son observables su aparición, el foco, sus `postMessage` y el retorno a una ruta propia.

### 5.6 Cookies, `localStorage` y `sessionStorage`

- **Alcance:** `localStorage` y `sessionStorage` del mismo origen y cookies no `HttpOnly` (las `HttpOnly` son invisibles para JavaScript). El `localStorage` no se comparte entre subdominios; las cookies sí, si se fijaron para el dominio padre.
- **Descubrimiento:** solo **nombres de claves y forma del JSON**, nunca valores.
- **Recetas:** fuentes `storage` (almacén, clave y ruta interna) y `cookie` (nombre), leídas en el momento del evento.
- **Restricciones:** estas recetas siempre requieren aprobación manual y respetan una lista de nombres sensibles (`token`, `session`, `auth`...). Ver sección 13.

### 5.7 Compatibilidad con stacks

El script trabaja sobre el HTML renderizado, así que no depende del lenguaje del servidor, framework ni CMS.

- **Clases CSS con hash:** las recetas prefieren anclas estables (`id`, `data-*`, `aria-*`, rol, texto) y llevan selectores de respaldo (sección 9).
- **Inventario de datos expuestos:** una vez por página se envían solo **claves y tipos** de JSON-LD, meta tags y variables globales no estándar. Así la IA descubre dónde está el precio o el ID de producto de Shopify, WooCommerce, Wix o un desarrollo a medida, sin reglas por plataforma.
- **Eventos que el sitio ya emite:** se observan los `dataLayer.push` ajenos (nombre y claves, sin valores) para inferir el envoltorio, evitar duplicados y usarlos como fuente (sección 10.5).
- **Consentimiento:** se lee el estado de Consent Mode que ya circula por el `dataLayer`. Con `data-consent="wait"` el script empieza cuando esa señal, o la de OneTrust o Cookiebot, acepta la analítica. Si hay valores por defecto por región (`region`), no se sabe cuál le toca al visitante y se trata como sin consentimiento: hace falta su respuesta (`update`) o la de OneTrust o Cookiebot. Un banner propio la da al aceptar con `window.dispatchEvent(new Event('argoz:consent'))`.
- **Idioma:** la interpretación la hace la IA, por lo que funciona en cualquier idioma.

### 5.8 Envío por lotes y saturación

- **Un paquete por sesión:** el script acumula huellas nuevas, contadores de disparos y pasos, y los envía al cerrar u ocultar la página (`sendBeacon`, con `fetch` `keepalive` y `text/plain` como respaldo). Deduplica por `fp + resultado` y aplica el muestreo del sitio. Se divide en partes de menos de 60 KB; la que no sale espera en `sessionStorage` y se envía en el siguiente intento o en la página siguiente.
- **Huellas, no ocurrencias:** mil clics en el mismo botón son una huella con un contador.
- **Saturación:** cuando una huella tiene receta aprobada y `saturation_samples` muestras, el servidor la marca `saturated`, el script deja de reportarla y solo acumula su contador. El tráfico hacia el backend tiende a casi cero; solo despiertan los elementos nuevos o cambiados.
- **Respaldo local:** las recetas se guardan en `localStorage` por si la red falla.

### 5.9 Aplicación de recetas y push

Al ocurrir una acción con receta:

1. Resuelve cada parámetro con su fuente (sección 9) y sus respaldos.
2. Valida contra el esquema del evento (sección 10.2) y los límites de formato.
3. Pasa los textos por anti-PII.
4. Aplica los nombres de salida y la plantilla del sitio (secciones 10.1 y 10.3).
5. Hace el `dataLayer.push`.

Con `?argoz_debug` imprime cada captura y cada push en consola.

---

## 6. Backend

### 6.1 Ingesta (`/collect`)

- Responde siempre 204, incluso ante errores.
- Valida el tamaño máximo (500 KB), cada elemento por separado y el origen, si el sitio tiene una lista de orígenes permitidos. Un sitio nuevo solo se crea con un id válido y al menos un elemento válido.
- Acepta **paquetes por sesión** y los aplica en pocas escrituras (*upsert* con contador).
- Actualiza las estadísticas diarias con los contadores del paquete.
- Las señales de un dominio marcado como de pruebas no se guardan ni se clasifican.
- La saturación la aplica el script: deja de enviar las huellas ya aprendidas (sección 5.8).

### 6.2 Clasificador (IA)

- **Entrada:** contexto del elemento, resultado observado, eventos que el sitio ya tiene, hasta 3 recetas parecidas aprobadas a mano (de cualquier sitio) y el inventario de datos expuestos.
- **Salida (JSON estricto):** `{ event, params, confidence, reason, conversion, section, success_text }`. El tipo (`standard`, `ecommerce` o `custom`) no lo decide la IA: sale del catálogo.
- **Reglas del prompt:**
  - El nombre del evento tiene que estar en el catálogo: el estándar de GA4 más el propio del sitio (`src/catalog.js`). La IA no inventa nombres.
  - Reutilizar un nombre existente si el comportamiento se parece.
  - Si ningún evento del catálogo encaja, devolver `ignore`. Un evento nuevo se añade antes al catálogo propio del sitio (`PUT /api/catalog`).
  - Devolver `ignore` para elementos sin valor analítico.
  - Respetar `max_event_names`: al llegar al tope, solo reutilizar nombres o devolver `ignore`.
  - Nunca escribir valores: solo recetas con las fuentes permitidas.
- **Validación del servidor:** formato de nombre, fuentes permitidas, parámetros del catálogo, obligatorios del evento si es de ecommerce, y que la receta no fije un valor visto en la página. Si falla, un reintento con el error. Si aún falta un obligatorio, el elemento queda descartado y se puede restaurar.
- **Doble pasada:** cada elemento se pregunta dos veces a la vez. Si las respuestas no coinciden, la propuesta queda con una duda que resuelve una persona. Se apaga con `double_check`.
- **Lotes:** hasta 10 huellas por pasada; el resto espera a la siguiente. Una sola pasada a la vez por sitio, aunque coincidan el cron y el botón Clasificar. Una respuesta inservible deja solo esa huella pendiente; un fallo del proveedor (o más de 90 segundos sin respuesta) detiene la pasada.

### 6.3 Auto-reparación

1. El script envía una huella nueva (cambió texto, clase o estructura).
2. El cron calcula su **similitud** con las huellas aprobadas del sitio: tokens del texto, etiqueta y rol, destino, campos, encabezado, rutas compartidas y resultado observado. No hereda si cada lado tiene palabras o destinos que el otro no (Activar y Desactivar), ni entre formularios con campos distintos.
3. **Similitud alta (0,75 o más):** se crea un alias y hereda la receta. Si el original estaba activo, queda `healed` y activo de inmediato: la receta es la misma y lo que llega a GA4 no cambia. Si el original solo estaba propuesto, queda propuesto.
4. **Similitud media o baja:** va al clasificador con los candidatos más parecidos para decidir si es el mismo evento.
5. **Receta que ya no resuelve datos:** el script avisa en `/report`, una vez por sesión. Con tres sesiones, y si falla la mayoría de los intentos de sus dos últimos días con uso, se pide una receta nueva con el contexto actual, como mucho una vez por semana y elemento. La activa no cambia: la nueva queda "Por decidir" en el dashboard.
6. Cada reparación queda en `heal_log`.

Todo opera sobre el **nombre interno**, así que renombrar la salida no afecta la reparación.

### 6.4 Monitor y alertas

- **Estadísticas:** disparos por receta y por día, alimentadas por los contadores del paquete de fin de sesión.
- **Alerta si** una receta cae por debajo del 20 % de su línea base de 7 días con tráfico normal, o si los parámetros sin resolver superan un umbral.
- **Otras alertas:** token de IA por caducar, límite del plan alcanzado, cola de pendientes que no baja, cercanía al tope de nombres, colisión de nombres de salida.
- **Salud:** por cada evento activo, el dashboard muestra si funciona, tiene problemas o está caído (`/api/health_events`): más de la mitad de los intentos de los últimos 14 días sin enviar, o un elemento que ya no aparece en su página.
- **Canales:** el dashboard y, si se configura en Ajustes → Avisos, un webhook por sitio (Slack, Discord u otro que acepte `{ "text": … }`). El webhook solo avisa de eventos caídos: una vez por caída, y una sola vez si caen muchos a la vez. Pendiente: Teams, que pide otro formato.

### 6.5 Dashboard

- Elementos por sitio y ruta, con evento, tipo, receta, confianza, estado y disparos.
- Acciones: aprobar, rechazar, **editar receta**, **renombrar salida**, fusionar huellas, desactivar y reactivar.
- Editor de la **plantilla de salida** y de las reglas globales de nombres, con vista previa del `push` resultante.
- Funnels, reparaciones recientes y alertas.
- Interruptores por sitio: aprobación automática (con umbral), muestreo, consentimiento, política de duplicados.
- Conexión con ChatGPT: estado del token, expiración, límite del plan y reautorización.

### 6.6 Proveedor de IA

`src/aikey.js` elige quién responde: ChatGPT si está conectado y sin pausa; si no, el proveedor con clave de Ajustes; si no, la clave del Worker (`LLM_KEY`). En Ajustes se puede poner la clave antes que ChatGPT. Sin ninguno, el dashboard avisa de que falta una IA.

**A. Sign in with ChatGPT (principal)**
- Autorización desde el dashboard. Scopes: identidad, `offline_access` y `resource.invoke` con `chatgpt.tokens.use.direct`.
- Conexión: **Ajustes → ChatGPT → Conectar** abre el inicio de sesión. La pestaña termina en `http://127.0.0.1:1455/auth/callback?...` y no carga, es lo esperado: esa dirección se copia en el dashboard y se pulsa **Completar**.
- Llamadas a la Responses API con el token como bearer, `store: false` y `stream: true`.
- Tokens **cifrados** en D1 (AES-GCM) con la clave `TOKEN_KEY` o, si falta, una derivada de `ADMIN_TOKEN`.
- El token de acceso se renueva antes de usarlo si le quedan menos de 5 minutos. El refresh token dura unos 30 días según la documentación actual, así que el cron de cada 10 minutos lo renueva si lleva más de 7 días sin renovarse.
- Manejo de errores: **429** por límite del plan (pausa de una hora y aviso); **401** (se renueva el token y se reintenta una vez); sesión caducada o revocada, como `invalid_grant` (se borran los tokens, se avisa y, si hay API key de respaldo, se usa).
- Al implementar: confirmar el contrato exacto y las limitaciones del preview en developers.openai.com. El flujo está pensado para apps de código abierto.

**B. Otro proveedor, con clave puesta en el dashboard**
- Ajustes → Conecta tu IA, un asistente de tres pasos (elegir, conseguir la clave, pegarla): Claude, OpenAI, Gemini, OpenRouter, Mistral, DeepSeek, Groq, Grok u otro servicio compatible con chat completions (dirección `https` con un dominio público). La tabla está en `src/providers.js`.
- Al guardar la clave se comprueba pidiendo la lista de modelos. Si la cuenta ofrece el modelo recomendado de la tabla, se elige solo; si no, lo elige la persona. Se puede cambiar en Opciones avanzadas.
- Las claves de Claude (`sk-ant-`) y OpenRouter (`sk-or-v1-`) se reconocen por su comienzo y van a su proveedor aunque se haya elegido otro. Con un servicio propio se respeta la dirección escrita.
- Después se clasifica un botón de ejemplo: es una petición real, que se cobra en la cuenta de la persona, y se avisa antes. Si falla, el dashboard dice qué hacer (clave, saldo o modelo).
- La clave se guarda **cifrada** en D1, como los tokens de ChatGPT.

**C. Clave del Worker (respaldo)**
- Cualquier servicio compatible con chat completions, con la clave en secretos (`LLM_KEY`, y opcionales `LLM_URL` y `LLM_MODEL`). Se usa cuando no hay ninguna de las anteriores.

---

## 7. Modelo de datos

El esquema real está en `schema.sql`. El Worker lo aplica solo al arrancar (`src/schema.js`): crea lo que falta y añade las columnas nuevas a las bases creadas con versiones anteriores. El resumen por entidad está en [data-model](../../data-model.md).

```sql
create table if not exists sites(id text primary key, name text, config text);   -- config: JSON con los ajustes del sitio
create table if not exists elements(
  site text, fp text, kind text, ctx text, outcome text, count integer default 1, paths text,
  recipe_id integer, alias_of text, status text default 'pending', first_seen integer, last_seen integer,
  outcomes text,   -- JSON: hasta 4 resultados distintos vistos (p. ej. éxito y error)
  section text,    -- páginas: tipo de página (home, listado, producto…) para el parámetro section
  vals text,       -- JSON: valores distintos vistos por parámetro (máx. 20 c/u)
  last_present integer, misses integer default 0, present_ever integer default 0,   -- salud: ¿sigue el elemento en su página?
  primary key(site, fp));
create table if not exists recipes(
  id integer primary key autoincrement, site text, event text, kind text default 'custom', params text,
  confidence real, reason text, sensitive integer default 0, created_by text, updated_at integer,
  confirm text,    -- JSON: cuándo se envía una conversión
  review text,     -- JSON: propuesta alternativa que decide una persona
  approved_how text);   -- manual | bulk | auto | variant
create table if not exists stats(site text, fp text, day text, fires integer default 0, unresolved integer default 0, covered integer default 0, primary key(site, fp, day));
create table if not exists steps(site text, sid text, fp text, i integer, t integer);
create table if not exists changes(site text, t integer, fp text, event text, action text, detail text);   -- historial del plan de medición
create index if not exists idx_changes on changes(site, t);
create table if not exists heal_log(id integer primary key autoincrement, site text, old_fp text, new_fp text, score real, at integer);
create table if not exists ai_state(k text primary key, v text);
create index if not exists idx_el on elements(site, status);
create index if not exists idx_steps on steps(site, sid, i);
```

Columnas que `src/schema.js` añade a una base anterior si faltan: en `elements`, `outcomes`, `section`, `vals`, `last_present`, `misses` y `present_ever`; en `recipes`, `confirm`, `review` y `approved_how`.

Valores de `elements.status`: `pending`, `proposed`, `approved`, `healed`, `rejected`, `ignored` y `merged` (un elemento sustituido por el que lo reemplazó).

**Configuración del sitio.** No hay una columna por ajuste: todo va en `sites.config`, como JSON. `PUT /api/config` solo acepta estas claves:

| Clave | Contenido |
|---|---|
| `template`, `clear_after`, `source` | Plantilla de salida, claves que se limpian tras cada push y valor del parámetro `source` (sección 10.3) |
| `prefix`, `suffix`, `case`, `names` | Reglas de nombres de salida y tabla `interno → salida` (sección 10.1) |
| `pages` | Reglas por página: `pattern`, `priority`, `watch` e `ignore` |
| `templates` | Plantillas de URL aprendidas |
| `origins`, `test_origins`, `allowed_frame_origins` | Orígenes permitidos para `/collect`, dominios de pruebas y dominios de iframes |
| `auto_approve`, `auto_threshold`, `double_check` | Aprobación automática, su umbral (0,9 por defecto) y doble pasada de la IA |
| `saturation_samples`, `max_event_names` | Muestras hasta la saturación (30) y tope de nombres de evento (150) |
| `duplicate_policy`, `dedupe_site` | Política de duplicados (sección 10.5); `dedupe_site` es el ajuste anterior |
| `consent_strict` | Consentimiento estricto |
| `currency` | Moneda del sitio, código de tres letras |
| `catalog` | Catálogo propio del sitio; se guarda con `PUT /api/catalog` |

**Estado interno (`ai_state`).** Clave y valor:

| Clave | Contenido |
|---|---|
| `schema` | Versión del esquema aplicada |
| `cg:tokens`, `cg:pending` | Tokens de ChatGPT y conexión en curso, cifrados |
| `cg:client`, `cg:host`, `cg:model`, `cg:models`, `cg:paused`, `cg:error`, `cg:lock` | Registro, modelo elegido, pausa, último error y bloqueo de renovación de ChatGPT |
| `error` | Último error de la clasificación |
| `lock:classify:<sitio>` | Bloqueo: una sola pasada a la vez por sitio |
| `report:<sitio>:<huella>` | Aviso de una receta que ya no lee un dato |
| `origins:<sitio>`, `seen:<sitio>` | Dominios desde los que llegan señales y última señal |
| `dl:<sitio>` | Eventos que el sitio ya envía: nombres y nombres de parámetros |
| `inv:<sitio>` | Último inventario de página recibido |

**Pendiente.** Lo que esta especificación promete y aún no tiene tabla ni ajuste: funnels propuestos por la IA (`funnels`), alertas guardadas (`alerts`), muestreo por sitio (`sample_rate`) y ventana de continuación configurable (`continuation_minutes`).

---

## 8. Huella del elemento

`fp = hash(tag | role | type | texto normalizado | destino reducido | campos del formulario)`

- **No incluye la ruta**, para que el mismo botón en varias páginas sea un solo candidato.
- Texto en minúsculas, sin acentos ni espacios repetidos, recortado.
- Destino: ruta interna, host externo o esquema (`tel:`, `mailto:`).
- Huellas de ruta: patrón con segmentos numéricos o UUID reemplazados por `:id`.

### 8.1 Páginas (rutas)

Las cargas de página también se clasifican con IA, igual que los clics. No hay reglas por tipo de sitio: cada web es distinta y la IA decide a partir del contexto.

- **Contexto enviado:** ruta normalizada, título, `h1`, tipos de JSON-LD (incluido `@graph`), `og:type` y `from` (texto de la acción que llevó a la página, por continuación o navegación SPA, con una ventana de 30 minutos).
- **Qué propone la IA:** un evento solo si la página tiene valor por sí misma. Por ejemplo, el detalle del contenido principal del sitio (producto, inmueble, curso, artículo…) o una página de confirmación tras una conversión (pedido, lead, registro, reserva, cotización…), con el nombre de lo que hace ese sitio. El resto de páginas se devuelven como `ignore`, y nunca `page_view`, porque GTM ya lo envía.
- **Similitud por plantilla:** si la página tiene un tipo de contenido (JSON-LD distinto de los de todo el sitio, como `Organization` o `WebSite`, u `og:type` distinto de `website`), el último segmento (el slug) no cuenta. Así `/producto/a` y `/producto/b` comparten receta con una sola llamada a la IA. Las páginas nuevas de una plantilla ya ignorada se ignoran sin llamar a la IA.
- **Límite:** una ficha nunca vista no dispara su evento hasta la siguiente pasada del cron, que le asigna la receta de su plantilla. Las fichas sin JSON-LD ni `og:type` se clasifican una a una.

---

## 9. Recetas

Una receta define **de dónde** sale cada dato, nunca el dato.

```json
{
  "event": "add_to_cart",
  "kind": "ecommerce",
  "params": {
    "currency": { "source": "jsonld", "path": "offers.priceCurrency" },
    "value":    { "source": "jsonld", "path": "offers.price", "type": "number" },
    "items": {
      "source": "array",
      "of": [{
        "item_id":   { "source": "meta", "name": "product:retailer_item_id" },
        "item_name": { "source": "dom", "selector": "h1", "fallbacks": ["[itemprop=name]"] },
        "price":     { "source": "dom", "selector": "p.price", "extract": "number" },
        "quantity":  { "source": "dom", "selector": "input[name=qty]", "attr": "value", "type": "number", "default": 1 }
      }]
    }
  }
}
```

### Fuentes

| Fuente | Lee de | Notas |
|---|---|---|
| `const` | Valor fijo | Solo para datos que no cambian |
| `element` | El elemento clicado: su texto o uno de sus atributos | |
| `item` | Textos del bloque repetido (tarjeta, fila) donde está el elemento | Por prominencia, número, patrón o posición; no necesita selector |
| `page` | Textos visibles de la página | Mismas opciones que `item` |
| `rows` | Filas repetidas de la página, para `items` | Dentro, `item` se refiere a cada fila |
| `memory` | Último valor que leyó un evento anterior de la misma sesión | Para los pasos siguientes del embudo |
| `path`, `url` | Segmento de la ruta, o patrón sobre la URL | |
| `section`, `zone` | Tipo de página y zona del clic | Los calcula Argoz, con valores fijos |
| `dom` | Selector CSS (con `attr` opcional) | Admite `fallbacks` |
| `meta` | Meta tags | |
| `jsonld` | Ruta con puntos dentro del JSON-LD | |
| `global` | Variable JS (por ejemplo `window.product`) o `dataLayer` existente | |
| `url_param` | Parámetro de la URL | |
| `selected` | Texto de la opción elegida | |
| `storage` | `localStorage`/`sessionStorage`, clave y ruta interna | **Sensible**: aprobación manual |
| `cookie` | Cookie no `HttpOnly` | **Sensible**: aprobación manual |
| `message` | Último `postMessage` de un origen permitido | **Sensible**: aprobación manual |
| `array` | Construye listas (`items`) a partir de sub-recetas | |

`extract: "number"` convierte un texto como "89,90 €" en 89.9 (utilidad genérica, sin conocimiento de monedas).

Cualquier parámetro puede llevar `or`: una lista de recetas que se prueban en orden cuando la fuente principal no da nada.

### Reglas para elegir selectores

La IA prefiere anclas estables (`id`, `data-*`, `aria-*`, rol, texto) frente a clases con hash (styled-components, CSS Modules, Tailwind compilado). Cada parámetro `dom` puede llevar `fallbacks`. Si todos fallan, el script reporta el fallo y se pide una receta nueva.

### Validación antes de cada push

- Nombre interno: `^[a-z][a-z0-9_]{0,39}$`.
- Esquema del evento si es de ecommerce (sección 10.2).
- Máximo 25 parámetros planos y nombres de 40 caracteres o menos; valores de texto de 100 caracteres o menos. (Límites de GA4: verificar las cifras vigentes, incluidas las de `items`.)
- `type: number` debe resolver a un número finito; `currency` debe ser un código de tres letras.
- Si falta un dato, se omite el parámetro y se cuenta como `unresolved`. Nunca se inventa un valor.

---

## 10. Salida: nombres, ecommerce y plantillas

### 10.1 Nombre interno y nombre de salida

| Nombre | Quién lo usa | Ejemplo |
|---|---|---|
| **Interno (canónico)** | Recetas, dashboard, funnels, auto-reparación | `add_to_cart` |
| **De salida** | Lo que se escribe en el `dataLayer` y ve GTM | `atm_add_cart` |

Por defecto son iguales. Se puede cambiar:

1. **Un evento concreto**, desde el dashboard.
2. **Reglas globales por sitio:** prefijo, sufijo y formato (`snake_case`, `camelCase`, `kebab-case`).
3. **Tabla de mapeo** `interno → salida`, importable y exportable en JSON, para estándares con lista oficial de nombres.
4. **Parámetros** (`item_name` → `producto_nombre`) y **claves del envoltorio** (`event`, `ecommerce`).

Reglas:
- El nombre de salida cumple el formato configurado del sitio (por defecto, los mismos límites de GA4).
- No puede haber colisiones: dos eventos no terminan con el mismo nombre de salida. El dashboard lo avisa antes de guardar.
- Cada renombrado queda registrado con fecha y se avisa de que cambia lo que recibe GA4 desde ese momento. En GA4 un nombre distinto es un evento nuevo, y el histórico conserva el nombre anterior.

### 10.2 Esquema de ecommerce (validador)

El esquema de GA4 se usa solo para **comprobar que el payload sale bien formado**. La IA sigue decidiendo qué elemento corresponde a cada evento.

| Evento | Datos esperados |
|---|---|
| `view_item_list`, `select_item` | `items[]`, opcionalmente lista (`item_list_id`, `item_list_name`) |
| `view_item`, `add_to_cart`, `remove_from_cart`, `view_cart` | `currency`, `value`, `items[]` |
| `begin_checkout`, `add_shipping_info`, `add_payment_info` | `currency`, `value`, `items[]`, más `coupon`, `shipping_tier` o `payment_type` según el evento |
| `purchase`, `refund` | `transaction_id`, `currency`, `value`, `items[]` |

Campos de cada elemento de `items[]`: `item_id`, `item_name`, `price`, `quantity` y, si existen, `item_brand`, `item_category` (hasta `item_category5`), `item_variant`, `discount`, `coupon`, `index`.

Confirmar los campos obligatorios vigentes en la documentación de GA4.

**Comportamiento si faltan datos:**
- Falta un campo obligatorio (por ejemplo `transaction_id` en `purchase`) → no se emite como evento de ecommerce, se cuenta como `unresolved` y aparece en el dashboard.
- Nunca se rellena con valores inventados ni con valores por defecto.

### 10.3 Plantilla de salida (estándar del sitio)

Cada sitio define cómo se arma el objeto del `push`. La plantilla del sitio de referencia es:

| Clave | Contenido |
|---|---|
| `event` | Valor fijo por tipo (`atm_event` o `atm_ecommerce`). **Es lo que dispara el trigger de GTM.** |
| `event_name` | Nombre de salida del evento (sección 10.1), por ejemplo `add_to_cart` |
| `event_data` | Parámetros de los eventos estándar y personalizados, como objeto plano |
| `ecommerce` | Bloque de ecommerce: `currency`, `value`, `items[]` |

```json
{
  "standard":  { "event": "atm_event",     "event_name": "{{event}}", "event_data": "{{params}}" },
  "custom":    { "event": "atm_event",     "event_name": "{{event}}", "event_data": "{{params}}" },
  "ecommerce": { "event": "atm_ecommerce", "event_name": "{{event}}", "ecommerce":  "{{ecommerce}}" }
}
```

Es la clave `template` de la configuración del sitio. La lista de claves que se limpian va aparte, en `clear_after`: `["event_data", "ecommerce"]`.

Resultado para un evento normal y uno de ecommerce:

```js
dataLayer.push({ event: "atm_event", event_name: "login_start",
                 event_data: { name: "click_cta", location: "header" } });

dataLayer.push({ event: "atm_ecommerce", event_name: "add_to_cart",
                 ecommerce: { currency: "EUR", value: 89.9, items: [ /* ... */ ] } });
```

Después de cada push, el script limpia los bloques de datos para que no se arrastren al evento siguiente:

```js
dataLayer.push({ event_data: null, ecommerce: null });   // sin clave "event": no dispara ninguna tag
```

- **Tres plantillas** (`standard`, `custom`, `ecommerce`) para que cada tipo use su envoltorio. Estándar y personalizado comparten forma.
- **Modo plano:** una plantilla sin envoltorio para sitios que no lo usan.
- **`clear_after`:** lista de claves que se ponen en `null` con un push extra **inmediatamente después** de cada evento (en este sitio, `event_data` y `ecommerce`). Como ese push no lleva la clave `event`, no dispara tags. Vacía, no se limpia nada. Pendiente: un modo `before`, si otro estándar lo exige.
- Los parámetros de los items siguen los campos estándar de GA4 (`item_id`, `item_name`, `price`, `quantity`, etc.).
- Los marcadores aceptan los nombres de salida de 10.1 para claves y parámetros.
- Parámetro opcional dentro de `event_data`: `source: "argoz"`, para distinguir lo automático en GTM (clave `source` de la configuración; con `null` no se envía). Pendiente: un `event_id` estable por acción, para deduplicar con integraciones server-side.

### 10.4 Cómo se obtiene la plantilla

1. **Inferida:** al observar los `dataLayer.push` propios del sitio (5.7), la IA propone la forma del envoltorio y las claves.
2. **Confirmada por ti:** la editas en el dashboard con vista previa del push resultante.
3. **Manual:** puedes definirla desde cero.

### 10.5 Eventos que el sitio ya emite

Política por sitio (`duplicate_policy`):

| Política | Comportamiento |
|---|---|
| `skip` (por defecto) | Si el sitio acaba de emitir ese evento con los mismos parámetros, Argoz no lo duplica |
| `adopt` | Argoz no emite, aunque los parámetros sean otros, y guarda lo que el sitio publica (por ejemplo, `items`) para completar los pasos siguientes. Espera 1,5 segundos antes de enviar el suyo, por si el del sitio llega después. En un evento de página cuenta todo lo que el sitio envió desde que empezó la página (o 3 segundos antes, si acaba de cambiar); en los demás, desde 3 segundos antes. Con consentimiento, el `transaction_id` de una compra del sitio se recuerda y Argoz no la repite. Lo que cubre el sitio se cuenta aparte (`covered`), no como envío ni como fallo |
| `replace` | Argoz emite y se avisa de que hay que desactivar el origen duplicado |

---

## 11. Endpoints

Las rutas reales del Worker (`src/index.js`, `src/api.js`, `src/collect.js` y `src/capture.js`). El contrato completo, con parámetros, cuerpos y respuestas, está en [openapi.json](../../api/openapi.json), y sus reglas en [api](../../guidelines/api.md).

**Archivos estáticos** (no pasan por el Worker, salvo `/`):

| Ruta | Función |
|---|---|
| `/argoz.js` | Script del sitio |
| `/argoz-debug.js` | Panel de depuración; solo se carga con `?argoz_debug=1` |
| `/dashboard` | Interfaz. `/` redirige aquí; en local, `/` sirve la tienda de ejemplo |

**Públicas** (las llama el script del sitio):

| Ruta | Método | Función |
|---|---|---|
| `/collect` | POST | Ingesta de paquetes por sesión; responde siempre 204 |
| `/recipes?site=` | GET | Recetas activas, huellas saturadas y configuración de salida (con caché en KV). Con `preview=1`, también las propuestas no sensibles, para simular |
| `/report` | POST | Aviso de una receta activa que ya no lee un dato obligatorio; responde siempre 204 |
| `/capture` | POST | Guarda la captura de un elemento, solo con un permiso firmado |

**Del dashboard** (`/api/*`, con la sesión de quien entró y `?site=`; `/api/ping` no la pide). Las de acceso, `/api/auth/*`, están en [openapi.json](../../api/openapi.json):

| Ruta | Método | Función |
|---|---|---|
| `/api/ping` | GET | Comprueba que el Worker responde |
| `/api/sites` | GET | Sitios, con su número de elementos |
| `/api/elements` | GET | Elementos del sitio con su receta |
| `/api/status` | POST | Aprobar, descartar o restaurar un elemento |
| `/api/approve_all` | POST | Aprobar en bloque las propuestas sin duda ni datos sensibles |
| `/api/review` | POST | Resolver una duda: quedarse con la receta actual o con la alternativa |
| `/api/rename` | POST | Cambiar el nombre de salida de un evento |
| `/api/config` | GET, PUT | Configuración del sitio: plantilla de salida, reglas de nombres y ajustes |
| `/api/catalog` | GET, PUT | Catálogo de eventos y parámetros: el estándar y el propio del sitio |
| `/api/pages` | GET, PUT | Reglas por página y rutas vistas |
| `/api/classify` | POST | Forzar una pasada de clasificación |
| `/api/changes` | GET | Historial del plan: los últimos 50 cambios |
| `/api/flows` | GET | Las 30 transiciones más frecuentes entre acciones |
| `/api/alerts` | GET | Avisos de caída y de datos sin resolver en las páginas vigiladas |
| `/api/health` | GET | Estado de la instalación, de la IA y de los elementos |
| `/api/health_events` | GET | Salud de cada evento activo |
| `/api/ai` | GET, PUT, POST | IA con clave: ver cuál responde, guardar la clave, elegir modelo y orden, o quitarla; `POST` la prueba con un botón de ejemplo |
| `/api/ai_models` | GET | Modelos de texto que ofrece esa clave |
| `/api/webhook` | GET, PUT, POST | Webhook de avisos: ver el servicio, guardarlo o quitarlo, y enviar una prueba |
| `/api/activity` | GET | Envíos por día de los últimos 7 días |
| `/api/captoken` | GET | Permiso firmado para guardar una captura |
| `/api/captures` | GET | Huellas que tienen captura |
| `/api/capture` | GET | Imagen de una captura |
| `/api/chatgpt/status` | GET | Estado de la conexión con ChatGPT |
| `/api/chatgpt/start`, `/api/chatgpt/finish` | POST | Empezar y completar la conexión |
| `/api/chatgpt/model`, `/api/chatgpt/models` | POST | Elegir el modelo y volver a pedir la lista |
| `/api/chatgpt/disconnect` | POST | Desconectar |

Cada cambio de receta, nombre o configuración borra la clave de KV del sitio (`r:<sitio>`); la siguiente petición a `/recipes` la vuelve a escribir.

**Pendiente** (lo promete esta especificación y aún no tiene ruta): editar una receta a mano, fusionar dos huellas y funnels propuestos por la IA.

---

## 12. Configuración en GTM

Como el trigger depende de la clave `event` y no del nombre del evento, **no hace falta crear un trigger por cada evento nuevo**. Cada evento llega con una de estas dos formas:

```js
{ event: 'atm_event', event_name: 'generate_lead', event_data: { … } }
{ event: 'atm_ecommerce', event_name: 'purchase', ecommerce: { … } }
```

**Ajustes → Exportar** en el dashboard descarga un contenedor con una etiqueta de GA4 por cada evento activo. En GTM: Administrar → Importar contenedor → Combinar. Si el sitio ya envía un evento igual (mismo nombre y parámetros), Argoz no lo duplica y lo marca en el dashboard (sección 10.5).

Para configurarlo a mano:

1. **Triggers:** dos eventos personalizados, uno para `atm_event` y otro para `atm_ecommerce`.
2. **Variables de capa de datos:**
   - `event_name` (nombre del evento) para usarlo en las tags.
   - `event_data.*` para cada parámetro que quieras enviar.
   - `ecommerce` para el bloque de ecommerce.
3. **Tags:**
   - Una tag GA4 Event con el nombre `{{event_name}}` y los parámetros de `event_data`, activada por `atm_event`.
   - Una tag GA4 Event con el nombre `{{event_name}}` y los datos de `ecommerce`, activada por `atm_ecommerce`.
   - Meta Pixel y TikTok si los usas, con la misma lógica.
4. **Verificación:** GTM Preview muestra cada push; filtra por `event_data.source = argoz`.
5. **GA4:** registra como dimensiones personalizadas los parámetros que quieras ver en informes.
6. **Consentimiento:** usa Consent Mode en GTM; el script espera la misma señal.

Renombrar un evento solo cambia el valor de `event_name`. Si cambias las claves de la plantilla (`event`, `event_data`, `ecommerce`), hay que actualizar triggers y variables en GTM; el dashboard avisa de cada cambio.

---

## 13. Seguridad, privacidad y aprobaciones

### 13.1 Privacidad

- Nunca se envían valores de campos; solo `nombre:tipo`.
- Anti-PII (correos, teléfonos, números largos que parezcan documentos) en el navegador, antes de enviar al backend y antes del push.
- Del inventario de datos expuestos, almacenes y `postMessage`, solo claves y formas; los valores solo se leen en el momento del evento.
- Para documentar los valores posibles de cada parámetro, el backend guarda como mucho 20 valores distintos por parámetro, ya limpios de datos personales (`elements.vals`). No se envían si el sitio informa de que el visitante rechazó la analítica ni, con consentimiento estricto, mientras no la acepte.
- A la IA solo llega contexto ya filtrado.
- **Retención:** el cron de las 03:00 borra los pasos de sesión de más de 30 días, las estadísticas de más de 14, los avisos de recetas de más de 30, el historial de más de un año y los elementos descartados que no se ven desde hace 90 días.
- El aviso de privacidad del sitio debe reflejar el uso de datos de interacción.

### 13.2 Seguridad

- `/api/*` exige una sesión, que se abre con una llave de acceso (huella, rostro o PIN) o con un código de recuperación. El propietario se da de alta con un enlace de un solo uso. Los detalles están en [security](../../guidelines/security.md#acceso). Mientras no hay propietario vale la cabecera `x-admin-token`, igual a `ADMIN_TOKEN`; sin ese secreto, la API solo responde en local. Se recomienda poner además Access delante del dashboard. La conexión con ChatGPT solo se inicia desde esa API.
- Clientes y personas: cada proyecto (sitio) pertenece a un cliente, y cada persona ve los clientes o proyectos asignados, como editor o lector. Los sitios nuevos quedan sin asignar, a la vista solo del propietario. Los ejemplos que recibe la IA son del mismo cliente ([0010](../../adr/0010-clientes-aislados-en-una-instalacion.md)).
- `/collect` abierto, con límite de tamaño, lista de orígenes permitidos por sitio y descarte silencioso.
- `/capture` solo acepta una imagen con un permiso firmado (HMAC) que caduca en una hora.
- Tokens cifrados en reposo; ninguna clave en el script.
- Los `postMessage` de orígenes no permitidos se ignoran.

### 13.3 Política de aprobaciones

| Situación | Aprobación |
|---|---|
| Receta normal, confianza alta, modo automático activo | Automática |
| Receta normal, modo automático apagado o confianza baja | Manual |
| Receta con fuente `storage`, `cookie` o `message` | **Siempre manual** |
| Huella reparada (`healed`) | Automática con similitud alta, si el original estaba activo: hereda la misma receta y no cambia lo que llega a GA4 |
| Receta que es una conversión, con duda entre dos pasadas o sin un dato obligatorio | Nunca automática |
| Receta nueva para un evento activo que ya no lee un dato (`/report`) | Siempre manual |
| Cambio de nombre de salida o de plantilla | Siempre manual, con aviso de impacto |
| Receta que lee claves de la lista de nombres sensibles | **Bloqueada** |

---

## 14. Rendimiento y límites del plan gratuito

Verificados en la documentación de Cloudflare; confirmar antes de desplegar.

| Recurso | Límite free | Implicación |
|---|---|---|
| Peticiones del Worker | 100.000 al día | Techo realista de decenas de miles de visitas diarias |
| CPU por ejecución (Worker y cron) | 10 ms | Esperar a la red, KV o D1 no cuenta; el cron hace trabajo ligero |
| Subrequests por invocación | 50 | Lotes de hasta 10 huellas |
| Cron Triggers | 5 por cuenta | Argoz usa 2 |
| KV | 1.000 escrituras y 100.000 lecturas al día | Se escribe la caché de recetas, como mucho una vez por hora y sitio, y las capturas |
| D1 | Tope diario de filas leídas y escritas (las consultas fallan al superarlo desde el 1 de septiembre de 2026) | *Upsert* con contadores y paquetes por sesión |

Medidas:
- Servir `argoz.js` como **archivo estático** (no consume peticiones del Worker).
- Cachear `/recipes` en el borde.
- Deduplicar y muestrear en el navegador, y aprovechar la saturación.
- Si se supera el plan gratuito, el plan de pago base sube los límites sin cambiar el diseño.

Para quien instala Argoz, el plan gratuito alcanza para sitios pequeños y medianos. Lo que más pesa:

| Recurso | Límite gratis | Uso de Argoz |
|---|---|---|
| Peticiones al Worker | 100.000 al día | Unas pocas por visita (script, recetas y envío de señales) |
| Escrituras en KV | 1.000 al día | Caché de recetas (una vez por hora por sitio) y capturas de elementos nuevos |
| Base D1 | 5 GB · 100.000 escrituras al día | Elementos, recetas y estadísticas |

Para sitios con mucho tráfico, el plan Workers Paid (5 USD al mes) quita estos límites. El análisis usa el plan de ChatGPT de quien instala: si llega al límite de uso, Argoz hace una pausa de una hora y sigue.

---

## 15. Estructura del repositorio

```
AGENTS.md  CLAUDE.md  README.md  CHANGELOG.md  LICENSE
package.json            # comandos; solo dependencias de desarrollo
wrangler.toml           # configuración del Worker
schema.sql              # esquema de la base
src/
  index.js              # reparte cada petición, sirve las recetas y ejecuta las tareas programadas
  api.js                # API del dashboard
  collect.js            # señales del script (/collect) y avisos de recetas (/report)
  capture.js            # capturas
  sites.js              # sitios: configuración por defecto y nombres de salida
  http.js               # respuestas, formatos y comparación de claves
  ai.js                 # clasificación por lotes con la IA
  prompt.js, llm.js     # prompt del sistema y proveedor de IA
  recipe.js             # normalización, validación y limpieza de recetas
  similarity.js, examples.js, templates.js   # similitud, ejemplos aprobados y plantillas de página
  repair.js             # reparación de recetas activas
  conversion.js         # confirmación de conversiones y duplicados
  store.js              # escrituras compartidas
  providers.js, aikey.js   # proveedores de IA con clave propia
  chatgpt.js            # Sign in with ChatGPT y cifrado de sus tokens
  catalog.js            # catálogo de eventos y parámetros
  schema.js             # crea y actualiza la base sola
  body.js               # lectura con tope del cuerpo de las rutas públicas
  pages.js              # reglas por página, lectura tolerante de JSON y registros
public/
  argoz.js              # script del sitio: generado y minificado con npm run build (fuente: src/site/argoz.js)
  argoz-debug.js        # panel de depuración
  dashboard.html        # dashboard: marcado
  dashboard.css         # dashboard: estilos, generados y minificados (fuente: src/site/dashboard.css)
  argoz.webmanifest     # nombre e iconos para instalar el dashboard como app
  dashboard.js          # dashboard: código, generado y minificado (fuente: src/site/dashboard.js)
  dashboard-demo.js     # datos de ejemplo del dashboard (?demo=1)
  demo-data.json
  index.html            # tienda de ejemplo; solo en local
scripts/
  doctor.mjs            # comprueba una instalación
  demo-snapshot.mjs     # genera los datos de ejemplo
tests/                  # pruebas (<tema>.test.js) y helpers/
docs/                   # documentación
.github/                # CI, plantilla de solicitudes y Dependabot
```

El mapa de módulos y sus dependencias está en [architecture](../../architecture.md).

---

## 16. Criterios de aceptación

**Aprendizaje y etiquetado**
- Con la demo, cada interacción produce una huella y, tras clasificar y aprobar, el push correcto en el `dataLayer`.
- Cambiar el texto de un botón conocido produce un alias reparado sin crear un evento nuevo.
- Con 10.000 clics en un botón aprobado, el backend recibe como máximo un paquete por sesión y, tras la saturación, solo un contador.
- Un sitio con shadow DOM abierto, rutas con hash o clases con hash se etiqueta igual que uno estático.

**Ecommerce y salida**
- Un `add_to_cart` sale con `currency`, `value` e `items[]` válidos dentro del envoltorio configurado.
- Un `purchase` sin `transaction_id` no se emite como `purchase` y aparece como no resuelto.
- Renombrar un evento en el dashboard cambia solo el nombre de salida; recetas, funnels y reparaciones siguen funcionando.
- Dos eventos con el mismo nombre de salida se rechazan al guardar.
- Con `clear_after = ["event_data", "ecommerce"]`, cada evento va seguido de un push que pone ambas claves en `null` y que no dispara ninguna tag.
- Dos eventos seguidos no arrastran parámetros del anterior.
- Con `duplicate_policy = skip`, un evento que el sitio ya emite no se duplica.

**Seguridad y robustez**
- Ningún payload contiene correos, teléfonos ni valores de formulario.
- Una receta con fuente `storage`, `cookie` o `message` no se activa sin aprobación manual.
- Un `postMessage` de un origen no permitido se ignora.
- El script no emite pushes antes del consentimiento cuando `data-consent="wait"`.
- Un token revocado o un 429 no detienen el sitio ni pierden huellas; los pendientes se procesan al volver el servicio.
- Apagar un elemento aprobado dispara una alerta en menos de 24 horas.
- El número de nombres de evento distintos no supera `max_event_names`.
- El sitio sigue funcionando igual con el backend caído.

**Flujos**
- Un flujo `añadir → iframe de pago → /gracias` aparece como funnel con la vuelta a `/gracias` como conversión.
- Un iframe de subdominio propio con el script comparte la sesión del padre y sus eventos llegan al `dataLayer` del padre.

---

## 17. Límites residuales

- **Datos de compra** (`value`, `items`, `transaction_id`): solo se leen si la página los expone (JSON-LD, meta, DOM, variables JS, almacenes o `postMessage`). La IA ayuda a encontrar la fuente, pero no puede inventar datos que no existen en el navegador.
- **Meta CAPI y TikTok Events API** son server-side: el `dataLayer` alimenta los píxeles del navegador. Para server-side hace falta GTM server o un endpoint propio, fuera del alcance de este sistema.
- **Iframes de terceros:** no se ve su interior (campos de tarjeta, clics internos). Solo su aparición, foco, `postMessage` y el retorno a una ruta propia.
- **Cookies `HttpOnly`** y **shadow DOM cerrado:** invisibles para el script.
- **`localStorage` entre subdominios:** no se comparte; hace falta el script en cada subdominio.
- **Confirmaciones solo de servidor:** sin ninguna señal en la página, no hay forma de verlas.
- **Instalación:** algunas plataformas cerradas restringen el `<head>` en ciertas zonas (por ejemplo, el checkout de Shopify). Verificar cada plataforma.
- **CSP estricta:** puede bloquear el script o las peticiones al backend; hay que autorizar el dominio.
- **Entre dominios:** unir sesiones requiere configurar cross-domain en GTM y GA4.
- **Nombres de evento en GA4:** limitados por propiedad. Se controla con reutilización de nombres, `ignore` y `max_event_names`.
- **Arranque en frío:** sin tráfico no hay aprendizaje; los elementos poco usados tardan en aparecer.
- **Preview de OpenAI:** el flujo puede cambiar; por eso existe el respaldo con API key.
- **Errores de clasificación:** se mitigan con la confianza, la revisión y el monitor, pero no desaparecen.

---

## 18. Pendientes por confirmar

1. ~~Plantilla de la sección 10.3~~ **Confirmada:** `name` es un parámetro más de `event_data`, el sitio limpia `event_data` y `ecommerce` después de cada push, y `items[]` usa los campos estándar de GA4. Falta solo comprobarla contra un push real en GTM Preview.
2. **Cifras vigentes de GA4:** máximo de nombres de evento distintos por propiedad, límites de parámetros y de `items[]`, y campos obligatorios de cada evento de ecommerce.
3. **Límites diarios exactos de D1** en el plan gratuito.
4. **Límites actuales de Access** en el plan gratuito.
5. **Contrato y limitaciones del flujo "Sign in with ChatGPT"** (preview) y si admite imágenes.
6. **Estado del código:** lo que aún no existe está marcado como "Pendiente" en esta especificación. Los cambios ya hechos están en el [CHANGELOG](../../../CHANGELOG.md) y en el [roadmap](../../roadmap.md).
