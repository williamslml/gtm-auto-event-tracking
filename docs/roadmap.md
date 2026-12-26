# Roadmap de Argoz

Lista de mejoras por implementar. Cada punto nace de una pregunta o de algo detectado en pruebas.
Estados: **Pendiente** · **En curso** · **Hecho** · **Descartado**.

Cómo se añade un punto: problema (qué pasa hoy y con qué ejemplo), propuesta, impacto/riesgo y estado.

---

## 1. Componentes repetidos: una huella por componente, no por producto
**Estado:** Hecho · **Origen:** pregunta "¿cómo actuará ante componentes parecidos, como un listado de productos?"

**Problema.** La huella de un clic usa el texto y el `href` del elemento. En un listado, el clic en la tarjeta o en el nombre
(enlaces) genera una huella distinta por producto: 300 productos = 300 eventos que revisar, y cada producto nuevo crea otro pendiente.
Ya ocurre en el sitio de prueba Woo: dos `select_item` separados ("Mat Pro 6 mm" y "Banda elástica…").
Lo que sí funciona: botones iguales sin enlace ("Agregar al carrito") ya comparten huella, y botones gemelos en el mismo contenedor se agrupan.

**Propuesta.** Si el elemento está dentro de un bloque que se repite (tarjetas gemelas, ya detectadas por `itemOf`), la huella
se calcula por estructura: posición del elemento dentro de la tarjeta + identidad de la lista. Sin texto ni `href`.
Resultado: un evento para todo el listado, que lee los datos de la tarjeta clicada. Agnóstico al stack (no usa clases ni atributos).

**Riesgo.** Cambian las huellas de esos elementos: las recetas actuales para productos sueltos quedan sin uso → reclasificar sitios de prueba.
Los botones que ya funcionan no cambian.

## 2. Plantillas de URL para páginas con nombre en la ruta
**Estado:** Hecho · **Origen:** misma pregunta.

**Problema.** Las rutas solo se agrupan si llevan números o ids (`/p/4821` → `/p/:id`). Con nombres (`/products/mat-pro`,
`/products/banda-elastica`) cada ficha es una página distinta → un `view_item` por producto.

**Propuesta.** Agrupar como `/products/:producto` cuando varias rutas comparten prefijo y tienen la misma estructura de página
(mismos tipos de bloque, misma forma de los textos). La agrupación se aprende en el servidor y se envía al script con las recetas.

**Riesgo.** Agrupar de más (dos tipos de página distintos bajo el mismo prefijo): exigir estructura parecida, no solo prefijo.

## 3. Eventos caídos: detectar por salud y recuperar solos
**Estado:** Hecho · **Origen:** preguntas "si un evento se cae, ¿cómo lo detectas? (no es para reemplazar a GA4)" y "si baja, se evalúa de nuevo para ponerlo activo otra vez".

**Problema.** Hoy la alerta de "caída" compara los envíos de ayer con la media de 7 días (< 20 %): depende del tráfico
(un domingo flojo da falsa alarma) y se parece a analítica. Además solo vigila páginas marcadas "Avisarme si baja", y ese
interruptor ya no está en el dashboard, así que en la práctica no salta. Lo que sí sirve hoy: aviso si > 50 % de los intentos no
se pudieron enviar por falta de datos, y la reparación automática cuando cambia la huella de un elemento.

**Propuesta.** Medir salud con proporciones, no con conteos diarios. Cada señal compara lo que hizo el usuario con lo que se envió,
así que no depende de cuánta gente entra. No se guarda analítica: solo contadores de los últimos intentos por evento.

| Señal | Qué detecta | Cómo |
|---|---|---|
| **Se intenta pero no se envía** | Falta un dato obligatorio, el valor no se puede leer | De los últimos N intentos, cuántos quedaron sin enviar (ya se cuenta como `unresolved`) |
| **El elemento desapareció** | Rediseño, botón renombrado, formulario cambiado | La página se sigue visitando pero el elemento ya no aparece en el inventario de esa página (el script ya envía `inv`) → intentar reparar; si no, avisar |
| **La conversión ya no se confirma** | El envío falla, cambió el texto de éxito, cambió la petición | Se hace la acción (clic/submit) pero ya no llega el 2xx o el texto de éxito que se esperaba |
| **Datos inválidos** | Precio vacío, nombre sin letras, moneda distinta | Validación en el navegador antes del push; se cuenta como fallo de calidad |
| **El script dejó de cargar** | Alguien quitó la etiqueta de GTM o el código | Sin señal del sitio en 24 h (ya existe "Última señal" en Ajustes) |

