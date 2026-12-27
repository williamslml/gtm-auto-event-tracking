// Genera lo que se sirve desde public/ a partir de los fuentes legibles de src/site/.
// Uso: npm run build. tests/build.test.js comprueba que lo versionado coincide con lo que sale de aquí.
import { build as bundle, transform } from 'esbuild';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const note = from => `Argoz · generado desde ${from} con npm run build: no editar`;

const readable = path => fileURLToPath(new URL(path, ROOT));
// Los estilos. Los saltos de línea se igualan para que el resultado no dependa de cómo Git haya descargado el fuente.
async function styles() {
  const from = 'src/site/dashboard.css',
    source = (await readFile(new URL(from, ROOT), 'utf8')).replace(/\r\n/g, '\n');
  const { code } = await transform(source, { minify: true, loader: 'css' });
  return ['dashboard.css', `/* ${note(from)} */\n` + code];
}
// El script de los sitios: sus módulos en un solo archivo, sin dejar nada en la página y para los navegadores que ya admitía.
async function script() {
  const { outputFiles } = await bundle({
    absWorkingDir: readable('./'),
    entryPoints: ['src/site/argoz/main.ts'],
    bundle: true,
    format: 'iife',
    minify: true,
    write: false,

    target: 'es2016',
    // Sin 'use strict', como siempre: lo que Argoz envuelve (fetch, pushState) recibe el mismo this que antes.
    tsconfigRaw: { compilerOptions: { alwaysStrict: false, strict: false } },
    banner: { js: '// ' + note('src/site/argoz/') }
  });
  return ['argoz.js', outputFiles[0].text];
}
// El dashboard: dashboard.js y, en app/, lo que solo se carga cuando hace falta (acceso, equipo, demo) y lo que comparten.
// El nombre de esos archivos cambia con su contenido.
async function dashboard() {
  const { outputFiles } = await bundle({
    absWorkingDir: readable('./'),
    entryPoints: { dashboard: 'src/site/dashboard/main.tsx' },
    outdir: 'public',
    chunkNames: 'app/[name]-[hash]',
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    write: false,
    jsx: 'automatic',
    target: ['chrome111', 'edge111', 'firefox115', 'safari16.4'],
    define: { 'process.env.NODE_ENV': '"production"' },
    banner: { js: '// ' + note('src/site/dashboard/') }
  });
  const base = readable('public/');
  return outputFiles.map(f => [f.path.slice(base.length).replaceAll('\\', '/'), f.text]);
}

// Todo lo generado: nombre dentro de public/ → contenido.
export const build = async () => new Map([await script(), await styles(), ...(await dashboard())]);
// Lo generado que hay ahora en public/app/.
export const chunks = async () => (await readdir(new URL('public/app/', ROOT)).catch(() => [])).map(name => 'app/' + name);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = await build();
  await mkdir(new URL('public/app/', ROOT), { recursive: true });
  for (const name of await chunks()) if (!files.has(name)) await rm(new URL('public/' + name, ROOT)); // de una versión anterior
  for (const [name, content] of files) {
    await writeFile(new URL('public/' + name, ROOT), content);
    console.log(`public/${name}: ${Buffer.byteLength(content)} bytes`);
  }
}
