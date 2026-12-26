// Genera lo que se sirve desde public/ minificando los fuentes legibles de src/site/.
// Uso: npm run build. tests/build.test.js comprueba que lo versionado coincide con lo que sale de aquí.
import { transform } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Cada archivo servido, con su fuente. En los .js no se renombra nada global: el marcado del dashboard llama a sus funciones por nombre.
export const TARGETS = ['argoz.js', 'dashboard.js', 'dashboard.css'].map(name => ({
  name,
  source: new URL('../src/site/' + name, import.meta.url),
  output: new URL('../public/' + name, import.meta.url),
  loader: name.endsWith('.css') ? 'css' : 'js'
}));

const note = name => `Argoz · generado desde src/site/${name} con npm run build: no editar`;
const header = t => (t.loader === 'css' ? `/* ${note(t.name)} */` : `// ${note(t.name)}`) + '\n';

// Los saltos de línea se igualan para que el resultado no dependa de cómo Git haya descargado el fuente.
export async function build(target) {
  const source = (await readFile(target.source, 'utf8')).replace(/\r\n/g, '\n');
  const { code } = await transform(source, { minify: true, loader: target.loader });
  return header(target) + code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const target of TARGETS) {
    const out = await build(target);
    await writeFile(target.output, out);
    console.log(`public/${target.name}: ${Buffer.byteLength(out)} bytes`);
  }
}