**Recuperación automática (lo principal).** Detectar no basta: cuando una señal salta, Argoz vuelve a evaluar el evento y,
si sigue siendo válido, lo deja **Activo** otra vez sin intervención. Ciclo:

```
Activo ──señal de caída──▶ Verificando ──funciona──▶ Activo (reparado)
                               │
                               ├─cambió lo que mide──▶ Pendiente (revisar: evento o parámetros distintos)
                               └─no se puede recuperar──▶ Caído (con motivo)
```

1. **Volver a encontrar el elemento:** si cambió la huella (rediseño, texto nuevo), buscar en el inventario de la página el
   elemento más parecido (misma función, mismo bloque, mismo resultado al usarlo). Ya existe una base: la reparación por similitud (`heal`).
2. **Volver a probar la receta** con datos frescos de la página: ¿se leen todos los obligatorios? ¿se confirma la conversión?
3. **Si falla, reclasificar con la IA** con el contexto nuevo.
4. **Decidir:**
   - Mismo evento y mismos parámetros (aunque se lean de otro lugar) → **Activo** automáticamente, con nota "Reparado".
   - Evento o parámetros distintos → **Pendiente**, porque cambia lo que llega a GA4 y lo debe aprobar una persona.
   - No se encuentra o no se puede leer → **Caído**, con el motivo.
5. **Reintentos:** si queda Caído, se vuelve a verificar con las próximas visitas (p. ej. la página estaba en mantenimiento).

**Cómo se muestra.** Un estado de salud por evento activo (OK / Con problemas / Caído), con el motivo en lenguaje simple
("El botón ya no aparece en /checkout desde hace 2 días"), un aviso en la lista de Activos y en la barra lateral.
Sin gráficas de volumen: la mini gráfica de 7 días actual se puede reemplazar por la salud.

**Datos mínimos (no duplicar GA4).** Ajustes en lo que se guarda hoy:
- **Quitar "Visto N veces" del dashboard** (o llamarlo "Muestras"): sale de `elements.count`, que son muestras de contexto
  para la IA (máximo una por sesión y se detiene en 30 cuando el evento ya está clasificado). Parece un total real y no lo es.
- **Limitar `stats`** (envíos y fallos por día y evento): hoy se guarda para siempre, y eso ya es analítica de volumen.
  Para la salud basta con los últimos intentos por evento (p. ej. últimos 50 o últimos 14 días); el resto se purga en el cron diario.

**Riesgo.** Elementos que solo aparecen tras una acción (menús, modales): no contarlos como "desaparecidos" si nunca estuvieron
en el inventario inicial de la página. Umbral mínimo de intentos antes de avisar para no alarmar con 1–2 casos.

## 4. Un evento, varias variantes: el mismo evento en distintas rutas alimenta al principal
**Estado:** Hecho · **Origen:** pregunta "si en la ruta X clasificas un select_content y aparece otro select_content en otra ruta,
no lo descartes: puede tener selectores que no cubrimos; que alimente al evento principal y haya un solo select_content".

**Problema.** Hoy cada elemento (huella) tiene su propia receta. El mismo `select_content` en /servicios y en /reservas son dos
eventos separados: se revisan y aprueban por separado, y el dashboard los muestra como filas distintas.

**Clave: los eventos se diferencian por el valor de sus parámetros, no por crear eventos distintos.** Igual que en GA4:
un solo `select_content` en todo el sitio; en una ruta llega con `section: rutas` y en otra con `section: registro`,
y ahí se distinguen.

