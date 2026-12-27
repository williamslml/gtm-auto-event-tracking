# Diseño

Cómo es y cómo se comporta la interfaz para quien la usa. Manda sobre el criterio de cualquier skill de diseño.

## Identidad

<!-- Los tokens con nombre que usa el código en lugar de valores sueltos: colores, tipografía, espaciado, bordes y sombras. -->

| Token | Valor | Uso |
|---|---|---|
| `--fg` | `#171717` | Texto principal |
| `--fg2` | `#4d4d4d` | Texto secundario |
| `--muted` | `#6b6b6b` | Texto atenuado |
| `--line` · `--line2` | `#ebebeb` · `#dedede` | Bordes y separadores |
| `--soft` · `--soft2` | `#fafafa` · `#f3f3f3` | Fondos suaves |
| `--hover` | `#f5f5f5` | Fondo al pasar el puntero |
| `--green` | `#18a058` | Correcto, activo |
| `--amber` | `#d98a00` | Aviso |
| `--red` | `#b42318` | Error, caído |
| `--r` | `8px` | Radio de los bordes |
| `--sans` | Geist, Inter, fuentes del sistema | Texto |
| `--mono` | Geist Mono, monoespaciadas del sistema | Código, huellas y nombres de eventos |

## Componentes

<!-- Qué componentes existen, cuándo usar cada uno y dónde están. -->
No hay librería externa. Son clases de CSS de `src/site/dashboard.css` y componentes de React de `src/site/dashboard/components/`. Antes de crear una clase o un componente nuevo, usa uno de estos:

| Componente | Clase o función | Cuándo se usa |
|---|---|---|
| Botón | `.btn`, con `.primary`, `.ghost`, `.danger` o `.sm` | Toda acción. `.primary` para la acción principal |
| Campo | `.input`; `.search` para la búsqueda | Texto, listas desplegables y áreas de texto |
| Interruptor | `.sw` | Ajustes de sí o no que se guardan al cambiar |
| Pestañas | `.ltabs` (con contador) y `.tabs2` | Filtrar una lista, o cambiar de vista dentro de una tarjeta |
| Tarjeta | `.card`, con `.card-h` y `.card-b` | Agrupar un ajuste o un bloque con título |
| Etiqueta | `.badge`, con `.green`, `.amber` o `.red` | Un estado en pocas palabras |
| Punto de estado | `.dot`, con `.green`, `.amber` o `.red` | Estado junto a un texto |
| Aviso | `callout()` (`.call`) y `notice()` (`.ntc`), de tipo `action`, `problem` o `info` | Algo que pide una acción (ámbar), un problema (rojo) o una nota (gris). `notice()` es la versión de una línea para las listas |
| Ayuda | `tip()` (`.tip`) | Explicar un título o un ajuste, al pasar el puntero o al recibir el foco |
| Diálogo | `modal()` (`.modal`) | Confirmar una acción |
| Toast | `toast()` (`.toast`) | Decir que una acción se hizo o que falló |
| Estado vacío | `.empty` | Una lista sin elementos, o "Cargando…" |
| Código | `.code` | Texto para copiar; `.mono` y `.evn` para huellas y nombres de eventos |
| Pantalla de entrada | `Welcome` (`.welcome`), con `Screen`, `StepForm`, `Field`, `CopyBox`, `Go` y `Skip` | Lo que se ve antes de tener el panel: cargar, activar, entrar, recuperar el acceso, un fallo al abrir y los primeros pasos (`features/guide/`). El logo en la esquina superior izquierda y una tarjeta con un solo paso y un botón principal, sobre fondo de puntos, sin menús. Usa Inter y JetBrains Mono |
| Lista y detalle | `.split`, con `.list` y `.detail` | La pantalla de Eventos |

## Interacción

<!-- Formularios y validación, confirmación de acciones destructivas, notificaciones, navegación. -->
- **Formularios:** los ajustes se guardan al cambiarlos, sin botón "Guardar", y lo confirma un toast ("Ajuste guardado"). Un valor no válido no se guarda: un toast dice cuál es el problema ("ID de GA4 no válido: debe empezar con G-").
- **Confirmación:** aprobar varios eventos a la vez pasa por un diálogo con "Cancelar" y la acción. Se cierra con Escape o con un clic fuera. Desconectar ChatGPT pide confirmación con el diálogo del navegador.
- **Sin confirmación:** aprobar, descartar, desactivar o restaurar un evento se hace al momento, porque se deshace desde la misma pantalla.
- **Notificaciones:** un solo toast, abajo a la derecha, que se va solo a los 2,4 segundos. Lleva un punto verde si salió bien y rojo si falló. Lo que requiere una acción no va en un toast: va en un aviso que se queda en la pantalla.
- **Navegación:** cinco secciones (Eventos, Catálogo, Páginas, Knowledge y Ajustes). La sección va en el `#` de la dirección y el sitio en `?site=`, así que la dirección se puede compartir.
- **Teclado:** en Eventos, ↑ y ↓ (o J y K) cambian de evento, A aprueba y D descarta. No actúan mientras se escribe en un campo ni con un diálogo abierto.
- **Clave de acceso:** si la API responde `401`, el dashboard pide la clave una sola vez, con el diálogo del navegador, y repite la petición.

## Textos

<!-- Voz y tono, tú o usted, y cómo se escribe un mensaje de error: qué pasó y cómo seguir, sin jerga. -->
- En español y de usted, también en los errores de la API, el panel de depuración y los avisos sobre el sitio. Los botones, en infinitivo («Guardar»).
- Mensajes en lenguaje simple: "El botón ya no aparece en /checkout desde hace 2 días".

## Accesibilidad

- Contraste mínimo 4,5:1 en texto normal y 3:1 en el borde de casillas e interruptores.
- Foco visible en todo elemento interactivo.
- Objetivos táctiles de al menos 24 × 24 píxeles.
- Nunca se transmite información solo con el color.

## Adaptación

<!-- Puntos de corte y cómo cambia cada pantalla en móvil. -->

| Ancho | Qué cambia |
|---|---|
| Más de 1180 px | Barra lateral de 240 px y contenido |
| De 1025 a 1180 px | Barra lateral de 200 px; en Eventos, la lista ocupa 300 px |
| De 768 a 1024 px | La barra lateral desaparece y la navegación pasa a una barra de pestañas fija abajo. El sitio se elige en la cabecera. El toast sube para no taparla |
| Hasta 767 px | Una columna. En Eventos, la lista y el detalle son dos pantallas, con un botón para volver. Las acciones del evento quedan fijas abajo, encima de la barra de pestañas. Los botones de acción del evento miden 40 px de alto o más. El diálogo ocupa casi todo el ancho |

- Hasta 1180 px, las pestañas de una lista se desplazan de lado, sin barra.
- En pantallas táctiles (`hover: none`) no se muestra la ayuda de los atajos de teclado.
- La barra de pestañas y el toast respetan el margen seguro del dispositivo (`env(safe-area-inset-bottom)`).
