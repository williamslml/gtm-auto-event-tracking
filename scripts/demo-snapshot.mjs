// Genera public/demo-data.json para el modo demo del dashboard (dashboard.html?demo=1) a partir de los sitios de prueba.
// Uso: npm run demo:snapshot [-- https://TU-WORKER.workers.dev]   (lee ADMIN_TOKEN del entorno o de .dev.vars)
// Quita lo sensible: correo de la cuenta de ChatGPT, tokens y cualquier correo o teléfono que quede en los textos.
import fs from 'node:fs';
const base = (process.argv[2] || '').replace(/\/$/, '');
if (!base) {
  console.error('Uso: npm run demo:snapshot -- https://TU-WORKER.workers.dev');
  process.exit(1);
}
const tok = process.env.ADMIN_TOKEN || (fs.readFileSync('.dev.vars', 'utf8').match(/^ADMIN_TOKEN=(.+)$/m) || [])[1];
if (!tok) {
  console.error('Falta ADMIN_TOKEN (entorno o .dev.vars)');
  process.exit(1);
}
const get = async p => {
  const r = await fetch(base + p, { headers: { 'x-admin-token': tok } });
  if (!r.ok) throw new Error(p + ' → ' + r.status);
  return r.json();
};
const clean = o =>
  JSON.parse(
    JSON.stringify(o)
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, 'demo@argoz.test') // correos
      .replace(/\+?\d[\d\s().-]{8,}\d/g, m => (m.replace(/\D/g, '').length >= 9 ? '[phone]' : m))
  ); // teléfonos

const sites = (await get('/api/sites')).filter(s => s.elements > 0 && s.id !== 'demo');
const out = {
  generated: new Date().toISOString(),
  source: 'sitios de prueba de Argoz',
  sites: {},
  catalog: null,
  chatgpt: {
    connected: true,
    plan: true,
    email: 'demo@argoz.test',
    expires: Date.now() + 3600e3,
    model: 'gpt-6-luna',
    models: [
      { slug: 'gpt-6-luna', name: 'GPT-6-Luna' },
      { slug: 'gpt-5.6-luna', name: 'GPT-5.6-Luna' }
    ],
    paused_until: null,
    error: null,
    pending: false
  }
};
for (const s of sites) {
  const q = '?site=' + encodeURIComponent(s.id);
  const [elements, config, catalog, pages, flows, alerts] = await Promise.all(
    ['elements', 'config', 'catalog', 'pages', 'flows', 'alerts'].map(p => get('/api/' + p + q))
  );
  out.sites[s.id] = clean({ elements, config: { ...config, catalog: undefined }, catalog, pages, flows, alerts });
  out.catalog = out.catalog || out.sites[s.id].catalog;
  console.log(`${s.id}: ${elements.length} elementos`);
}
fs.writeFileSync('public/demo-data.json', JSON.stringify(out));
console.log(
  `public/demo-data.json · ${Object.keys(out.sites).length} sitios · ${(fs.statSync('public/demo-data.json').size / 1024).toFixed(0)} KB`
);