**Identidad del evento** = nombre + conjunto de parámetros (las claves). Los **valores** (`section`, `content_type`, el texto
clicado, el producto) varían en cada variante y son los que diferencian cada caso en el análisis.

**Propuesta.** Separar el **evento** (nombre + parámetros) de sus **variantes** (dónde ocurre y cómo se lee cada dato en ese lugar).

```
select_content  (content_type, content_id, section, sub_section, option)
 ├─ /rutas      · Tarjeta "Ruta costera"   → section: "rutas",    content_id del título de la tarjeta
 ├─ /registro   · Botón "Elegir plan"      → section: "registro", content_id del texto del botón
 └─ /reservas   · Botón "Lun 14" (grupo)   → section: "reservas", content_id del texto del botón   ← variante nueva, se suma
```

**Flujo cuando se detecta un evento que ya existe** (p. ej. otro `select_content`):

1. **Comparar con el que ya tenemos.** Se prueba la receta del evento existente sobre el elemento nuevo (con los textos y datos
   capturados de esa página) y se compara con lo que propone la IA para él.
2. **¿Es igual?** La receta existente ya lee aquí todos sus parámetros y la IA no aporta nada más → **no se hace nada**:
   el elemento queda cubierto por el evento existente (se anota como una ubicación más, sin revisión ni receta nueva).
3. **¿Tiene algo nuevo?** → **alimenta al que ya tenemos.** Lo nuevo puede ser cualquier aspecto del evento:

   | Qué aporta | Ejemplo |
   |---|---|
   | **Parámetros** | `option`, que el evento no tenía |
   | **Formas de leer un dato** (selectores, fuentes) | `content_id` desde el título de la tarjeta cuando en otras páginas venía del botón; o desde la URL, la memoria, las filas |
   | **Disparadores** | El mismo evento ocurre con un clic en una página y con un envío de formulario o una vista en otra |
   | **Confirmación** | Otra petición o texto de éxito que confirma la misma conversión |
   | **Valores** | Un `content_type` o `section` nuevo que aún no se había visto |
   | **Ubicaciones** | Nuevas rutas o zonas donde ocurre el evento |
   | **Memoria del embudo** | Un paso anterior nuevo que deja datos para este evento |

   **Regla para aplicarlo:**
   - **No cambia lo que llega a GA4** (otra forma de leer, otro disparador, otra confirmación, otra ubicación, un valor nuevo
     dentro de lo permitido) → se suma a la receta principal **sola**, como alternativa.
   - **Cambia lo que llega a GA4** (un parámetro nuevo, un parámetro que deja de enviarse) → queda **Pendiente** de aprobación.
   - **Le falta un parámetro** que el evento sí tiene → se intenta leerlo con las fuentes generales (sección, zona, memoria);
     si no se puede, la ubicación queda **Pendiente** indicando qué falta.
4. **Si la IA cree que es otro evento** (otra acción, otro significado) → se trata como evento nuevo, como hoy.

**Cómo se muestra.** Una sola fila `select_content · 3 ubicaciones`. En el detalle, la lista de variantes con su página, su
elemento, los valores con los que llega (`section: rutas`…) y de dónde lee cada dato. Aprobar el evento aprueba las variantes
compatibles.

**Relación con otros puntos.** Complementa el punto 1 (un listado = una huella) y el 3 (si una variante cae, se recupera sola sin
afectar al resto).

**Riesgo.** Juntar acciones con significado distinto bajo el mismo evento: lo evita el Knowledge (cada evento tiene su descripción)
y la IA puede proponer otro evento si la acción no encaja. Valores escritos de forma inconsistente (`registro` vs `Registro`):
normalizar contra los valores permitidos del Knowledge.

## 5. Catálogo (antes "Documentación"): el plan de medición del sitio, siempre al día
**Estado:** Hecho · **Origen:** pregunta "tener un menú de documentación de cómo está cada evento, sus parámetros y sus
posibles valores, sean fijos o no".

**Problema.** Para saber qué mide un sitio hay que abrir evento por evento. No existe un documento que se pueda compartir con
analistas, desarrolladores o el cliente.

