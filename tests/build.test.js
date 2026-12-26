// Lo que se sirve desde public/ se genera desde src/site/: nadie edita uno sin el otro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build, TARGETS } from '../scripts/build.mjs';

for (const target of TARGETS) {
  test(`public/${target.name} es lo que genera npm run build desde src/site/${target.name}`, async () => {
    const served = (await readFile(target.output, 'utf8')).replace(/\r\n/g, '\n'); // Git puede descargarlo con otros saltos de línea
    assert.ok(
      served === (await build(target)),
      `public/${target.name} no coincide con su fuente: ejecuta npm run build y versiona el resultado`
    );
  });
}
