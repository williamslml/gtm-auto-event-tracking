# 0009. Acceso con llaves de acceso y sesiones propias

| Status | Date |
|---|---|
| Accepted | 2026-12-26 |

## Contexto
Hasta ahora una sola clave (`ADMIN_TOKEN`), guardada en el navegador, daba acceso a todo. Argoz va a tener varios clientes, proyectos y usuarios, y cada instalación vive en la cuenta de Cloudflare de quien la usa. Ahí no puede depender de un servicio nuestro. Quien la usa no es técnico, y el plan gratis da 10 ms de CPU por petición. La prioridad es la seguridad y la estabilidad, por delante de la sencillez.

## Decisión
Se entra con llaves de acceso (WebAuthn): huella, rostro o PIN, siempre obligatorios. Las firmas las comprueba `@simplewebauthn/server`, y en el navegador se usa `@simplewebauthn/browser`. Las sesiones, los códigos de recuperación y el alta del propietario son código propio (`src/auth.js`) con sus datos en D1.

Es una excepción a [0001](0001-sin-framework-ni-dependencias-en-ejecucion.md): comprobar esas firmas a mano es el punto donde un error sería más grave.

## Alternativas
- **Contraseñas:** comprobar una costó unos 50 ms en local con 100.000 iteraciones de PBKDF2, y OWASP recomienda 600.000. No cabe en el plan gratis, y se pueden robar o adivinar.
- **Better Auth:** incluye llaves, organizaciones e invitaciones, pero a 2026-12-26 suma 49 avisos de seguridad publicados, varios en esas mismas partes, y cambios incompatibles frecuentes. Cada instalación tendría que actualizarse a menudo.
- **Cloudflare Access:** muy sólido. Su alta pide datos de pago y pasos manuales, y para invitar desde Argoz el Worker tendría que guardar un permiso capaz de cambiar cualquier acceso de la cuenta. Sigue siendo una segunda barrera recomendada.
- **Clerk, Auth0 y similares:** los usuarios saldrían de la infraestructura del cliente.
- **Keycloak, Zitadel:** otro servidor que cada cliente tendría que mantener.
- **Que el primero en entrar sea el propietario:** un desconocido podría adelantarse. Se exige un enlace de un solo uso.

## Consecuencias
- Hay dos dependencias en ejecución, con versión fija. Una corrección de seguridad solo llega a una instalación cuando se vuelve a desplegar.
- Desde que hay propietario, la cabecera `x-admin-token` deja de dar acceso a la API.
- Las llaves dependen de la dirección. Si cambia el dominio, el propietario usa `npm run access -- <dirección nueva> --recuperar`, y los demás registran su dispositivo otra vez.
- Las sesiones y los permisos son código propio: hace falta una revisión de seguridad externa antes de usarlo con clientes reales.
- La primera petición tras arrancar el Worker tardó unos 12 ms en local y las siguientes, 1 ms. Falta confirmarlo en el plan gratis.