**Nombres en el menú.**
- **Knowledge** (lo que hoy se llama "Catálogo"): lo que **se puede** medir, eventos y parámetros permitidos, igual para todos los sitios.
- **Catálogo** (nuevo): lo que **está implementado** en este sitio y cómo.

Hay que renombrar la sección actual "Catálogo" a "Knowledge" en el dashboard y crear la nueva "Catálogo".

**Propuesta.** Nueva sección **Catálogo** en el menú, generada sola a partir de los eventos activos (con sus variantes del
punto 4). Por cada evento:

| Campo | Ejemplo |
|---|---|
| Evento y descripción | `select_content` · El usuario selecciona contenido o un elemento |
| Tipo | Conversión / Ecommerce GA4 / Interacción |
| Dónde se dispara | /rutas (tarjeta), /registro (botón "Elegir plan"), /reservas (botones de día) |
| Disparador | Clic · Envío de formulario · Vista de página · Scroll · Confirmación (2xx o texto de éxito) |
| Cómo llega al dataLayer | Nombre de salida y estructura (`atm_event` + `event_name` + `event_data`) |
| Parámetros | Por cada uno: nombre, descripción, tipo (texto / número / lista), obligatorio sí/no |
| Valores posibles | **Fijo**: el valor exacto (`content_type: "servicio"`) · **Lista cerrada**: los permitidos (`section`: home, listado, producto…) · **Dinámico**: de dónde sale y ejemplos vistos (`content_id`: título de la tarjeta → "Ruta costera", "Plan anual") |
| Estado y salud | Activo desde…, último envío, estado de salud (punto 3) |

**Formato.** Un bloque por evento, cada parámetro con sus valores separados por `|` y marcado como fijo o dinámico:

```
select_content                                   Interacción · 3 ubicaciones
  content_type   servicio | categoria            fijo
  section        maquillaje | piedras | home     dinámico · tipo de página
  sub_section    menu | contenido | pie          dinámico · zona del clic
  content_id     Labial mate | Cuarzo rosa | …   dinámico · título de la tarjeta (ejemplos vistos)
  option         Ver más | Comprar               dinámico · texto del botón
```

- **Fijo:** se listan todos sus valores (son pocos y conocidos).
- **Lista cerrada** (`section`, `sub_section`): se listan los valores vistos y, a un clic, todos los permitidos.
- **Dinámico** (nombres, productos, textos): se listan los últimos valores distintos vistos (p. ej. 10) y "…" si hay más,
  con de dónde sale el dato.

**Requisito: guardar valores vistos.** Hoy los valores que se envían al dataLayer no llegan al servidor (solo los conteos).
Para documentar los dinámicos, el script enviará una muestra de **valores distintos** por parámetro: máximo ~20 por parámetro,
ya limpiados (sin correos ni teléfonos), nunca lo escrito en formularios ni ids de pedido/transacción, y se renuevan solos
(no es analítica: no se cuenta cuántas veces sale cada uno).

**Extras.**
- **Exportar** el plan: PDF / Markdown / hoja de cálculo, para compartirlo.
- **Historial de cambios del plan**: qué evento o parámetro se añadió o cambió y cuándo (lo que aporta el punto 4 queda registrado).
- **Ver en el sitio** desde cada ubicación (ya existe).

**Riesgo.** Ejemplos de valores dinámicos que incluyan datos personales: mostrar solo valores ya limpiados (el script ya oculta
correos y teléfonos) y nunca lo escrito en formularios.

## 6. "Ver en el sitio" en páginas protegidas o con estado
**Estado:** Hecho · **Origen:** pregunta "¿Ver en el sitio funcionará en rutas protegidas o que necesiten validación?"

**Problema.** "Ver en el sitio" abre la página en el navegador de quien revisa. Funciona en páginas públicas y en protegidas si
ya hay sesión iniciada en ese sitio. Falla sin sesión (redirige al login), en páginas que necesitan un estado previo (carrito con
productos, pasos del checkout) y en las que solo existen tras una acción (gracias tras pagar, tokens de un solo uso). Además hoy se
guarda solo la ruta, sin los parámetros de la URL.

