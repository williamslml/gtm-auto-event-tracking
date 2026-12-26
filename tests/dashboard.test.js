// El dashboard en modo demo (/dashboard?demo=1), en un navegador real: qué se ve en cada vista y qué hace cada control.
// Fija el comportamiento del dashboard: estas pruebas deben pasar igual antes y después de cualquier cambio de estructura.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { close } from './helpers/browser.js';
import { demo, go, visibleText } from './helpers/dashboard.js';

after(close);

// Las vistas del menú, con su título y un texto que solo aparece en ellas.
const VIEWS = [
  ['events', 'Eventos', 'Pendientes'],
  ['docs', 'Catálogo', 'Historial'],
  ['pages', 'Páginas', 'Medir'],
  ['catalog', 'Knowledge', 'En uso'],
  ['settings', 'Ajustes', 'Instalación']
];

// Huella del texto visible de cada vista, por sitio de la demo, en el orden de VIEWS.
// Depende de public/demo-data.json y de la hora fija de la prueba: si los datos de ejemplo se regeneran
// (`npm run demo:snapshot`) o cambia a propósito lo que se ve en una vista, sus huellas se actualizan en ese mismo cambio.
const SNAPSHOT = {
  'blog-test': ['888ffa3fa124', 'f672391348f4', '5a759679e25d', '1b55cd8312f2', '1cc2e1b12b58'],
  'tienda-test': ['a116229bb142', '5fba6e0c7470', '30c01f123006', '45964987cfad', 'ac0e668df422'],
  'landing-test': ['c26a8bcdcc38', 'c846a224529c', '577452faca78', '392c144a70aa', '71717a9e907f'],
  'inmo-test': ['36fc936e61d4', 'e496a89335f6', '96f21da6ad2d', '0cd190a746db', '9c5552991325'],
  'tienda2-test': ['7dae73973b2b', '317ed6646c3c', 'f3f5ad67286a', '0718d12706b4', '73af9bad355e'],
  'saas-test': ['5a9eb5911583', '6eff9c977ba2', '53368085553f', '3d45684ee345', 'f057378c2a5b'],
  'reservas-test': ['313ef4987467', '1b344a3e41b3', '6b41f67fd0fd', 'f66c165476c0', '1e35769b14a2']
};

const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 12);

// Cambia de sitio con el desplegable del menú y espera a que se pinten sus datos.
async function pickSite(pg, site) {
  await pg.selectOption('#siteSel', site);
  await pg.waitForFunction(s => document.getElementById('crumbSite').textContent === s, site);
}

// Abre una vista y espera a lo que carga después de pintarse (el historial del catálogo).
async function show(pg, view) {
  await go(pg, view);
  if (view === 'docs') {
    await pg.waitForFunction(() => !document.getElementById('chg').textContent.includes('Cargando'));
  }
}

// Pulsa «Ver en el sitio» de la ubicación con esa huella y devuelve la dirección que se abre, sin salir a la red.
async function seen(pg, pick) {
  await pg.context().route('https://www.ejemplo.com/**', route => route.fulfill({ contentType: 'text/html', body: 'sitio' }));
  const fp = await pg.evaluate(isRoute => items.find(i => i.ctx && (i.ctx.tag === 'route') === isRoute).fp, pick === 'página');
  const [popup] = await Promise.all([pg.waitForEvent('popup'), pg.evaluate(f => openSite(f), fp)]);
  await popup.waitForURL('https://www.ejemplo.com/**');
  const url = new URL(popup.url());
  await popup.close();
  return { fp, q: url.searchParams };
}

test('«Ver en el sitio» abre la página con el elemento marcado y el panel de depuración', async () => {
  await demo(async pg => {
    const el = await seen(pg, 'elemento');
    assert.equal(el.q.get('argoz_find'), el.fp);
    assert.equal(el.q.get('argoz_debug'), '1');
    const route = await seen(pg, 'página');
    assert.equal(route.q.get('argoz_find'), null);
    assert.equal(route.q.get('argoz_debug'), '1');
  });
});

