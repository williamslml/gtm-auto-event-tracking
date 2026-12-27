# Código

Las reglas de código de este proyecto. Mandan sobre las preferencias de cualquier persona o asistente.

## Nombres

- Funciones, variables y tablas en inglés (`classify`, `catalogFor`, `elements`); comentarios y mensajes al usuario en español.
- TypeScript en módulos ES (`import`/`export`), estricto. Los imports relativos llevan la extensión (`./data.ts`). Librerías en ejecución: Hono en el Worker, React en el dashboard y la de llaves de acceso; ninguna en el script ([0011](../adr/0011-typescript-hono-y-react.md)).

## Tipos

- Lo que llega de fuera (red, base, IA, `postMessage`, `localStorage`) es `unknown` hasta que lo comprueba un validador de `src/shared/guards.ts`. Sin `any`, `@ts-ignore` ni `as` para callar un error: el linter los rechaza.
- `npm run typecheck` comprueba los tipos; la CI falla si falla.

## Módulos del Worker

- Una carpeta por funcionalidad: `routes.ts` (peticiones y respuestas) separado de la lógica y de los datos.
- Una ruta nueva se declara en `src/app/routes.ts`, con su método, quién puede pedirla y si es de un sitio.

## Formato

- Prettier da el formato y ESLint busca errores: `npm run format` lo aplica y `npm run lint` comprueba los dos. La CI falla si `npm run lint` falla.
- Líneas de hasta 140 caracteres. Una sentencia por línea; el SQL largo, en varias líneas.
- Las reglas están en `.prettierrc.json` y `eslint.config.js`. No se formatea lo que genera `npm run build` ni los datos.
- ESLint solo lleva reglas que detectan errores, escritas en su configuración para no añadir más dependencias.

## Errores

<!-- Cómo se lanzan, se propagan y se muestran los errores. Un ejemplo de qué sí y qué no. -->
- **Falla en silencio:** ningún error del script o del Worker puede afectar al sitio. `/collect` responde siempre `204`, aunque algo falle dentro.
- La API del dashboard responde los errores como JSON con su código: `{ "error": "estado o huella inválidos" }` y `400`.

## Prohibido

<!-- Lo que no se hace en este proyecto, con el motivo. -->
- **Depender del stack del sitio** (clases, atributos, HTML semántico o reglas por plataforma): el script debe funcionar con HTML sucio. Las decisiones se toman por estructura y por lo que ve una persona.
- **Listas de palabras, regex de precios o eventos fijos en el script:** el script percibe y la IA interpreta.
- **Que la IA escriba valores:** escribe recetas (de dónde leer cada dato); el script lee el valor real en el momento del evento.
- **Leer lo escrito en formularios** o enviar textos sin pasar antes el filtro de datos personales.