**Propuesta.**
1. **Avisos claros cuando no encuentra el elemento**, en vez de fallar sin más. Se decide con el tipo de página que Argoz ya
   conoce y con lo que pasa al abrirla:
   - Redirige a un login → "Esta página necesita iniciar sesión en el sitio."
   - Es confirmación / gracias → "Esta página solo existe tras completar la acción (p. ej. un pago)."
   - Carrito o checkout vacío → "Esta página necesita productos en el carrito."
   - El elemento está dentro de un menú o modal → "Aparece tras una acción" (ya existe).
   El aviso se muestra en la propia página y, antes de abrirla, como nota en el botón del dashboard.
2. **Captura manual desde el navegador de quien revisa.** Botón **"Capturar esta ubicación"** en el panel de depuración
   (`?argoz_debug=1`): cuando estás en una página protegida o con estado (con tu sesión y tu carrito), guarda una imagen del
   elemento marcado para esa ubicación. Solo se toma cuando tú lo pides; nunca en el navegador de los visitantes.
   La imagen se muestra en el detalle del evento y en el Catálogo para las ubicaciones donde "Ver en el sitio" no llega.

**Descartado dentro de este punto:** captura automática desde el servidor. Entra como visitante anónimo, así que llega a menos
páginas que "Ver en el sitio", envejece con cada cambio de diseño y tiene costo.

**Riesgo.** La captura manual puede incluir datos personales de quien revisa (su nombre en la cabecera, su dirección en el checkout):
recortar alrededor del elemento y avisar antes de guardar.

## 7. Eventos que el sitio ya envía: avisar para no duplicar
> Después se añadió en Ajustes una política por sitio (no repetir, usar los del sitio o enviar siempre). Ver la sección 10.5 de la [especificación](specs/argoz/spec.md).

**Estado:** Hecho · **Origen:** casuística "el sitio ya envía eventos al dataLayer (plugins de Shopify/Woo que mandan purchase)".

**Problema.** Argoz no lee el dataLayer del sitio: solo lo crea si no existe y añade sus propios eventos. Si un plugin ya envía
`purchase` y se aprueba también el de Argoz, las compras llegan dos veces a GA4 sin que nadie lo note.

**Decisión.** Lo resuelve el usuario: si el sitio ya lo tiene, **descarta** el evento en Argoz. Argoz no bloquea, no reutiliza ni
modifica nada; solo **avisa** para que el usuario pueda decidir.

**Propuesta.**
1. **Detectar en el navegador** los eventos que el sitio ya envía:
   - al cargar: lo que ya hay en `window.dataLayer` (GTM, plugins);
   - mientras se navega: los `push` nuevos del sitio, separándolos de los de Argoz.
2. **Enviar solo el nombre** del evento (`purchase`, `add_to_cart`…), nunca sus valores. Se ignoran los internos de GTM
   (`gtm.js`, `gtm.dom`, `gtm.load`, `gtm.click`, `gtm.linkClick`, `gtm.formSubmit`, `gtm.historyChange`…) y los que no tienen nombre.
3. **En el dashboard:** marcar **"Ya existe en el sitio"** en los eventos de Argoz con el mismo nombre, con un tooltip:
   "Este sitio ya envía `purchase`. Si lo apruebas, llegará dos veces a GA4; descártalo si el que ya tienes funciona bien."
   También en el Catálogo, para que el plan muestre qué mide el sitio por su cuenta.

**Riesgo.** Nombres iguales con significado distinto (un plugin que llama `purchase` a otra cosa): por eso solo se avisa y decide
el usuario. Eventos del sitio enviados con otra estructura (`event: "Purchase"`, en mayúsculas): comparar sin distinguir
mayúsculas y mostrar el nombre tal como lo envía el sitio.

## 8. Consentimiento de cookies (CMP / Consent Mode)
**Estado:** Hecho · **Riesgo si se ignora:** Alto

**Problema.** Argoz guarda memoria del embudo (localStorage) y envía datos y muestras de valores sin mirar el consentimiento del visitante.