test('en Ajustes se activa el aviso por webhook, se prueba y se quita; la dirección no se queda a la vista', async () => {
  await demo(
    async pg => {
      await pg.click('button[onclick^="saveHook($"]');
      await pg.locator('#toast.on', { hasText: 'Pega la dirección' }).waitFor();
      await pg.fill('#hook', 'https://hooks.slack.com/services/T0/B0/secreto');
      await pg.click('button[onclick^="saveHook($"]');
      await pg.locator('#content', { hasText: 'Avisa en hooks.slack.com' }).waitFor();
      assert.ok(!(await pg.content()).includes('secreto'));
      await pg.click('button[onclick="testHook()"]');
      await pg.locator('#toast.on', { hasText: 'Mensaje enviado' }).waitFor();
      await pg.click('button[onclick="saveHook(\'\')"]');
      await pg.waitForSelector('#hook');
    },
    { rest: '#settings' }
  );
});

test('en Ajustes se añade otro proveedor de IA, se elige modelo y orden, y se quita; ChatGPT sigue conectado', async () => {
  await demo(
    async pg => {
      const dialogs = [];
      pg.on('dialog', d => (dialogs.push(d.message()), d.accept()));
      const names = await pg.locator('#aiProv option').allTextContents();
      for (const n of ['Claude (Anthropic)', 'OpenAI', 'Gemini (Google)', 'OpenRouter', 'Mistral', 'DeepSeek', 'Groq', 'Grok (xAI)'])
        assert.ok(names.includes(n), n);
      await pg.selectOption('#aiProv', 'custom');
      assert.equal(await pg.locator('#aiUrl').count(), 1);
      await pg.selectOption('#aiProv', 'anthropic');
      assert.equal(await pg.locator('#aiUrl').count(), 0);
      assert.equal(await pg.getAttribute('#aiKey', 'type'), 'password');
      await pg.fill('#aiKey', 'clave-secreta-123');
      await pg.click('button[onclick="aiKeySave()"]');
      await pg.fill('#aiModel', 'modelo-de-ejemplo');
      assert.ok(!(await pg.content()).includes('clave-secreta-123'));
      await pg.click('button[onclick^="aiSave({ model"]');
      await pg.locator('#toast.on', { hasText: 'Modelo guardado' }).waitFor();
      assert.equal(await pg.textContent('#aiName'), 'ChatGPT', 'ChatGPT va primero');
      await pg.selectOption('#aiFirst', 'key');
      await pg.locator('#aiName', { hasText: 'Claude (Anthropic)' }).waitFor();
      assert.equal(await pg.textContent('#aiTxt'), 'modelo-de-ejemplo');
      await pg.click('button[onclick="aiOff()"]');
      await pg.locator('#aiName', { hasText: 'ChatGPT' }).waitFor();
      await pg.waitForSelector('#aiProv');
      assert.deepEqual(dialogs, ['¿Quitar la clave de Claude (Anthropic)?']);
      assert.equal(await pg.locator('button[onclick="cgOff()"]').count(), 1, 'ChatGPT sigue conectado');
    },
    { rest: '#settings' }
  );
});

const toast = pg => pg.locator('#toast.on');

test('cada vista del menú se pinta con su título y su contenido, sin errores', async () => {
  await demo(async pg => {
    const labels = await pg.locator('#nav button .lb').allTextContents();
    assert.deepEqual(
      labels,
      VIEWS.map(v => v[1])
    );
    for (const [view, title, fragment] of VIEWS) {
      await show(pg, view);
      assert.equal(await pg.textContent('#title'), title);
      assert.equal(await pg.locator('#nav button.on .lb').textContent(), title);
      assert.equal(new URL(pg.url()).hash, '#' + view);
      const content = await pg.innerText('#content');
      assert.ok(content.trim().length > 20, `${view}: la vista tiene contenido`);
      assert.ok(content.includes(fragment), `${view}: aparece «${fragment}»`);
    }
  });
});

