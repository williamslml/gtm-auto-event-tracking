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
| **Worker** | Script, ingesta, recetas, API, dashboard y OAuth |
| **D1** | Sitios, huellas, recetas, nombres de salida, estadísticas, alias, estado de la IA |
| **KV** | Recetas activas y plantilla de salida por sitio |
| **Cron Triggers** | Clasificación, auto-reparación, refresco del token, monitor y purga |
| **Access** | Login del dashboard y de `/api/*` |
| **Secrets** | Clave de cifrado de tokens, API key de respaldo, webhook de alertas |

D1 actúa como cola de trabajo (estado `pending`), así que no se necesita Queues.

### wrangler.toml (esqueleto)

```toml
name = "argoz"
main = "src/index.js"
compatibility_date = "2026-12-01"

[[d1_databases]]
binding = "DB"
database_name = "argoz"
database_id = "<id>"

[[kv_namespaces]]
binding = "RECIPES"
id = "<id>"

[triggers]
crons = ["*/10 * * * *", "0 * * * *", "0 3 * * *"]
# cada 10 min: clasificar y reparar · cada hora: monitor y refresco de token · 03:00: purga
```

---

## 5. Script del cliente

Es genérico y asíncrono. No usa `eval`, no tiene dependencias y todo va envuelto en `try/catch`.

Se instala con la etiqueta que da **Ajustes → Instalación**: `<script src="https://argoz.TU-SUBDOMINIO.workers.dev/argoz.js" data-site="mi-sitio" async></script>`.

| Atributo o parámetro | Efecto |
|---|---|
| `data-site` | Identificador del sitio; se crea solo la primera vez |
| `data-consent="wait"` | Espera el consentimiento antes de enviar nada (sección 5.7) |
| `?argoz_debug=1` | En el sitio, abre el panel de depuración con lo que detecta y lo que envía |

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
- **Captura de pantalla:** opcional y apagada por defecto, solo para baja confianza y con textos sensibles enmascarados. Requiere comprobar que el proveedor de IA admite imágenes.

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
- El backend arma el **grafo de transiciones** y la IA detecta los caminos que terminan en conversión, nombra las etapas y propone el funnel.
- El dashboard muestra la tasa de paso y de abandono por etapa. Los eventos con nombres correctos también permiten armar embudos en GA4.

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
- Valida tamaño máximo, `site` conocido y origen permitido (CORS por sitio).
- Acepta **paquetes por sesión** y los aplica en pocas escrituras (*upsert* con contador).
- Actualiza las estadísticas diarias con los contadores del paquete.
- Respeta la saturación: no persiste muestras de huellas ya aprendidas.

### 6.2 Clasificador (IA)

- **Entrada:** contexto del elemento, resultado observado, páginas donde aparece, nombres de evento ya existentes, las 5 huellas aprobadas más parecidas y el inventario de datos expuestos.
- **Salida (JSON estricto):** `{ event, kind, params, confidence, reason }`, donde `kind` es `standard`, `ecommerce` o `custom`.
- **Reglas del prompt:**
  - Usar nombres estándar de GA4 como vocabulario sugerido cuando el comportamiento coincida.
  - Reutilizar un nombre existente si el comportamiento se parece.
  - Si nada encaja, crear un nombre nuevo en `snake_case` (40 caracteres o menos).
  - Devolver `ignore` para elementos sin valor analítico.
  - Respetar `max_event_names`: al acercarse al tope, solo reutilizar nombres o devolver `ignore`. No crear variantes numeradas.
  - Nunca escribir valores: solo recetas con las fuentes permitidas.
- **Validación del servidor:** formato de nombre, fuentes permitidas, esquema del evento si es de ecommerce, máximo de parámetros. Si falla, un reintento con el error y luego revisión manual.
- **Lotes:** 10-20 huellas por pasada; el resto espera a la siguiente. Una sola pasada a la vez por sitio, aunque coincidan el cron y el botón Clasificar. Una respuesta inservible deja solo esa huella pendiente; un fallo del proveedor (o más de 90 segundos sin respuesta) detiene la pasada.

### 6.3 Auto-reparación

