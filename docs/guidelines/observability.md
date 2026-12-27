# Observabilidad

Cómo se sabe qué está pasando en producción y quién se entera cuando algo falla.

## Registros

<!-- La librería de logs, el formato (preferible JSON estructurado), los niveles y cuándo usar cada uno. Nunca se registran secretos ni datos personales. -->
- `trace` (`src/platform/trace.ts`) escribe con `console.error` un JSON de una línea: `{ "at": "collect", "site": "demo", "error": "…" }`. Se usa cuando un fallo no se le muestra a nadie: paquetes o elementos descartados en `/collect` y `/report`, un sitio que falla en el cron, el aprendizaje de plantillas y los errores internos de una ruta.
- Nunca incluye lo recibido ni secretos: solo dónde ocurrió, el sitio y el mensaje.
- Se ven en vivo con `npx wrangler tail`.

## Métricas

<!-- Qué se mide: peticiones, errores y duración por ruta (RED), y las métricas del negocio que importan. Dónde se ven los paneles. -->
- La salud de cada evento: envíos y fallos por día (tabla `stats`, últimos 14 días) y si el elemento sigue en su página.
- Se ve en el dashboard. No se guarda analítica de volumen: eso es de GA4.

## Alertas

<!-- Qué dispara una alerta, a quién avisa y por qué canal. Una alerta debe exigir una acción; si no, es ruido. -->

| Alerta | Condición | Aviso |
|---|---|---|
| Evento que no se envía | Más del 50 % de los intentos sin enviar por falta de datos | Dashboard |
| Receta que dejó de leer un dato | Tres sesiones sin un dato obligatorio | Dashboard ("Por decidir", con la receta nueva) |
| Elemento desaparecido (evento caído) | La página se visita pero el elemento ya no aparece, tres visitas seguidas | Dashboard y, si se configuró, webhook (Ajustes, "Avisos"): una vez por caída |
| Script sin cargar | Sin señal del sitio en 24 horas | Dashboard (Ajustes, "Última señal") |

## Objetivos

<!-- Los objetivos de servicio (SLO): por ejemplo, 99,9 % de peticiones correctas al mes y el 95 % en menos de 300 ms. -->
No hay: Argoz no mide peticiones, errores ni duración por ruta, así que no hay cifras con las que fijar un objetivo ni comprobarlo. Cada instalación corre en la cuenta de Cloudflare de quien la instala. Lo que sí se vigila es la salud de cada evento, con las alertas de arriba.