test('el texto visible de cada vista, en cada sitio de la demo, es el fijado', async () => {
  await demo(async pg => {
    const sites = await pg.locator('#siteSel option').allTextContents();
    assert.deepEqual(sites, Object.keys(SNAPSHOT));
    const seen = {};
    for (const site of sites) {
      await pickSite(pg, site);
      seen[site] = [];
      for (const [view] of VIEWS) {
        await show(pg, view);
        seen[site].push(hash(await visibleText(pg)));
      }
    }
    assert.deepEqual(seen, SNAPSHOT);
  });
});

test('el texto de la primera pantalla contiene lo que una persona espera leer', async () => {
  await demo(async pg => {
    const text = await visibleText(pg);
    const expected = [
      'argoz Eventos 3 Catálogo Páginas Knowledge Ajustes',
      'ChatGPT Conectado · GPT-6-Luna',
      'Demo · sin guardar Salir',
      'blog-test / Eventos Aprobar todos',
      'Pendientes 3 Activos 4 Descartados 4',
      '2 eventos con problemas Ver',
      'scroll 4 ubicaciones · /blog/guia-pilates Por decidir',
      'Estado Activo · 3 ubicaciones nuevas por revisar',
      'Lectura de la página · 25 % · Pendiente'
    ];
    for (const fragment of expected) {
      assert.ok(text.includes(fragment), `falta «${fragment}» en: ${text.slice(0, 600)}`);
    }
    // Lo que el CSS oculta en escritorio no cuenta como visible.
    assert.ok(!text.includes('← Eventos'));
  });
});

test('elegir un evento de la lista muestra su detalle', async () => {
  await demo(async pg => {
    const rows = pg.locator('.it');
    assert.equal(await rows.count(), 3);
    assert.equal(await pg.locator('.it.on .it-t').textContent(), 'scroll');
    assert.equal(await pg.textContent('#det h2'), 'scroll');

    await rows.nth(2).click();
    assert.equal(await pg.locator('.it.on').count(), 1);
    assert.equal(await pg.locator('.it.on .it-t').textContent(), 'generate_lead');
    assert.equal(await pg.textContent('#det h2'), 'generate_lead');
    assert.equal(await pg.locator('#det .loc').count(), 1);

    await rows.nth(1).click();
    assert.equal(await pg.textContent('#det h2'), 'media_play');
    assert.equal(await pg.locator('#det .loc').count(), 4);
  });
});

test('el detalle cambia entre los parámetros y el dataLayer', async () => {
  await demo(
    async pg => {
      assert.equal(await pg.locator('#det .kv3').count(), 1);
      assert.equal(await pg.locator('#det pre.dlj').count(), 0);

      await pg.click('#det .tabs2 button:has-text("dataLayer")');
      const json = JSON.parse(await pg.textContent('#det pre.dlj'));
      assert.equal(json.event_name, 'scroll');
      assert.equal(await pg.locator('#det .kv3').count(), 0);

      await pg.click('#det .tabs2 button:has-text("Parámetros")');
      assert.equal(await pg.locator('#det .kv3').count(), 1);
    },
    { rest: '&site=blog-test' }
  );
});

test('las pestañas de Eventos muestran tantos eventos como dice su contador', async () => {
  await demo(async pg => {
    for (const [label, count] of [
      ['Activos', 4],
      ['Descartados', 4],
      ['Pendientes', 3]
    ]) {
      const tab = pg.locator('.ltabs button', { hasText: label });
      await tab.click();
      assert.equal(await pg.locator('.ltabs button.on .cnt').textContent(), String(count));
      assert.equal(await pg.locator('.it').count(), count, label);
    }
  });
});

test('las flechas del teclado recorren la lista de eventos', async () => {
  await demo(async pg => {
    await pg.keyboard.press('ArrowDown');
    assert.equal(await pg.locator('.it.on .it-t').textContent(), 'media_play');
    assert.equal(await pg.textContent('#det h2'), 'media_play');
    await pg.keyboard.press('ArrowUp');
    assert.equal(await pg.locator('.it.on .it-t').textContent(), 'scroll');
  });
});

