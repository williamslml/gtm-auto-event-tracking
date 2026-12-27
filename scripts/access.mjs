// Crea un enlace de un solo uso para activar una instalación, o para recuperar la cuenta del propietario, y lo abre en el navegador.
// Uso: npm run access -- https://argoz.TU-SUBDOMINIO.workers.dev [-c wrangler.test.toml] [--recuperar]
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const at = args.indexOf('-c');
const config = at < 0 ? 'wrangler.toml' : args[at + 1];
const stop = message => {
  console.error('✘ ' + message);
  process.exit(1);
};
const address = args.find(a => a.startsWith('https://'));
if (!address || !config) stop('Uso: npm run access -- https://argoz.TU-SUBDOMINIO.workers.dev [-c wrangler.test.toml] [--recuperar]');
const { origin, hostname } = new URL(address);

// En workers.dev, la dirección y la configuración tienen que ser del mismo Worker: si no, se cambiaría el acceso de otra instalación.
const name = (fs.readFileSync(config, 'utf8').match(/^name\s*=\s*"([^"]+)"/m) || [])[1];
if (hostname.endsWith('.workers.dev') ? hostname.split('.')[0] !== name : !args.includes('--dominio-propio'))
  stop(
    `${config} es del Worker «${name}» y la dirección es ${hostname}. Indica la configuración correcta con -c.\n` +
      '  Si es el dominio propio de ese Worker, añade --dominio-propio.'
  );

const call = async (path, body) => {
  try {
    const r = await fetch(origin + '/api/auth/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { origin },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  } catch (e) {
    return { status: 0 };
  }
};
const now = await call('state');
// Solo si Argoz dice que falta activarlo: un fallo pasajero de Cloudflare también responde 503, y crear otra clave dejaría ilegible lo guardado.
const inactive = now.status === 503 && now.body?.error === 'Falta activar Argoz';
if (!inactive && typeof now.body?.owner !== 'boolean')
  stop(`${origin} no responde como esta versión de Argoz (${now.status}). Despliega antes la versión actual.`);
if (now.body?.owner && !args.includes('--recuperar'))
  stop(
    'Esta instalación ya tiene propietario: entra con su dispositivo o con un código de recuperación.\n' +
      '  Si los perdió, repite con --recuperar: sus dispositivos y sesiones anteriores dejarán de servir.'
  );

const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const secret = (key, value) => {
  const r = spawnSync(process.execPath, [wrangler, 'secret', 'put', key, '-c', config], {
    input: value,
    stdio: ['pipe', 'inherit', 'inherit']
  });
  if (r.status !== 0) stop('No se pudo guardar en Cloudflare. ¿Iniciaste sesión con «npx wrangler login»?');
};
// La clave de la instalación cifra lo que se guarda en la base. Se crea una vez y nadie necesita verla.
if (inactive) secret('ADMIN_TOKEN', randomBytes(32).toString('base64url'));
// El enlace vale una hora y una sola vez: la caducidad va delante y el resto es azar.
const key = (Date.now() + 3600e3).toString(36) + '.' + randomBytes(32).toString('base64url');
secret('SETUP_KEY', key);

// Cloudflare tarda unos segundos en aplicarla. Pedir el reto no gasta el enlace.
let ready = false;
for (let i = 0; i < 30 && !ready; i++) {
  ready = (await call('claim/start', { key, name: 'x' })).status === 200;
  if (!ready) await new Promise(r => setTimeout(r, 2000));
}
if (!ready) stop('La clave se guardó, pero la instalación aún no la reconoce. Repite el comando en unos minutos.');
const link = `${origin}/dashboard#activar=${key}`;
const [command, ...rest] = { win32: ['rundll32', 'url.dll,FileProtocolHandler'], darwin: ['open'] }[process.platform] || ['xdg-open'];
spawn(command, [...rest, link], { detached: true, stdio: 'ignore' })
  .on('error', () => {})
  .unref();
console.log('✔ Listo: termina en tu navegador. El enlace vale una hora y una sola vez.');
// Quien lo abra primero queda como propietario: solo se escribe en una terminal con una persona delante, nunca en un registro.
if (process.stdout.isTTY) console.log(`\nSi no se abrió, o si el propietario es otra persona, usa este enlace:\n${link}\n`);
