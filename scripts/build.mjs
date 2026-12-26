// Genera public/argoz.js, el script que se sirve, minificando el fuente legible de src/site/argoz.js.
// Uso: npm run build. tests/build.test.js comprueba que lo versionado coincide con lo que sale de aquí.
import { transform } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const SOURCE = new URL('../src/site/argoz.js', import.meta.url);
export const OUTPUT = new URL('../public/argoz.js', import.meta.url);
const HEADER = '// Argoz · generado desde src/site/argoz.js con npm run build: no editar\n';

// Los saltos de línea se igualan para que el resultado no dependa de cómo Git haya descargado el fuente.
export async function build() {
  const source = (await readFile(SOURCE, 'utf8')).replace(/\r\n/g, '\n');
  const { code } = await transform(source, { minify: true });
  return HEADER + code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = await build();
  await writeFile(OUTPUT, out);
  console.log('public/argoz.js: ' + Buffer.byteLength(out) + ' bytes');
}
