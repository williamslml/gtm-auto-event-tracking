# Glosario

Los términos del negocio y cómo se llaman en el código. Si un término aparece aquí, se usa siempre con este nombre.

<!-- Una fila por término, en orden alfabético. "Código" es el nombre exacto en el código (clase, tabla, campo). -->

| Término | Significado | Código |
|---|---|---|
| Captura | Imagen de un elemento que guarda quien revisa desde el panel de depuración | `/capture`, clave `cap:` en KV |
| Elemento | Algo del sitio con lo que se interactúa (botón, enlace, formulario, página) | tabla `elements` |
| Estado | En qué punto de la revisión está un elemento: pendiente, propuesto, aprobado, descartado | `elements.status` |
| Historial del plan | Qué evento o parámetro se añadió o cambió y cuándo | tabla `changes` |
| Huella | Identificador estable de un elemento, calculado por el script | `fp` |
| Knowledge | Eventos y parámetros que se pueden medir, iguales para todos los sitios | `src/catalog.js` (`catalogFor`) |
| Paso | Una acción dentro de un recorrido de una sesión | tabla `steps` |
| Plantilla de salida | La forma en que cada evento llega al `dataLayer` | `template` en la configuración del sitio |
| Receta | De dónde lee el script cada dato de un evento; la escribe la IA, nunca los valores | tabla `recipes` |
| Reparación | Volver a encontrar un elemento cuando cambia su huella | tabla `heal_log` |
| Salud | Si un evento activo sigue funcionando (el elemento aparece y se envía) | `last_present`, `misses`, tabla `stats` |
| Señal | Lo que el script envía al Worker para aprender | `/collect` |
| Sitio | Un sitio web donde está instalado el script | tabla `sites`, atributo `data-site` |