**Propuesta.** Leer el estado de consentimiento del sitio (Consent Mode de Google y CMPs comunes) y, sin consentimiento de analítica: no guardar memoria del embudo, no enviar muestras de valores ni capturas; los pushes al dataLayer siguen (GTM ya aplica el consentimiento a sus etiquetas). Opción en Ajustes para exigir consentimiento antes de cualquier cosa.

**Riesgo.** Cada CMP expone el estado de forma distinta: empezar por Consent Mode (estándar) y detectar el resto por la cookie o el objeto global más común; si no se reconoce, usar la opción conservadora.

## 9. Compras duplicadas (recargas, otra pestaña, volver días después)
**Estado:** Hecho · **Riesgo si se ignora:** Alto

**Problema.** Solo se evitan las recargas inmediatas de la página de gracias. Si se abre de nuevo más tarde o en otra pestaña, `purchase` se envía otra vez.

**Propuesta.** Recordar en el navegador los `transaction_id` ya enviados (últimos 50, 90 días) y no repetirlos. Mismo criterio para `refund`.

**Riesgo.** Sitios sin `transaction_id` legible: usar una huella del total + productos + día; avisar en el dashboard que la deduplicación es aproximada.

## 10. Datos personales en textos de la página
**Estado:** Hecho · **Riesgo si se ignora:** Alto

**Problema.** Se limpian correos y teléfonos, pero no nombres ni direcciones ("Gracias, Juan Pérez", la dirección en la confirmación). Podrían acabar en un parámetro o en las muestras de valores.

**Propuesta.** En páginas de confirmación, cuenta y checkout: no leer textos que parezcan nombre de persona o dirección (patrones de saludo, campos de dirección, RUT/DNI). La IA recibe la regla de no proponerlos como valor. Las muestras de valores aplican la misma limpieza.

**Riesgo.** Falsos positivos (un producto que se llama como una persona): limitar la regla a esas páginas y a textos cerca de saludos o etiquetas de dirección.

## 11. Límites de GA4
**Estado:** Hecho · **Riesgo si se ignora:** Alto

**Problema.** No se validan los límites de GA4: valor de parámetro > 100 caracteres, más de 25 parámetros, nombre > 40 caracteres, más de 200 items, 500 nombres de evento distintos. GA4 recorta o descarta sin avisar.

**Propuesta.** Validar antes del push (recortar valores con aviso) y al aprobar (bloquear nombres o recetas que superen los límites). Mostrar en el dashboard "Se recorta: valor de más de 100 caracteres".

**Riesgo.** Recortar puede cambiar el sentido del valor: avisar siempre, no recortar en silencio.

## 12. Pasos sin cambio de URL (checkout de una página, asistentes, pestañas)
**Estado:** Hecho · **Riesgo si se ignora:** Medio

**Problema.** Si el contenido cambia pero la URL no, no hay vista de página ni paso: `begin_checkout`, `add_shipping_info`, `add_payment_info` o `form_step` se pierden.

**Propuesta.** Detectar el cambio de paso por la estructura (cambia el título principal o el bloque central) y tratarlo como paso o página virtual con su propia huella.

**Riesgo.** Cambios menores (un mensaje, un modal) no son pasos: exigir que cambie el título principal o la mayor parte del contenido.

## 13. Formularios y widgets de terceros en iframe (HubSpot, Typeform, Calendly, chats)
**Estado:** Hecho · **Riesgo si se ignora:** Medio

**Problema.** Solo se detecta el foco en el iframe; no se sabe si el formulario se envió o la cita se reservó.

**Propuesta.** Escuchar los mensajes que esos widgets envían a la página (`postMessage`) y mostrárselos a la IA como resultado de la acción, igual que hoy se hace con las peticiones de red. Agnóstico: no depende de cada proveedor.

**Riesgo.** Mensajes con datos personales: guardar solo la forma del mensaje (claves y tipos), nunca los valores.

## 14. Web components y Shadow DOM
**Estado:** Hecho · **Riesgo si se ignora:** Medio

**Problema.** Temas modernos (p. ej. Shopify) y librerías de diseño encapsulan botones en Shadow DOM: el clic se ve, pero describir el elemento y leer textos cercanos puede fallar.