1. El script envía una huella nueva (cambió texto, clase o estructura).
2. El cron calcula su **similitud** con las huellas aprobadas del sitio: tokens del texto, etiqueta y rol, destino, campos, encabezado, rutas compartidas y resultado observado. No hereda si cada lado tiene palabras o destinos que el otro no (Activar y Desactivar), ni entre formularios con campos distintos.
3. **Similitud alta:** se crea un alias, hereda la receta y queda `healed`. Se activa de inmediato solo si el modo automático lo permite; si no, aparece como "reparado, confirmar".
4. **Similitud media o baja:** va al clasificador con los candidatos más parecidos para decidir si es el mismo evento.
5. **Receta que ya no resuelve datos:** el script avisa en `/report`, una vez por sesión. Con tres sesiones, y si falla la mayoría de los intentos de sus dos últimos días con uso, se pide una receta nueva con el contexto actual, como mucho una vez por semana y elemento. La activa no cambia: la nueva queda "Por decidir" en el dashboard.
6. Cada reparación queda en `heal_log`.

Todo opera sobre el **nombre interno**, así que renombrar la salida no afecta la reparación.

### 6.4 Monitor y alertas

- **Estadísticas:** disparos por receta y por día, alimentadas por los contadores del paquete de fin de sesión.
- **Alerta si** una receta cae por debajo del 20 % de su línea base de 7 días con tráfico normal, o si los parámetros sin resolver superan un umbral.
- **Otras alertas:** token de IA por caducar, límite del plan alcanzado, cola de pendientes que no baja, cercanía al tope de nombres, colisión de nombres de salida.
- **Canales:** webhook genérico (Slack, Discord, Teams) y avisos en el dashboard.

### 6.5 Dashboard

- Elementos por sitio y ruta, con evento, tipo, receta, confianza, estado y disparos.
- Acciones: aprobar, rechazar, **editar receta**, **renombrar salida**, fusionar huellas, desactivar y reactivar.
- Editor de la **plantilla de salida** y de las reglas globales de nombres, con vista previa del `push` resultante.
- Funnels, reparaciones recientes y alertas.
- Interruptores por sitio: aprobación automática (con umbral), muestreo, consentimiento, política de duplicados.
- Conexión con ChatGPT: estado del token, expiración, límite del plan y reautorización.

### 6.6 Proveedor de IA

Interfaz `AIProvider` con dos implementaciones; el cron elige la activa.

**A. Sign in with ChatGPT (principal)**
- Autorización desde el dashboard. Scopes: identidad, `offline_access` y `resource.invoke` con `chatgpt.tokens.use.direct`.
- Conexión: **Ajustes → ChatGPT → Conectar** abre el inicio de sesión. La pestaña termina en `http://127.0.0.1:1455/auth/callback?...` y no carga, es lo esperado: esa dirección se copia en el dashboard y se pulsa **Completar**.
- Llamadas a la Responses API con el token como bearer, `store: false` y `stream: true`.
- Tokens **cifrados** en D1 con una clave guardada como secreto.
- El refresh token se renueva con cada uso (dura unos 30 días según la documentación actual), así que el cron horario lo refresca antes de que caduque.
- Manejo de errores: **429** por límite del plan (reintento posterior y aviso); **401/invalid_grant** (marca desconectado, alerta y cambia al respaldo).
- Al implementar: confirmar el contrato exacto y las limitaciones del preview en developers.openai.com. El flujo está pensado para apps de código abierto.

**B. API key (respaldo)**
- Cualquier proveedor compatible con chat completions, con la clave en secretos. Se activa si A falla o manualmente.

---

## 7. Modelo de datos

