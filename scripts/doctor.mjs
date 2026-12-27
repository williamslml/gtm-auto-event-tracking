// Verifica un despliegue de Argoz.  Uso: npm run doctor -- https://TU-WORKER.workers.dev
// La clave se lee de ADMIN_TOKEN (variable de entorno) o de .dev.vars.
import fs from 'node:fs';
const url = (process.argv[2] || '').replace(/\/$/, '');
if (!url) {
  console.log('Uso: npm run doctor -- https://TU-WORKER.workers.dev');
  process.exit(1);
}
let tok = process.env.ADMIN_TOKEN || '';
try {
  tok ||= (fs.readFileSync('.dev.vars', 'utf8').match(/^ADMIN_TOKEN=(.+)$/m) || [])[1]?.trim() || '';
} catch (e) {}
const ok = (b, m) => console.log((b ? '✔ ' : '✘ ') + m);
const get = async (p, h = {}) => {
  try {
    return await fetch(url + p, { headers: h });
  } catch (e) {
    return { status: 0 };
  }
};
ok((await get('/argoz.js')).status === 200, '/argoz.js se sirve');
ok((await get('/recipes?site=demo')).status === 200, '/recipes responde (D1 y KV conectados)');
const noTok = await get('/api/health');
ok(noTok.status === 401, `/api protegido sin clave → ${noTok.status} (esperado 401; 503 = falta el secreto ADMIN_TOKEN)`);
if (!tok) {
  console.log('\nDefine ADMIN_TOKEN para probar el acceso al dashboard.');
  process.exit(0);
}
const h = await get('/api/health?site=demo', { 'x-admin-token': tok });
if (h.status === 200) {
  const j = await h.json();
  ok(true, 'Dashboard accesible con tu clave');
  const none = /^(sin proveedor|mock)/.test(String(j.ai));
  ok(!none, none ? 'Sin IA: conecta ChatGPT o guarda una clave en el dashboard → Ajustes' : 'IA: ' + j.ai);
  if (j.error) console.log('  ⚠ Último error de la IA:', j.error);
} else if (h.status === 401 && (await (await get('/api/auth/state')).json()).owner)
  ok(true, 'Tiene propietario: se entra con su dispositivo, no con ADMIN_TOKEN');
else ok(false, 'Acceso con tu clave → ' + h.status + ' (revisa ADMIN_TOKEN)');