**Propuesta.** Recorrer los shadow roots abiertos al describir el elemento, buscar su bloque y leer textos; mantener la huella estable.

**Riesgo.** Shadow roots cerrados no se pueden leer: usar lo visible desde fuera y avisarlo en el detalle.

## 15. Varios idiomas o dominios
**Estado:** Hecho · **Riesgo si se ignora:** Medio

**Problema.** "Añadir al carrito" y "Add to cart", o `/es/` y `/en/`, generan eventos distintos; un dominio por país es un sitio aparte.

**Propuesta.** Unificar por estructura (punto 1), plantillas de URL que ignoren el prefijo de idioma (punto 2) y variantes (punto 4). Permitir varios dominios en un mismo sitio.

**Riesgo.** Páginas que de verdad son distintas por país (otro catálogo): agrupar solo si la estructura coincide.

## 16. Tests A/B y personalización
**Estado:** Hecho · **Riesgo si se ignora:** Medio

**Problema.** El mismo botón con distinto texto según la variante crea eventos separados, y el original puede parecer "caído" mientras dura el test.

**Propuesta.** Tratar los cambios de texto en la misma posición estructural como variantes (punto 4) y no contar como caída un elemento cuyo reemplazo estructural está presente.

**Riesgo.** Confundir un rediseño real con un test: si el original no vuelve en N días, se trata como cambio permanente.

## 17. Carrito lateral y cambios de cantidad
**Estado:** Hecho · **Riesgo si se ignora:** Medio

**Problema.** Añadir, quitar o cambiar la cantidad en un carrito lateral (sin recargar) se cubre solo en parte; `remove_from_cart` y los botones +/− casi no se detectan.

**Propuesta.** Detectar cambios en las filas del carrito (cantidad, fila eliminada) como resultado de la acción y proponer `add_to_cart` / `remove_from_cart` con la diferencia de cantidad.

**Riesgo.** Recalcular el valor con la diferencia, no con el total del carrito.

## 18. Precios difíciles
**Estado:** Hecho · **Riesgo si se ignora:** Medio

**Problema.** Precio tachado frente a precio actual, rangos ("desde $X"), varias monedas o impuestos incluidos: puede leerse el número equivocado.

**Propuesta.** Elegir el precio vigente por estructura (el tachado suele tener otro estilo o estar antes), validar la moneda del sitio y avisar si el valor leído cambia de forma inesperada entre productos parecidos.

**Riesgo.** Sitios sin diferencia visual entre precios: dejar la duda a la persona que revisa (opción A / B).

## 19. Rediseño completo del sitio
**Estado:** Hecho · **Riesgo si se ignora:** Bajo

**Problema.** Si cambia todo el sitio, caen muchos eventos a la vez y llegaría un aviso por cada uno.

**Propuesta.** Detectar la caída masiva (muchos elementos desaparecen el mismo día) y pasar a "modo rediseño": recuperar en bloque (punto 3) y mostrar un solo aviso con el resumen.

**Riesgo.** No confundirlo con una caída del sitio (500): comprobar que las páginas cargan con contenido.

## 20. Staging frente a producción
**Estado:** Hecho · **Riesgo si se ignora:** Bajo

**Problema.** El mismo script en staging y producción mezcla señales: elementos de prueba se clasifican y alteran la salud.

**Propuesta.** Registrar el dominio de cada señal; marcar en Ajustes cuáles son de prueba y no usarlos para clasificar ni para la salud (o usarlos solo para previsualizar).

**Riesgo.** Dominios de preview que cambian en cada despliegue: permitir patrones (`*.vercel.app`).

## 21. Bots y tráfico interno
**Estado:** Hecho · **Riesgo si se ignora:** Bajo

**Problema.** Bots, QA y el propio equipo generan señales que ensucian la clasificación y la salud.

**Propuesta.** Ignorar bots conocidos (user agent, navegadores automatizados) y permitir marcar tráfico interno (parámetro en la URL o IPs) para excluirlo.

