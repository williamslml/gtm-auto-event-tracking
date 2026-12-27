// Contrato del Worker: qué responde cada ruta, con cada método y a cada persona. Lo esperado está en tests/fixtures/contract.json.
// Si cambia a propósito: CONTRACT_WRITE=1 node --test tests/contract.test.js, y se revisa la diferencia línea a línea.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { button, worker, TOKEN } from './helpers/worker.js';
import { authenticator, visitor } from './helpers/passkey.js';

const FILE = new URL('./fixtures/contract.json', import.meta.url);
const ORIGIN = 'http://localhost';
const spec = JSON.parse(await readFile(new URL('../docs/api/openapi.json', import.meta.url), 'utf8'));
const API = Object.keys(spec.paths).filter(p => p.startsWith('/api/'));
// Direcciones que se parecen a una ruta: ninguna debe abrir lo que la ruta de verdad cierra.
const ODD = [
  '/api',
  '/api/',
  '/api/nada',
  '/api/constructor',
  '/api/__proto__',
  '/api/sites/',
  '/api//sites',
  '//api/sites',
  '/API/sites',
  '/api/%73ites',
  '/api/sites%0A',
  '/api/sites%2F',
  '/api/elements/extra',
  '/api/ping/',
  '/api/team/',
  '/api/teams',
  '/api/team/nada',
  '/api/auth',
  '/api/auth/',
  '/api/auth/state/',
  '/api/auth/nada',
  '/api/chatgpt/',
  '/api/chatgpt/nada',
  '/nada',
  '/collect/',
  '/recipes/',
  '/index.html',
  '/'
];
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'];
const BODIES = { vacío: '{}', roto: '{"a":', lista: '[1]', grande: JSON.stringify({ x: 'a'.repeat(60000) }) };