test('aprobar una ubicación la saca de las pendientes y avisa', async () => {
  await demo(async pg => {
    await pg.locator('.it').nth(1).click();
    assert.equal(await pg.locator('#det .loc-s:has-text("Pendiente")').count(), 3);
    await pg.locator('#det .loc-a button:has-text("Aprobar")').first().click();
    await toast(pg).waitFor();
    assert.equal(await toast(pg).textContent(), 'Evento aprobado');
    const pendingLeft = () => [...document.querySelectorAll('#det .loc-s')].filter(el => el.textContent.includes('Pendiente')).length === 2;
    await pg.waitForFunction(pendingLeft);
    assert.equal(await pg.locator('#det .loc').count(), 4);
  });
});

test('«Aprobar todos» pide confirmación y, al aceptar, aprueba los eventos listos', async () => {
  await demo(async pg => {
    await pg.click('#barActs button:has-text("Aprobar todos")');
    const box = pg.locator('.modal .box');
    assert.match(await box.locator('h3').textContent(), /^Aprobar \d+ eventos?$/);

    await box.locator('button[data-x]').click();
    assert.equal(await pg.locator('.modal').count(), 0);

    await pg.click('#barActs button:has-text("Aprobar todos")');
    await pg.click('.modal button[data-ok]');
    await toast(pg).waitFor();
    assert.match(await toast(pg).textContent(), /^\d+ eventos? aprobados?$/);
  });
});

test('cambiar de sitio carga sus datos y lo recuerda en la dirección', async () => {
  await demo(async pg => {
    assert.equal(await pg.textContent('#crumbSite'), 'blog-test');
    await pickSite(pg, 'tienda-test');

    const url = new URL(pg.url());
    assert.equal(url.searchParams.get('site'), 'tienda-test');
    assert.ok(url.searchParams.has('demo'));
    assert.equal(await pg.inputValue('#siteSel'), 'tienda-test');
    assert.equal(await pg.inputValue('#crumbSel'), 'tienda-test');
    assert.equal(await pg.evaluate(() => localStorage.getItem('argoz_site')), 'tienda-test');
    assert.equal(await pg.locator('.it').count(), 4);
    assert.equal(await pg.locator('.it.on .it-t').textContent(), 'add_to_cart');
    assert.equal(await pg.textContent('#det h2'), 'add_to_cart');

    await show(pg, 'pages');
    assert.ok((await pg.innerText('#content')).includes('/tienda/checkout'));
  });
});

test('la dirección abre directamente el sitio y la vista que indica', async () => {
  await demo(
    async pg => {
      assert.equal(await pg.textContent('#crumbSite'), 'tienda-test');
      assert.equal(await pg.textContent('#title'), 'Ajustes');
      assert.ok((await pg.innerText('#content')).includes('data-site="tienda-test"'));
    },
    { rest: '&site=tienda-test#settings' }
  );
});

test('en Knowledge, las pestañas y el buscador filtran los eventos del catálogo', async () => {
  await demo(async pg => {
    await show(pg, 'catalog');
    const used = Number(await pg.locator('.ltabs button.on .cnt').textContent());
    assert.equal(await pg.locator('.cat-ev').count(), used);

    await pg.click('.ltabs button:has-text("Todos")');
    assert.equal(await pg.locator('.cat-ev').count(), 56);

    await pg.fill('.search input', 'purchase');
    assert.deepEqual(await pg.locator('.cat-ev b.evn').allTextContents(), ['purchase']);

    await pg.fill('.search input', 'no existe');
    assert.equal(await pg.locator('.cat-ev').count(), 0);
    assert.ok((await pg.innerText('#catList')).includes('Sin resultados'));
  });
});