**Riesgo.** No excluir a quien revisa desde "Ver en el sitio": esas visitas ya se reconocen por sus parámetros.

## 22. Páginas de error y mantenimiento
**Estado:** Hecho · **Riesgo si se ignora:** Bajo

**Problema.** En una 404, 500 o página de mantenimiento los elementos no están, y podría contarse como "el elemento desapareció".

**Propuesta.** Detectar páginas de error por estructura y título (y la petición de la página si está disponible) y no usarlas para la salud.

**Riesgo.** Sitios con 404 personalizadas que parecen páginas normales: usar también el título y la falta de contenido principal.

## 23. Scroll infinito y paginación
**Estado:** Hecho · **Riesgo si se ignora:** Bajo

**Problema.** En listados con scroll infinito o "cargar más", `view_item_list` se envía una vez y no incluye los productos que se cargan después.

**Propuesta.** Un `view_item_list` por cada tanda nueva de productos, con su posición (`index`) continuando la numeración.

**Riesgo.** No reenviar la misma tanda al volver a subir: recordar qué filas ya se enviaron en la página.

## 24. Login o registro con Google, Facebook, Apple (ventana emergente)
**Estado:** Hecho · **Riesgo si se ignora:** Bajo

**Problema.** El inicio de sesión ocurre en una ventana aparte; al volver no se sabe si salió bien, y `login` / `sign_up` se pierden o se cuentan con el simple clic.

**Propuesta.** Detectar el regreso de la ventana y el cambio de estado de la página (aparece la cuenta, cambia la navegación) como confirmación del éxito.

**Riesgo.** Diferenciar `login` de `sign_up`: usar el texto del botón y la página de destino; si no se puede, dejar la duda a la persona que revisa.

## 25. Avisar fuera del panel cuando un evento cae
**Estado:** Hecho · **Riesgo si se ignora:** Medio

**Problema.** La salud de cada evento (punto 3) solo se ve en el dashboard. Si el botón de compra se cae un viernes, nadie se entera hasta que alguien entra.

**Propuesta.** Un webhook opcional en Ajustes (Slack u otra herramienta): el cron envía un aviso cuando un evento pasa a "Caído", con el evento, la página, el motivo y el enlace al dashboard. Uno solo por caída, y uno solo si es un rediseño que afecta a muchos.

**Riesgo.** Falsas alarmas: avisar solo en "Caído", no en "Inestable". La URL del webhook es un secreto: guardarla cifrada, aceptar solo `https` y no enviar datos de visitantes.

> **Cómo quedó.** Ajustes → Avisos: una dirección por sitio, de Slack, Discord u otro servicio que acepte `{ "text": … }`. Teams no, porque sus flujos piden otro formato. Se revisa cada 10 minutos. Un evento que cae, vuelve y cae otra vez el mismo día no repite el aviso. Si el servicio falla se reintenta en la siguiente pasada y el dashboard dice por qué.

## 26. "Ver en el sitio" abre también el panel de depuración
**Estado:** Hecho · **Riesgo si se ignora:** Bajo

**Problema.** "Ver en el sitio" lleva al elemento, pero para saber si el evento se dispara y con qué datos hay que añadir `?argoz_debug=1` a mano.

**Propuesta.** Que el enlace de "Ver en el sitio" (`openSite` en `src/site/dashboard.js`) incluya `argoz_debug=1`, para probar el evento en el mismo paso.

**Riesgo.** El panel puede tapar el elemento que se quiere ver: comprobar que se pueda minimizar y que no quede activado en las visitas siguientes sin querer.

> **Cómo quedó.** El enlace lleva `argoz_debug=1`, también en las páginas. Con un elemento marcado, el panel espera minimizado y se abre con un clic; no tapa la barra de captura ni sale en la imagen. Se mantiene al navegar en esa pestaña y termina al cerrarla.

---

## Descartados por ahora
- **Ctrl+K y selección múltiple:** poco valor con pocos sitios y un solo usuario. (El historial de cambios pasa al punto 5, como historial del plan de medición.)
- **Deshacer tras aprobar:** ya existen "Restaurar" y "Desactivar".