```sql
CREATE TABLE sites (
  id TEXT PRIMARY KEY, name TEXT,
  origins TEXT,                    -- JSON: orígenes permitidos para /collect
  allowed_frame_origins TEXT,      -- JSON: orígenes permitidos para iframes y postMessage
  consent_mode TEXT DEFAULT 'wait',
  continuation_minutes INTEGER DEFAULT 30,
  auto_approve INTEGER DEFAULT 0, auto_threshold REAL DEFAULT 0.9,
  sample_rate REAL DEFAULT 1.0,
  saturation_samples INTEGER DEFAULT 30,
  max_event_names INTEGER DEFAULT 150,   -- GA4 limita los nombres distintos por propiedad (verificar cifra)
  duplicate_policy TEXT DEFAULT 'skip',  -- skip | adopt | replace (sección 10.5)
  webhook_url TEXT
);

CREATE TABLE elements (
  site TEXT, fp TEXT, kind TEXT,         -- click | submit | route | scroll | media | frame
  ctx TEXT NOT NULL,                     -- JSON de contexto
  outcome TEXT, count INTEGER DEFAULT 1, paths TEXT,
  recipe_id INTEGER, alias_of TEXT, saturated INTEGER DEFAULT 0,
  status TEXT DEFAULT 'pending',         -- pending | proposed | approved | rejected | ignored | healed
  first_seen INTEGER, last_seen INTEGER,
  PRIMARY KEY (site, fp)
);
CREATE INDEX idx_el_status ON elements(site, status);

CREATE TABLE recipes (
  id INTEGER PRIMARY KEY, site TEXT,
  event TEXT,                            -- nombre interno (canónico)
  kind TEXT DEFAULT 'custom',            -- standard | ecommerce | custom
  params TEXT,                           -- JSON receta
  confidence REAL, reason TEXT, version INTEGER DEFAULT 1,
  sensitive INTEGER DEFAULT 0,           -- usa storage/cookie/message: aprobación manual obligatoria
  created_by TEXT,                       -- ai | user | healed
  updated_at INTEGER
);

CREATE TABLE output_names (              -- nombres de salida (sección 10.1)
  site TEXT, scope TEXT,                 -- event | param | key
  canonical TEXT, output TEXT, changed_at INTEGER,
  PRIMARY KEY (site, scope, canonical)
);

CREATE TABLE output_templates (          -- plantilla de salida por sitio (sección 10.3)
  site TEXT PRIMARY KEY, template TEXT, clear_keys TEXT, clear_when TEXT DEFAULT 'after',  -- clear_keys: JSON, p. ej. ["event_data","ecommerce"]
 
  case_rule TEXT, prefix TEXT, suffix TEXT, updated_at INTEGER
);

CREATE TABLE event_names (site TEXT, name TEXT, uses INTEGER DEFAULT 0, PRIMARY KEY (site, name));
CREATE TABLE stats (site TEXT, recipe_id INTEGER, day TEXT, fires INTEGER, unresolved INTEGER, covered INTEGER,
  PRIMARY KEY (site, recipe_id, day));
CREATE TABLE site_stats (site TEXT, day TEXT, pageviews INTEGER, PRIMARY KEY (site, day));
CREATE TABLE steps (site TEXT, sid TEXT, fp TEXT, t INTEGER);      -- secuencia anónima (funnels)
CREATE TABLE funnels (id INTEGER PRIMARY KEY, site TEXT, name TEXT, stages TEXT, updated_at INTEGER);
CREATE TABLE heal_log (id INTEGER PRIMARY KEY, site TEXT, old_fp TEXT, new_fp TEXT, score REAL, at INTEGER);
CREATE TABLE ai_state (k TEXT PRIMARY KEY, v TEXT);                -- tokens cifrados, proveedor activo, último error
CREATE TABLE alerts (id INTEGER PRIMARY KEY, site TEXT, kind TEXT, msg TEXT, at INTEGER, seen INTEGER DEFAULT 0);
```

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
  "ecommerce": { "event": "atm_ecommerce", "event_name": "{{event}}", "ecommerce":  "{{ecommerce}}" },
  "clear_after_push": ["event_data", "ecommerce"]
}
```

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
- **`clear_after_push`:** lista de claves que se ponen en `null` con un push extra **inmediatamente después** de cada evento (en este sitio, `event_data` y `ecommerce`). Como ese push no lleva la clave `event`, no dispara tags. Se puede configurar también en modo `before` si otro estándar lo exige, o dejarlo vacío para desactivarlo.
- Los parámetros de los items siguen los campos estándar de GA4 (`item_id`, `item_name`, `price`, `quantity`, etc.).
- Los marcadores aceptan los nombres de salida de 10.1 para claves y parámetros.
- Parámetros opcionales dentro de `event_data`: `source: "argoz"` (para distinguir lo automático en GTM) y `event_id` estable por acción (para deduplicar con integraciones server-side).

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

| Ruta | Método | Función |
|---|---|---|
| `/argoz.js` | GET | Script (archivo estático con caché en el borde) |
| `/collect` | POST | Ingesta de paquetes por sesión; responde 204 |
| `/recipes?site=` | GET | Recetas activas, plantilla de salida y huellas saturadas (desde KV) |
| `/report` | POST | Fallos de resolución de recetas |
| `/oauth/start`, `/oauth/callback` | GET | Autorización con ChatGPT (protegidas) |
| `/api/elements`, `/api/recipes` | GET | Datos del dashboard (protegidas) |
| `/api/elements/:fp/status` | POST | Aprobar, rechazar o ignorar |
| `/api/recipes/:id` | PUT | Editar receta |
| `/api/output-names` | GET, PUT | Nombres de salida y reglas globales |
| `/api/template` | GET, PUT | Plantilla de salida del sitio |
| `/api/merge` | POST | Fusionar dos huellas |
| `/api/classify` | POST | Forzar una pasada |
| `/api/flows`, `/api/funnels` | GET | Transiciones observadas y funnels |
| `/api/alerts`, `/api/health` | GET | Alertas y estado del sistema |
| `/dashboard` | GET | Interfaz |

Cada cambio de receta, nombre o plantilla reescribe una sola clave de KV por sitio.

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
- Del inventario de datos expuestos, almacenes y `postMessage`, solo claves y formas; los valores solo se leen en el momento del evento y nunca se guardan en el backend.
- A la IA solo llega contexto ya filtrado.
- **Retención:** el cron de las 03:00 purga huellas rechazadas o no vistas en 90 días, sesiones crudas según la política del sitio y estadísticas de más de un año.
- El aviso de privacidad del sitio debe reflejar el uso de datos de interacción.

### 13.2 Seguridad

- Dashboard y `/api/*` detrás de Access; OAuth solo desde sesión autenticada.
- `/collect` abierto, con límite de tamaño, CORS por sitio y descarte silencioso.
- Tokens cifrados en reposo; ninguna clave en el script.
- Los `postMessage` de orígenes no permitidos se ignoran.

### 13.3 Política de aprobaciones

| Situación | Aprobación |
|---|---|
| Receta normal, confianza alta, modo automático activo | Automática |
| Receta normal, modo automático apagado o confianza baja | Manual |
| Receta con fuente `storage`, `cookie` o `message` | **Siempre manual** |
| Huella reparada (`healed`) | Automática solo con modo automático y similitud alta; si no, "confirmar" |
| Cambio de nombre de salida o de plantilla | Siempre manual, con aviso de impacto |
| Receta que lee claves de la lista de nombres sensibles | **Bloqueada** |

---

## 14. Rendimiento y límites del plan gratuito

Verificados en la documentación de Cloudflare; confirmar antes de desplegar.

| Recurso | Límite free | Implicación |
|---|---|---|
| Peticiones del Worker | 100.000 al día | Techo realista de decenas de miles de visitas diarias |
| CPU por ejecución (Worker y cron) | 10 ms | Esperar a la red, KV o D1 no cuenta; el cron hace trabajo ligero |
| Subrequests por invocación | 50 | Lotes de 10-20 huellas |
| Cron Triggers | 5 por cuenta | El blueprint usa 3 |
| KV | 1.000 escrituras y 100.000 lecturas al día | Solo se escribe al aprobar o cambiar configuración |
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
argoz/
  wrangler.toml
  schema.sql
  src/
    index.js            # router
    collect.js          # ingesta por paquetes
    recipes.js          # KV y validación
    output.js           # nombres, plantillas y esquema ecommerce
    classify.js         # cron de clasificación
    heal.js             # similitud y alias
    monitor.js          # estadísticas y alertas
    ai/provider.js      # interfaz AIProvider
    ai/chatgpt.js       # OAuth, refresco y llamadas
    ai/apikey.js        # respaldo
    privacy.js          # anti-PII y cifrado
  public/
    argoz.js
    dashboard.html
    demo.html
```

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
- Con `clear_after_push = ["event_data", "ecommerce"]`, cada evento va seguido de un push que pone ambas claves en `null` y que no dispara ninguna tag.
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
6. **Estado del código:** ver README (sección "Qué incluye y qué no") para lo implementado.
