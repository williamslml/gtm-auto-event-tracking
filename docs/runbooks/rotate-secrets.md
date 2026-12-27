# Cambiar un secreto

| Status | Verified |
|---|---|
| Needs review | Nunca |

<!-- Status: Active o "Needs review" si el sistema cambió y nadie lo ha comprobado. Verified: la última vez que se siguió entero. -->

## Cuándo usarlo

Cuando una clave o un token caduca, se filtró o lo tenía alguien que ya no está en el proyecto.

## Requisitos previos

Sesión de Cloudflare en la terminal: `npx wrangler login`.

## Pasos

<!-- Crear el secreto nuevo, guardarlo en el gestor de secretos, desplegar, comprobar y solo entonces revocar el anterior. Cada paso con el comando exacto. -->
1. Guardar el valor nuevo: `npx wrangler secret put <NOMBRE>` (`ADMIN_TOKEN`, `TOKEN_KEY` o `LLM_KEY`). Se aplica al momento, sin volver a desplegar.
2. Según el secreto:
   - `ADMIN_TOKEN`: no afecta a los dispositivos ni a las sesiones de quienes ya entran. Si no hay `TOKEN_KEY`, hay que volver a conectar ChatGPT (Ajustes → ChatGPT) y a guardar la clave del proveedor de IA (Ajustes → Conecte su IA) y el webhook de avisos (Ajustes → Avisos), porque se cifran con una clave derivada de este.
   - `TOKEN_KEY`: hay que volver a conectar ChatGPT.
   - `LLM_KEY`: revocar la clave anterior en el proveedor. La que se puso en el dashboard se cambia en Ajustes → Conecte su IA: quitarla y guardar la nueva.
3. Si alguien pudo entrar al dashboard: Ajustes → Acceso → Cerrar todas las sesiones, y quitar los dispositivos que no se reconozcan. Si el propietario perdió su acceso y sus códigos: `npm run access -- <dirección> --recuperar`, que retira sus dispositivos y sesiones anteriores.
4. Si se filtró la sesión de ChatGPT: Ajustes → ChatGPT → Desconectar, y volver a conectar.

## Cómo comprobar que salió bien

El servicio funciona con el secreto nuevo y el anterior ya no da acceso.

## Si algo falla

<!-- Cómo volver al secreto anterior si aún no se revocó. -->
Volver a guardar el valor anterior con `npx wrangler secret put <NOMBRE>` si aún no se revocó.
