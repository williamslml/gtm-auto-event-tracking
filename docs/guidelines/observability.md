# Observabilidad

Cómo se sabe qué está pasando en producción y quién se entera cuando algo falla.

## Registros

<!-- La librería de logs, el formato (preferible JSON estructurado), los niveles y cuándo usar cada uno. Nunca se registran secretos ni datos personales. -->
Por definir. Hoy el código no escribe registros; los errores de Cloudflare se ven en vivo con `npx wrangler tail`.

## Métricas

<!-- Qué se mide: peticiones, errores y duración por ruta (RED), y las métricas del negocio que importan. Dónde se ven los paneles. -->
- La salud de cada evento: envíos y fallos por día (tabla `stats`, últimos 14 días) y si el elemento sigue en su página.
- Se ve en el dashboard. No se guarda analítica de volumen: eso es de GA4.

## Alertas

<!-- Qué dispara una alerta, a quién avisa y por qué canal. Una alerta debe exigir una acción; si no, es ruido. -->

| Alerta | Condición | Aviso |
|---|---|---|
| Evento que no se envía | Más del 50 % de los intentos sin enviar por falta de datos | Dashboard |
| Elemento desaparecido | La página se visita pero el elemento ya no aparece | Dashboard |
| Script sin cargar | Sin señal del sitio en 24 horas | Dashboard (Ajustes, "Última señal") |

## Objetivos

<!-- Los objetivos de servicio (SLO): por ejemplo, 99,9 % de peticiones correctas al mes y el 95 % en menos de 300 ms. -->
Por definir.