// Lo que cambia en cada ejecución (fechas, claves al azar) se sustituye por una marca.
const steady = text =>
  text
    .replace(/"(id|client|flow|challenge|link|t)":"[^"]{12,}"/g, '"$1":"<azar>"')
    .replace(/"c:[\w-]{12}"/g, '"c:<azar>"')
    .replace(/\b[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}\b/g, '<código>')
    .replace(/\b\d{4}-\d\d-\d\d(T[\d:.]+Z)?/g, '<fecha>')
    .replace(/\b1[789]\d{11}\b/g, '<hora>')
    .replace(/(https:\/\/auth\.openai\.com\/[^?"]*)\?[^"]*/g, '$1?<consulta>')
    .replace(/[\w-]{12,}(\.[\w-]{20,})+|(?<![\w/-])(?=[\w-]*\d)(?=[\w-]*[A-Z])[\w-]{12,}(?![\w-])/g, '<azar>');
const HEADERS = [
  'content-type',
  'allow',
  'cache-control',
  'location',
  'access-control-allow-origin',
  'access-control-allow-headers',
  'set-cookie'
];
async function outcome(r) {
  const JSON_HEADS = 'content-type: application/json | access-control-allow-origin: * | access-control-allow-headers: *';
  const heads = HEADERS.filter(h => r.headers.get(h)).map(h => `${h}: ${r.headers.get(h)}`);
  const text = steady(
    [...heads, await r.text()]
      .join(' | ')
      .replace(JSON_HEADS, 'json')
      .replace(/argoz=[\w-]+/, 'argoz=<sesión>')
  );
  return `${r.status} ${text.length > 400 ? text.slice(0, 200) + '… ' + createHash('sha256').update(text).digest('hex').slice(0, 16) : text}`;
}

// found: { ruta: { respuesta: [casos] } }. Agrupado así, una diferencia se lee de un vistazo.
const collectInto = found => (path, response, who) => {
  const cases = (found[path] ??= {});
  cases[response] = cases[response] ? cases[response] + ', ' + who : who;
};

async function agency(w, key) {
  for (const site of ['propio', 'ajeno'])
    await w.approved('e1', button('Comprar'), { event: 'add_to_cart', params: { value: { from: 'text' } } }, { site });
  const owner = visitor(w);
  assert.equal((await owner.register('claim', authenticator(), { key, name: 'Ana' })).status, 200);
  const client = (await owner.call('team/client', { name: 'Norte' })).body.id;
  await owner.call('team/site', { site: 'propio', name: 'Propio', client });
  const join = async (name, role) => {
    const v = visitor(w),
      { body } = await owner.call('team/invite', { name, role, scopes: ['c:' + client] });
    await v.register('invite', authenticator(), { key: body.link.split('#invitacion=')[1] });
    return v;
  };
  return { nadie: visitor(w), lector: await join('Leo', 'viewer'), editor: await join('Eva', 'editor'), propietario: owner };
}

const send = (w, base, path, method, headers, body) =>
  w.mf.dispatchFetch(base + path, {
    method,
    headers,
    redirect: 'manual',
    ...(['GET', 'HEAD', 'OPTIONS'].includes(method) ? {} : { body })
  });

// Lo que solo lee se pide a la vez; lo que escribe espera a que termine lo anterior. Se anota siempre en el mismo orden.
function asker(w, add) {
  let waiting = [];
  const flush = async () => {
    for (const [path, answer, who] of waiting) add(path, await answer, who);
    waiting = [];
  };
  const ask = async (path, who, method, headers, { query = '', body = '{}', base = ORIGIN } = {}) => {
    if (['POST', 'PUT'].includes(method) || waiting.length > 30) await flush();
    waiting.push([path, send(w, base, path + query, method, headers, body).then(outcome), who]);
    if (['POST', 'PUT'].includes(method)) await flush();
  };
  return { ask, flush };
}

async function withOwner(add) {
  // Con propietario: cada ruta, cada método, cada persona, en un sitio suyo, en uno ajeno y en uno que no existe.
  const key = (Date.now() + 3600e3).toString(36) + '.enlace-de-prueba-largo';
  const w = await worker({ bindings: { SETUP_KEY: key }, ai: () => ({}) });
  try {
    const people = await agency(w, key),
      { ask, flush } = asker(w, add);
    // Salir cierra la sesión con la que se prueba: va al final. Crear códigos no cambia lo que responde lo demás.
    const paths = [...API.filter(p => p !== '/api/auth/logout'), ...ODD, '/api/auth/logout'];
    for (const path of paths)
      for (const method of METHODS)
        for (const [name, v] of Object.entries(people)) {
          if (ODD.includes(path) && !['nadie', 'propietario'].includes(name)) continue;
          const from = { 'sec-fetch-site': 'same-origin', 'cookie': v.cookie };
          const sited = path.startsWith('/api/') && !/^\/api\/(auth|team|ping)/.test(path);
          for (const site of sited ? ['propio', 'ajeno', 'inventado', 'no válido'] : ['']) {
            const q = site && '?site=' + encodeURIComponent(site);
            if (path === '/api/auth/logout' && method === 'POST') continue;
            await ask(path, [method, name, site].filter(Boolean).join(' '), method, from, { query: q });
          }
          if (['POST', 'PUT'].includes(method) && name !== 'lector' && path !== '/api/auth/logout') {
            const q = sited ? '?site=propio' : '';
            // Un cuerpo enorme solo se envía a quien lo lee: los demás responden sin esperarlo y cortan la conexión.
            const reads = method === 'POST' && spec.paths[path]?.post && /^\/api\/(auth|team)/.test(path);
            for (const kind of ['roto', 'lista', ...(reads ? ['grande'] : [])])
              await ask(path, `${method} ${name} ${kind}`, method, from, { query: q, body: BODIES[kind] });
            // La misma petición enviada desde otra página.
            for (const other of [
              { 'sec-fetch-site': 'cross-site' },
              { 'sec-fetch-site': 'same-site' },
              { origin: 'https://otra.test' },
              {}
            ])
              await ask(
                path,
                `${method} ${name} desde ${Object.values(other)[0] || 'consola'}`,
                method,
                { cookie: v.cookie, ...other },
                { query: q }
              );
          }
        }
    // La clave de la instalación ya no abre nada.
    for (const path of API) await ask(path, 'GET con la clave', 'GET', { 'x-admin-token': TOKEN }, { query: '?site=propio' });
    // Rutas que llama el script del sitio.
    for (const path of [
      '/collect',
      '/report',
      '/capture',
      '/recipes',
      '/recipes?site=propio',
      '/recipes?site=propio&preview=1',
      '/recipes?site=%27'
    ])
      for (const method of METHODS) {
        await ask(path, method, method, {});
        if (method === 'POST')
          for (const [kind, body] of Object.entries({ ...BODIES, ...(path.startsWith('/recipes') ? {} : { enorme: 'x'.repeat(1100000) }) }))
            await ask(path, `${method} ${kind}`, method, { origin: 'https://tienda.test' }, { body });
      }
    for (const [name, v] of Object.entries(people))
      await ask('/api/auth/logout', `POST ${name}`, 'POST', { 'sec-fetch-site': 'same-origin', 'cookie': v.cookie });
    await flush();
  } finally {
    await w.stop();
  }
}

// Sin propietario todavía: con la clave, con otra y sin ella; en local y fuera.
async function withoutOwner(add, name, bindings) {
  const w = await worker({ bindings, ai: () => ({}) });
  const { ask, flush } = asker(w, add);
  try {
    for (const base of [ORIGIN, 'https://argoz.example.com'])
      for (const path of [...API, ...ODD])
        for (const method of ['GET', 'POST', 'PUT'])
          for (const [who, headers] of [
            ['nadie', {}],
            ['clave', { 'x-admin-token': TOKEN }],
            ['otra clave', { 'x-admin-token': 'x' }],
            ['otra página', { 'x-admin-token': TOKEN, 'sec-fetch-site': 'cross-site', 'origin': 'https://otra.test' }]
          ])
            await ask(path, `${method} ${name} ${new URL(base).hostname} ${who}`, method, headers, { base });
    await flush();
  } finally {
    await w.stop();
  }
}

test('cada ruta responde lo de siempre, con cada método y a cada persona', async () => {
  // Cada instalación, por su cuenta y a la vez. Se juntan siempre en el mismo orden.
  const parts = [
    ['con propietario', withOwner],
    ['sin propietario', add => withoutOwner(add, 'con ADMIN_TOKEN', {})],
    ['sin ADMIN_TOKEN', add => withoutOwner(add, 'sin ADMIN_TOKEN', { ADMIN_TOKEN: '' })]
  ];
  const found = Object.fromEntries(
    await Promise.all(
      parts.map(async ([name, observe]) => {
        const seen = {};
        await observe(collectInto(seen));
        return [name, seen];
      })
    )
  );
  if (process.env.CONTRACT_WRITE) {
    await mkdir(new URL('./fixtures/', import.meta.url), { recursive: true });
    await writeFile(FILE, JSON.stringify(found, null, 1) + '\n');
  }
  const expected = JSON.parse(await readFile(FILE, 'utf8'));
  assert.deepEqual(Object.keys(found), Object.keys(expected));
  for (const [part, paths] of Object.entries(expected)) {
    assert.deepEqual(Object.keys(found[part]), Object.keys(paths), part);
    for (const path of Object.keys(paths)) assert.deepEqual(found[part][path], paths[path], `${part}: ${path}`);
  }
});
