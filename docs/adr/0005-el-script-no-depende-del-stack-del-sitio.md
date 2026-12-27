# 0005. El script no depende del stack del sitio

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
Los sitios están hechos con cualquier cosa: constructores visuales, clases con hash, `div` anidados sin HTML semántico. Un script que busque una clase, un atributo o una plataforma concreta deja de funcionar en el siguiente sitio.

## Decisión
El script trabaja sobre lo que ve una persona y sobre la estructura de la página, sin reglas por plataforma ni eventos fijos. No necesita que existan clases, atributos ni HTML semántico: la huella sale de la etiqueta, el rol, el tipo, el texto, el destino y los campos, o de la posición dentro de un bloque que se repite.

## Alternativas
- Reglas por plataforma (Shopify, WooCommerce…): hay que mantener una por cada una, y no cubren los desarrollos a medida.
- Listas de palabras o expresiones de precios en el script: fallan en otro idioma y en otro formato. Interpretar es trabajo de la IA.
- Exigir al sitio atributos `data-*` propios: obliga a tocar el código del sitio, que es lo que Argoz evita.

## Consecuencias
- Un mismo script sirve para cualquier sitio y cualquier idioma.
- Lo que la página ofrezca se aprovecha como ayuda, con respaldo si no está: roles y pistas en `id` o clases para la zona del clic, y `id` o clases sin hash para los selectores.
- El servidor rechaza los selectores con clases con hash o cadenas largas de posición (`BADSEL` en `src/recipes/read-signs.ts`) y la IA recibe la orden de no apoyarse en ellos.
- Queda prohibido en [coding](../guidelines/coding.md): depender del stack, y poner listas de palabras, expresiones de precios o eventos fijos en el script.
