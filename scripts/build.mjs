// Genera lo que se sirve desde public/ minificando los fuentes legibles de src/site/.
// webauthn.js es la librería del navegador para llaves de acceso (@simplewebauthn/browser), sin cambios.
// Uso: npm run build. tests/build.test.js comprueba que lo versionado coincide con lo que sale de aquí.
import { transform } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Cada archivo servido, con su fuente. En los .js no se renombra nada global: el marcado del dashboard llama a sus funciones por nombre.
export const TARGETS = ['argoz.js', 'dashboard.js', 'access.js', 'team.js', 'dashboard.css', 'webauthn.js'].map(name => ({
  name,
  from: name === 'webauthn.js' ? 'node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js' : 'src/site/' + name,
  output: new URL('../public/' + name, import.meta.url),
  loader: name.endsWith('.css') ? 'css' : 'js'
}));

const note = t => `Argoz · generado desde ${t.from} con npm run build: no editar`;
// La librería conserva su licencia.
const license = t => (t.name === 'webauthn.js' ? '// @simplewebauthn/browser · Copyright (c) 2020 Matthew Miller · Licencia MIT\n' : '');
const header = t => (t.loader === 'css' ? `/* ${note(t)} */` : `// ${note(t)}`) + '\n' + license(t);

// Los saltos de línea se igualan para que el resultado no dependa de cómo Git haya descargado el fuente.
export async function build(target) {
  const source = (await readFile(new URL('../' + target.from, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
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