test('en Páginas, dejar de medir una página se guarda y sigue marcado', async () => {
  await demo(async pg => {
    await show(pg, 'pages');
    const first = pg.locator('#content tbody tr').first().locator('input[type=checkbox]');
    assert.equal(await first.isChecked(), true);
    await first.evaluate(el => el.click());
    await toast(pg).waitFor();
    assert.equal(await toast(pg).textContent(), 'Ajuste guardado');
    assert.equal(await first.isChecked(), false);
  });
});

test('en Ajustes, la instalación cambia entre Google Tag Manager y Código', async () => {
  await demo(async pg => {
    await show(pg, 'settings');
    assert.ok((await pg.innerText('#content')).includes('HTML personalizado'));
    await pg.click('.tabs2 button:has-text("Código")');
    const text = await pg.innerText('#content');
    assert.ok(text.includes('en todas las páginas'));
    assert.ok(!text.includes('HTML personalizado'));
  });
});

test('pasar el ratón por una ayuda muestra su explicación', async () => {
  await demo(async pg => {
    await show(pg, 'pages');
    assert.equal(await pg.locator('#tipbox.on').count(), 0);
    await pg.hover('.head .tip');
    await pg.locator('#tipbox.on').waitFor();
    assert.equal(await pg.textContent('#tipbox'), 'Todas se miden por defecto. Desactiva las que no quieras medir.');
    assert.equal(await pg.locator('#tipbox').evaluate(el => getComputedStyle(el).position), 'fixed');
  });
});

test('en un móvil, el menú pasa a la barra inferior y el detalle se abre y se cierra', async () => {
  await demo(
    async pg => {
      assert.equal(await pg.locator('#nav').isVisible(), false);
      assert.equal(await pg.locator('#tabbar').isVisible(), true);
      assert.equal(await pg.locator('#det').isVisible(), false);

      await pg.locator('.it').nth(1).click();
      assert.equal(await pg.locator('#det').isVisible(), true);
      assert.equal(await pg.textContent('#det h2'), 'media_play');

      await pg.click('#det button.back');
      assert.equal(await pg.locator('#det').isVisible(), false);

      await pg.click(`#tabbar button[onclick="go('pages')"]`);
      assert.equal(await pg.textContent('#title'), 'Páginas');
      assert.equal(await pg.locator('#tabbar button.on').getAttribute('aria-current'), 'page');
    },
    { viewport: { width: 390, height: 800 } }
  );
});

test('el dashboard carga sus estilos y su código de archivos propios, en el orden de siempre', async () => {
  const html = await readFile(new URL('../public/dashboard.html', import.meta.url), 'utf8');
  assert.ok(!html.includes('<style'), 'sin estilos dentro del HTML');
  assert.deepEqual(html.match(/<script[^>]*>/g), ['<script src="/dashboard.js">'], 'un solo script, clásico y al final');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(head.includes('<link rel="stylesheet" href="/dashboard.css">'), 'los estilos se cargan en la cabecera');
  assert.ok(html.indexOf('id="toast"') < html.indexOf('<script src="/dashboard.js">'), 'el código se carga después del marcado');

  await demo(async (pg, { requests }) => {
    const origin = new URL(pg.url()).origin;
    const css = await pg.request.get(origin + '/dashboard.css');
    assert.equal(css.status(), 200);
    assert.match(css.headers()['content-type'], /^text\/css/);
    const js = await pg.request.get(origin + '/dashboard.js');
    assert.equal(js.status(), 200);
    assert.match(js.headers()['content-type'], /^text\/javascript/);

    // El código del dashboard es quien pide los datos de ejemplo: va antes que dashboard-demo.js.
    const own = requests.filter(path => path.startsWith('/dashboard'));
    assert.deepEqual(own, ['/dashboard', '/dashboard.css', '/dashboard.js', '/dashboard-demo.js']);

    // Los estilos se aplican y las funciones siguen siendo globales, como esperan los manejadores en línea.
    assert.equal(await pg.locator('.app').evaluate(el => getComputedStyle(el).display), 'grid');
    assert.equal(
      await pg.evaluate(() => typeof window.go + ' ' + typeof window.setSite + ' ' + typeof window.pick),
      'function function function'
    );
  });
});
