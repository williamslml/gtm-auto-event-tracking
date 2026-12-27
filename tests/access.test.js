// `npm run access` contra una instalación simulada: cuándo se niega a tocar nada. Nunca llega a Cloudflare.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Lo que responde la instalación a /api/auth/state, y lo que dice el comando.
function access(status, body, ...args) {
  const dir = mkdtempSync(join(tmpdir(), 'argoz-')),
    config = join(dir, 'wrangler.toml');
  writeFileSync(config, 'name = "argoz-de-prueba"\n');
  const fake = `globalThis.fetch=async()=>new Response(${JSON.stringify(body)},{status:${status}})`;
  try {
    return spawnSync(
      process.execPath,
      ['--import', 'data:text/javascript,' + encodeURIComponent(fake), 'scripts/access.mjs', ...args, '-c', config],
      { encoding: 'utf8', timeout: 20000, env: { ...process.env, CLOUDFLARE_API_TOKEN: 'no-vale', CLOUDFLARE_ACCOUNT_ID: 'no-vale' } }
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const HERE = 'https://argoz-de-prueba.cuenta.workers.dev';

test('un fallo pasajero de Cloudflare no se toma por una instalación sin activar: cambiar su clave dejaría ilegible lo guardado', () => {
  for (const body of ['Service Unavailable', '{"error":"otro"}']) {
    const r = access(503, body, HERE);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no responde como esta versión/);
  }
});
test('con propietario, recuperar la cuenta hay que pedirlo', () => {
  const r = access(200, '{"owner":true}', HERE);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /ya tiene propietario[\s\S]*--recuperar/);
});
test('la dirección y la configuración tienen que ser del mismo Worker', () => {
  const r = access(200, '{"owner":false}', 'https://argoz.cuenta.workers.dev');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Indica la configuración correcta/);
});
