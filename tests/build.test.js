// public/argoz.js se genera desde src/site/argoz.js: nadie edita uno sin el otro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build, OUTPUT } from '../scripts/build.mjs';

test('public/argoz.js es lo que genera npm run build desde src/site/argoz.js', async () => {
  const served = (await readFile(OUTPUT, 'utf8')).replace(/\r\n/g, '\n');   // Git puede descargarlo con otros saltos de línea
  assert.ok(served === await build(), 'public/argoz.js no coincide con su fuente: ejecuta npm run build y versiona el resultado');
});
