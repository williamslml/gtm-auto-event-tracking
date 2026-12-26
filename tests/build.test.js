// Lo que se sirve desde public/ se genera desde src/site/: nadie edita uno sin el otro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { build, TARGETS } from '../scripts/build.mjs';

test('el script del sitio pesa como mucho 25 kB con gzip', async () => {
  const size = gzipSync(await readFile(new URL('../public/argoz.js', import.meta.url))).length;
  assert.ok(size <= 25000, `pesa ${size} bytes con gzip`);
});

for (const target of TARGETS) {
  test(`public/${target.name} es lo que genera npm run build desde src/site/${target.name}`, async () => {
    const served = (await readFile(target.output, 'utf8')).replace(/\r\n/g, '\n'); // Git puede descargarlo con otros saltos de línea
    assert.ok(
      served === (await build(target)),
      `public/${target.name} no coincide con su fuente: ejecuta npm run build y versiona el resultado`
    );
  });
}
