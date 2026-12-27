// El dashboard en modo demo (/dashboard?demo=1), en un navegador real: qué se ve en cada vista y qué hace cada control.
// Fija el comportamiento del dashboard: estas pruebas deben pasar igual antes y después de cualquier cambio de estructura.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Response } from 'miniflare';
import { close } from './helpers/browser.js';
import { dashboard, demo, go, open, refused, visibleText } from './helpers/dashboard.js';
import { button, worker } from './helpers/worker.js';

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
  'blog-test': ['888ffa3fa124', 'f672391348f4', '5a759679e25d', '1b55cd8312f2', '886b4cabd046'],
  'tienda-test': ['a116229bb142', '5fba6e0c7470', '30c01f123006', '45964987cfad', '5bf030d3eccf'],
  'landing-test': ['c26a8bcdcc38', 'c846a224529c', '577452faca78', '392c144a70aa', '63a378b4cf6c'],
  'inmo-test': ['36fc936e61d4', 'e496a89335f6', '96f21da6ad2d', '0cd190a746db', '0be14446d2da'],
  'tienda2-test': ['7dae73973b2b', '317ed6646c3c', 'f3f5ad67286a', '0718d12706b4', '40225ad57b65'],
  'saas-test': ['5a9eb5911583', '6eff9c977ba2', '53368085553f', '3d45684ee345', 'e87f18417292'],
  'reservas-test': ['313ef4987467', '1b344a3e41b3', '6b41f67fd0fd', 'f66c165476c0', 'b81660617a61']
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

// Pulsa «Ver» en una ubicación de ese tipo y devuelve la dirección que se abre, sin salir a la red.
async function seen(pg, pick) {
  await pg.context().route('https://www.ejemplo.com/**', route => route.fulfill({ contentType: 'text/html', body: 'sitio' }));
  const { sites } = JSON.parse(await readFile(new URL('../public/demo-data.json', import.meta.url), 'utf8'));
  const [site, found] = Object.entries(sites)
    .flatMap(([id, s]) => s.elements.map(i => [id, i]))
    .find(([id, i]) => {
      const same = sites[id].elements.filter(x => x.event === i.event);
      return i.event && i.status === 'proposed' && same.every(x => (x.ctx.tag === 'route') === (pick === 'página'));
    });
  await pickSite(pg, site);
  const row = pg.locator('.it', { has: pg.locator(`.it-t:text-is("${found.event}")`) }).first();
  for (const tab of ['Pendientes', 'Activos']) {
    await pg.locator('.ltabs button', { hasText: tab }).click();
    if (await row.count()) break;
  }
  await row.click();
  const [popup] = await Promise.all([pg.waitForEvent('popup'), pg.locator('#det').getByRole('button', { name: /^Ver/ }).first().click()]);
  await popup.waitForURL('https://www.ejemplo.com/**');
  const url = new URL(popup.url());
  await popup.close();
  const fps = sites[site].elements.filter(i => i.event === found.event).map(i => i.fp);
  return { fps, q: url.searchParams };
}

test('«Ver en el sitio» abre la página con el elemento marcado y el panel de depuración', async () => {
  await demo(async pg => {
    const el = await seen(pg, 'elemento');
    assert.ok(el.fps.includes(el.q.get('argoz_find')));
    assert.equal(el.q.get('argoz_debug'), '1');
    const route = await seen(pg, 'página');
    assert.equal(route.q.get('argoz_find'), null);
    assert.equal(route.q.get('argoz_debug'), '1');
  });
});

test('«Ver en el sitio» no sale del sitio aunque la ruta recibida lo intente', async () => {
  const w = await worker();
  try {
    for (const [i, example] of ['@mala.test/', '.mala.test/', ':444/', '/'].entries()) {
      await w.approved('v' + i, button('Botón ' + i), { event: 'evento_' + i }, { status: 'proposed' });
      const ctx = { ...button('Botón ' + i), example, path: example };
      await w.db
        .prepare('update elements set ctx=? where fp=?')
        .bind(JSON.stringify(ctx), 'v' + i)
        .run();
    }
    await w.collect({ items: [{ fp: 'v3', ctx: button('Botón 3') }] }, { origin: 'https://tienda.test' });
    await dashboard(w, async pg => {
      await pg.evaluate(() => {
        window.opened = 0;
        window.open = () => (window.opened++, null);
      });
      for (const [name, expected] of [
        ['evento_0', 0],
        ['evento_1', 0],
        ['evento_2', 0],
        ['evento_3', 1]
      ]) {
        await pg.locator('.it', { hasText: name }).click();
        await pg.locator('#det').getByRole('button', { name: /^Ver/ }).first().click();
        assert.equal(await pg.evaluate(() => window.opened > 0), expected > 0, name);
      }
    });
  } finally {
    await w.stop();
  }
});

test('en Ajustes se activa el aviso por webhook, se prueba y se quita; la dirección no se queda a la vista', async () => {
  await demo(
    async pg => {
      await pg.click('#hookCard button:text-is("Guardar")');
      await pg.locator('#toast.on', { hasText: 'Pegue la dirección' }).waitFor();
      await pg.fill('#hook', 'https://hooks.slack.com/services/T0/B0/secreto');
      await pg.click('#hookCard button:text-is("Guardar")');
      await pg.locator('#content', { hasText: 'Avisa en hooks.slack.com' }).waitFor();
      assert.ok(!(await pg.content()).includes('secreto'));
      await pg.click('#hookCard button:text-is("Enviar prueba")');
      await pg.locator('#toast.on', { hasText: 'Mensaje enviado' }).waitFor();
      await pg.click('#hookCard button:text-is("Quitar")');
      await pg.waitForSelector('#hook');
    },
    { rest: '#settings' }
  );
});

test('«Conecte su IA»: se elige el proveedor, se pega la clave, se prueba sola, se cambia el orden y se quita; ChatGPT sigue conectado', async () => {
  await demo(
    async pg => {
      const dialogs = [];
      pg.on('dialog', d => (dialogs.push(d.message()), d.accept()));
      const names = await pg.locator('.ai-pick b').allTextContents();
      for (const n of ['Claude (Anthropic)', 'OpenAI', 'Gemini (Google)', 'OpenRouter', 'Mistral', 'DeepSeek', 'Groq', 'Grok (xAI)'])
        assert.ok(names.includes(n), n);
      await pg.click('.ai-pick:has-text("Otro compatible")');
      assert.equal(await pg.locator('#aiUrl').count(), 1);
      await pg.click('button:has-text("Elegir otra")');
      await pg.click('.ai-pick:has-text("Claude")');
      assert.equal(await pg.locator('#aiUrl').count(), 0);
      assert.equal(await pg.getAttribute('#aiGet', 'href'), 'https://platform.claude.com/keys/api-keys');
      assert.equal(await pg.getAttribute('#aiKey', 'type'), 'password');
      await pg.click('#aiGo');
      await pg.locator('#aiMsg', { hasText: 'Pegue aquí su clave' }).waitFor();
      await pg.fill('#aiKey', 'clave-secreta-123');
      await pg.press('#aiKey', 'Enter');
      await pg.locator('#aiMsg', { hasText: 'Listo, su IA funciona' }).waitFor();
      assert.match(await pg.textContent('#aiMsg'), /Solicitar presupuesto[\s\S]*generate_lead[\s\S]*ChatGPT sigue respondiendo primero/);
      assert.ok(!(await pg.content()).includes('clave-secreta-123'));
      assert.equal(await pg.textContent('#aiName'), 'ChatGPT', 'ChatGPT va primero');
      await pg.selectOption('#aiFirst', 'key');
      await pg.locator('#aiName', { hasText: 'Claude (Anthropic)' }).waitFor();
      assert.equal(await pg.textContent('#aiTxt'), 'modelo-de-ejemplo');
      await pg.click('.ai-more summary');
      await pg.fill('#aiModel', 'otro-modelo');
      await pg.click('#aiModel + button');
      await pg.locator('#toast.on', { hasText: 'Modelo guardado' }).waitFor();
      await pg.click('#aiCard button:text-is("Quitar")');
      await pg.locator('#aiName', { hasText: 'ChatGPT' }).waitFor();
      await pg.waitForSelector('.ai-pick');
      assert.deepEqual(dialogs, ['¿Quitar la clave de Claude (Anthropic)?']);
      assert.equal(await pg.locator('button:text-is("Desconectar")').count(), 1, 'ChatGPT sigue conectado');
    },
    { rest: '#settings' }
  );
});

test('«Conecte su IA» contra el Worker: dice qué hacer si la clave, el saldo o el modelo fallan, y reconoce de quién es la clave', async () => {
  let accepts = false,
    models = ['claude-opus-5-6'],
    status = 402;
  const w = await worker({
    net: (url, body) => {
      if (!accepts) return new Response('', { status: 401 });
      if (!body) return Response.json({ data: models.map(id => ({ id })) });
      if (status !== 200) return new Response('', { status });
      return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"event":"generate_lead"}' }] });
    }
  });
  try {
    await dashboard(
      w,
      async pg => {
        const says = text => pg.locator('#aiMsg', { hasText: text }).waitFor();
        await go(pg, 'settings');
        assert.equal(await pg.locator('.ai-pick.main', { hasText: 'Usar mi cuenta de ChatGPT' }).count(), 1);
        await pg.click('.ai-pick:has-text("Mistral")');
        await pg.fill('#aiKey', 'sk-ant-secreta-123');
        await pg.click('#aiGo');
        await says('no acepta esta clave. Cópiela otra vez, entera');
        assert.equal(await pg.inputValue('#aiKey'), 'sk-ant-secreta-123', 'se puede corregir sin empezar de nuevo');
        accepts = true;
        await pg.click('#aiGo');
        await says('Su cuenta no tiene saldo');
        assert.match(await pg.textContent('#aiCard'), /Claude \(Anthropic\)/, 'la clave era de Claude, no de Mistral');
        for (const [code, text] of [
          [401, 'La clave ya no funciona'],
          [403, 'tope de gasto'],
          [404, 'Elija otro en Opciones avanzadas'],
          [429, 'llegó a su límite'],
          [500, 'La IA no respondió bien'],
          [200, 'Listo, su IA funciona']
        ]) {
          status = code;
          await pg.click('#aiTry');
          await says(text);
        }
        assert.ok(
          w.net.every(c => c.url.startsWith('https://api.anthropic.com/')),
          'la clave no se envía a otro proveedor'
        );
        // Si la cuenta no ofrece el modelo recomendado, se pide elegir uno.
        models = ['otro'];
        await pg.evaluate(() => (window.confirm = () => true));
        await pg.click('#aiCard button:text-is("Quitar")');
        await pg.click('.ai-pick:has-text("Claude")');
        await pg.fill('#aiKey', 'sk-ant-secreta-123');
        await pg.click('#aiGo');
        await says('Falta elegir un modelo');
        await pg.fill('#aiModel', 'otro');
        await pg.click('#aiModel + button');
        await pg.waitForSelector('#aiTry');
      },
      { allow: /400|502/ }
    );
  } finally {
    await w.stop();
  }
});

test('sin clave, con una equivocada o sin conexión, el dashboard dice qué pasa en lugar de quedarse cargando', async () => {
  for (const [status, message, action] of [
    [503, /Falta activar Argoz[\s\S]*enlace/, /Reintentar/],
    [500, /No se pudo conectar/, /Reintentar/],
    [0, /No se pudo conectar/, /Reintentar/]
  ]) {
    const r = await refused(status);
    assert.match(r.text, message);
    assert.match(r.text, action);
    assert.deepEqual([r.dialogs, r.errors], [[], []], String(status));
  }
});

test('antes de entrar solo se ven el logo y el paso, sin menús, y caben en un móvil', async () => {
  const w = await worker({ bindings: { ADMIN_TOKEN: 'clave-de-prueba' } });
  try {
    for (const viewport of [
      { width: 1440, height: 820 },
      { width: 360, height: 640 }
    ])
      await open(
        w,
        '/dashboard',
        async pg => {
          assert.equal(await pg.locator('.side, .bar, nav').count(), 0);
          const logo = await pg.locator('.logo .brand').boundingBox(),
            title = await pg.getByRole('heading', { level: 1 }).boundingBox();
          assert.ok(logo.x <= 32 && logo.y <= 32, 'el logo va en la esquina');
          assert.ok(title.y - (logo.y + logo.height) >= 48, 'y no toca el título');
          assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no se sale por los lados');
          await pg.locator('#access .btn.primary').scrollIntoViewIfNeeded();
          assert.ok(await pg.locator('#access .btn.primary').isVisible());
        },
        { ready: '#access', viewport }
      );
  } finally {
    await w.stop();
  }
});

test('primeros pasos: se pueden dejar para después y retomar desde Inicio', async () => {
  const w = await worker();
  try {
    await dashboard(w, async pg => {
      const title = text => pg.getByRole('heading', { level: 1, name: text }).waitFor();
      await pg.click('.step .btn:text-is("Conectar")');
      await title('Conexión con proveedor de IA');
      await pg.click('.w-skip');
      await title('Instalación en su sitio web');
      await pg.click('.w-card .btn.primary');
      await pg.click('.step .btn:text-is("Instalar")');
      await title('Instalación en su sitio web');
      await pg.click('.w-card .btn.primary');
      await pg.waitForSelector('.step');
    });
  } finally {
    await w.stop();
  }
});

// Un dispositivo con huella, simulado por el navegador. Solo Chromium lo permite; las reglas del servidor se prueban en auth.test.js.
async function fingerprint(ctx, pg) {
  const cdp = await ctx.newCDPSession(pg);
  await cdp.send('WebAuthn.enable');
  const add = () =>
    cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true
      }
    });
  const { authenticatorId } = await add();
  return { lose: () => cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId }).then(add) };
}
const CHROMIUM = (process.env.BROWSER || 'chromium') === 'chromium';

test(
  'primer inicio: el enlace lleva a su dueño por los cuatro pasos, y después se entra con la huella o con un código',
  { skip: !CHROMIUM },
  async () => {
    const key = (Date.now() + 3600e3).toString(36) + '.enlace-de-prueba',
      w = await worker({
        bindings: { SETUP_KEY: key },
        net: (url, body) =>
          body
            ? !credit
              ? new Response('', { status: 402 })
              : Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"event":"generate_lead"}' }] })
            : Response.json({ data: [{ id: 'claude-opus-5-6' }] })
      });
    let hand,
      credit = false;
    const init = async (ctx, pg) => (hand = await fingerprint(ctx, pg));
    const inside = pg => pg.waitForSelector('#nav button', { state: 'attached' });
    try {
      await open(
        w,
        '/dashboard#activar=' + key,
        async pg => {
          const step = (n, title) =>
            pg
              .locator('#access', { hasText: `Paso ${n} de 4` })
              .getByRole('heading', { level: 1, name: title })
              .waitFor();
          assert.ok(!pg.url().includes('activar'), 'el enlace no queda en la dirección');
          await step(1, 'Bienvenido a Argoz');
          await pg.fill('#accessName', 'Ana');
          await pg.click('#access .btn.primary');
          await step(2, 'Códigos de recuperación');
          const codes = await pg.locator('#accessCodes span').allTextContents();
          assert.equal(codes.length, 10);
          await pg.click('#accessGo');
          // La IA se conecta ahí mismo; si algo falta o falla, lo dice y se puede corregir.
          await step(3, 'Conexión con proveedor de IA');
          assert.equal(await pg.locator('nav').count(), 0, 'sin menús hasta terminar');
          await pg.selectOption('#ai-provider', 'anthropic');
          await pg.click('.w-card .btn.primary');
          await pg.locator('#accessMsg', { hasText: 'ingrese su clave' }).waitFor();
          await pg.fill('#aiKey', 'sk-ant-secreta-123');
          await pg.click('.w-card .btn.primary');
          await pg.locator('#accessMsg', { hasText: 'no tiene saldo' }).waitFor();
          assert.equal(await pg.inputValue('#aiKey'), 'sk-ant-secreta-123', 'lo escrito no se pierde');
          credit = true;
          await pg.click('.w-card .btn.primary');
          // Conectada, avanza sola. Al volver a abrir, sigue en el mismo paso.
          await step(4, 'Instalación en su sitio web');
          await pg.reload();
          await step(4, 'Instalación en su sitio web');
          assert.match(await pg.textContent('.w-copy code'), /<script src="http.*\/argoz\.js" data-site="demo" async><\/script>/);
          // La señal llega con la página abierta: lo dice sola.
          await w.collect({ items: [{ fp: 'e1', ctx: button('Comprar') }] }, { origin: 'https://tienda.example' });
          await pg.locator('.w-status', { hasText: 'Señal recibida de tienda.example' }).waitFor();
          await pg.click('.w-card .btn.primary');
          await inside(pg);
          await pg.reload();
          await inside(pg);
          assert.equal(await pg.locator('.welcome').count(), 0, 'terminado, no vuelve a salir');
          assert.equal(await pg.evaluate(() => document.cookie + localStorage.getItem('argoz_tok')), 'null', 'la página no ve la sesión');
          // Ajustes: sus dispositivos y salir.
          await go(pg, 'settings');
          await pg.waitForSelector('#accessCard .loc');
          assert.match(await pg.innerText('#accessCard'), /Añada otro dispositivo[\s\S]*Le quedan 10 códigos/);
          await pg.click('#accessCard button:text-is("Salir")');
          // La huella vuelve a abrir.
          await pg.click('#access .btn.primary:has-text("Acceder")');
          await inside(pg);
          // Se pierde el dispositivo: la huella ya no sirve y un código registra otro.
          await go(pg, 'settings');
          await pg.click('#accessCard button:text-is("Salir")');
          await pg.waitForSelector('#access');
          await hand.lose();
          await pg.click('.w-skip');
          await pg.fill('#accessCode', 'AAAA-AAAA-AAAA-AAAA');
          await pg.click('#access .btn.primary');
          await pg.waitForFunction(() => document.getElementById('accessMsg').textContent.includes('no es correcto'));
          await pg.fill('#accessCode', codes[3]);
          await pg.click('#access .btn.primary');
          await inside(pg);
          // Abrir el enlace otra vez ya no da nada.
          await pg.evaluate(k => (location.hash = '#activar=' + k), key);
          await pg.click('#access .btn.primary');
          await pg.waitForFunction(() => document.getElementById('accessMsg').textContent.includes('ya no sirve'));
        },
        { ready: '#access', init, allow: /401|402|502/, host: 'localhost' }
      );
    } finally {
      await w.stop();
    }
  }
);

test(
  'equipo: se crea un cliente, se le asigna un proyecto y se invita a alguien, que entra y solo puede mirar lo suyo',
  { skip: !CHROMIUM },
  async () => {
    const w = await worker();
    try {
      for (const site of ['tienda', 'ajeno'])
        await w.approved('e1', button('Comprar'), { event: 'add_to_cart', params: {} }, { site, status: 'proposed' });
      let link;
      await dashboard(
        w,
        async pg => {
          await w.db.prepare("insert into ai_state(k,v) values('auth:origin',?)").bind(new URL(pg.url()).origin).run();
          await go(pg, 'team');
          await pg.click('button:text-is("Nuevo cliente")');
          await pg.fill('.sheet [name=name]', 'Norte <b>SA</b>');
          await pg.click('.sheet .btn.primary');
          await pg.waitForSelector('.team-c h4:text-is("Norte <b>SA</b>")');
          await pg.click('.loc:has-text("tienda") button:text-is("Editar")');
          await pg.fill('.sheet [name=name]', 'Tienda Lima');
          await pg.selectOption('.sheet [name=client]', { label: 'Norte <b>SA</b>' });
          await pg.click('.sheet .btn.primary');
          await pg.waitForSelector('#siteSel optgroup[label="Norte <b>SA</b>"] option:text-is("Tienda Lima")', { state: 'attached' });
          await pg.click('button:text-is("Invitar")');
          await pg.fill('.sheet [name=name]', 'Leo');
          await pg.click('.sheet .btn.primary');
          await pg.waitForFunction(() => document.querySelector('.sheet-msg').textContent.includes('al menos un cliente'));
          await pg.check('.sheet [name=scope][value^="c:"]');
          await pg.click('.sheet .btn.primary');
          link = await pg.locator('#inviteLink').innerText();
          assert.match(link, /^http:\/\/127\.0\.0\.1:\d+\/dashboard#invitacion=[\w-]{43}$/);
          await pg.waitForSelector('.locs:below(h4:text-is("Invitaciones pendientes")) :text-is("Leo")');
        },
        { allow: /400/ }
      );
      await w.db.prepare("delete from ai_state where k='auth:origin'").run();
      await open(
        w,
        '/dashboard' + link.slice(link.indexOf('#')),
        async pg => {
          assert.ok(!pg.url().includes('invitacion'), 'el enlace no queda en la dirección');
          await pg.click('#access .btn.primary');
          await pg.click('#accessGo');
          await pg.waitForSelector('#nav button', { state: 'attached' });
          await pg.waitForFunction(() => document.getElementById('crumbSite').textContent === 'Tienda Lima');
          assert.deepEqual(await pg.locator('#siteSel option').allTextContents(), ['Tienda Lima']);
          assert.doesNotMatch(await pg.innerText('#nav'), /Equipo/);
          await pg.waitForFunction(() => document.querySelector('#det')?.textContent.includes('add_to_cart'));
          assert.equal(await pg.locator('.main button:has-text("Aprobar"), .main button:has-text("Descartar")').count(), 0);
          await go(pg, 'settings');
          await pg.waitForSelector('#accessCard .loc');
          assert.doesNotMatch(await pg.innerText('#content'), /ChatGPT|Conecte su IA/);
          assert.ok(await pg.isDisabled('#dup'));
          await pg.click('#accessCard button:text-is("Salir")');
          await pg.waitForSelector('#access');
        },
        { ready: '#access', init: fingerprint, host: 'localhost' }
      );
    } finally {
      await w.stop();
    }
  }
);

test('se puede instalar como app: icono, ventana propia y botón en Ajustes', async () => {
  const w = await worker();
  try {
    await dashboard(w, async pg => {
      const base = new URL(pg.url()).origin;
      const link = await pg.getAttribute('link[rel=manifest]', 'href');
      const r = await pg.request.get(base + link),
        m = await r.json();
      assert.match(r.headers()['content-type'], /json/);
      assert.deepEqual([m.start_url, m.scope, m.display], ['/dashboard', '/dashboard', 'standalone']);
      for (const { src, sizes } of m.icons) {
        const size = await pg.evaluate(async u => {
          const i = new Image();
          i.src = u;
          await i.decode();
          return i.naturalWidth + 'x' + i.naturalHeight;
        }, src);
        assert.equal(size, sizes, src);
      }
      await go(pg, 'settings');
      await pg.waitForFunction(() => document.getElementById('installCard').textContent.length > 20);
      // El aviso de Chrome y Edge, simulado: el botón muestra su diálogo una sola vez.
      await pg.evaluate(() => {
        window.asked = 0;
        dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => window.asked++ }));
      });
      await pg.click('#installCard button');
      await pg.waitForSelector('#installCard button', { state: 'detached' });
      assert.equal(await pg.evaluate(() => window.asked), 1);
      await pg.evaluate(() => dispatchEvent(new Event('appinstalled')));
      assert.match(await pg.innerText('#installCard'), /ábrala desde su icono/);
    });
  } finally {
    await w.stop();
  }
});

test('si la sesión termina con el dashboard abierto, se pide entrar', async () => {
  const w = await worker();
  try {
    await dashboard(
      w,
      async pg => {
        await pg.waitForSelector('#content[aria-busy=false]');
        await w.db.prepare('delete from sessions').run();
        await pg.click('#nav button[data-view=settings]'); // pide sus dispositivos: el servidor ya no la reconoce
        await pg.waitForSelector('#access');
        assert.match(await pg.innerText('#access'), /Acceso a Argoz/);
      },
      { allow: /401/ }
    );
  } finally {
    await w.stop();
  }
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
    assert.equal(await pg.textContent('#tipbox'), 'Todas se miden por defecto. Desactive las que no quiera medir.');
    assert.equal(await pg.locator('#tipbox').evaluate(el => getComputedStyle(el).position), 'fixed');
    // Se puede llevar el puntero hasta ella sin que desaparezca.
    const at = await pg.locator('#tipbox').boundingBox();
    await pg.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 8 });
    assert.equal(await pg.locator('#tipbox.on').count(), 1);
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

      await pg.click('#tabbar button[data-view=pages]');
      assert.equal(await pg.textContent('#title'), 'Páginas');
      assert.equal(await pg.locator('#tabbar button.on').getAttribute('aria-current'), 'page');
    },
    { viewport: { width: 390, height: 800 } }
  );
});

test('el dashboard carga sus estilos y su código de archivos propios; la demo, el acceso y el equipo, solo si hacen falta', async () => {
  const html = await readFile(new URL('../public/dashboard.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<style|\sstyle=|\son\w+=/, 'sin estilos ni código dentro del HTML');
  assert.deepEqual(html.match(/<script[^>]*>/g), ['<script type="module" src="/dashboard.js">'], 'un solo script, que espera al marcado');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(head.includes('<link rel="stylesheet" href="/dashboard.css">'), 'los estilos se cargan en la cabecera');

  await demo(async (pg, { requests }) => {
    const origin = new URL(pg.url()).origin;
    const css = await pg.request.get(origin + '/dashboard.css');
    assert.equal(css.status(), 200);
    assert.match(css.headers()['content-type'], /^text\/css/);
    const js = await pg.request.get(origin + '/dashboard.js');
    assert.equal(js.status(), 200);
    assert.match(js.headers()['content-type'], /^text\/javascript/);

    const own = requests.filter(path => path.startsWith('/dashboard'));
    assert.deepEqual(own.toSorted(), ['/dashboard', '/dashboard.css', '/dashboard.js']);
    const later = name => requests.some(path => path.startsWith('/app/' + name));
    assert.deepEqual(['demo', 'Entry', 'TeamView'].map(later), [true, false, false]);

    assert.equal(await pg.locator('.app').evaluate(el => getComputedStyle(el).display), 'grid');
  });
});

test('la política de seguridad bloquea cualquier código que no sea del dashboard', async () => {
  const run = 'window.xss = 1';
  await demo(
    async pg => {
      // En temporizadores: lo que la prueba ejecuta directamente no pasa por la política.
      await pg.evaluate(code => {
        window.stopped = [];
        const add = (tag, props) => document.body.appendChild(Object.assign(document.createElement(tag), props));
        const attempts = {
          inline: () => add('script', { textContent: code }),
          remote: () => add('script', { src: 'https://mala.test/x.js', onerror: () => window.stopped.push('remote') }),
          image: () => add('div', { innerHTML: `<img src="data:," onerror="${code}">` }),
          button: () => add('div', { innerHTML: `<button onclick="${code}">x</button>` }).firstChild.click(),
          eval: () => new Function(code)(),
          send: () => fetch('https://mala.test/').catch(() => window.stopped.push('send'))
        };
        for (const [name, attempt] of Object.entries(attempts))
          setTimeout(() => {
            try {
              attempt();
            } catch (e) {
              window.stopped.push(name);
            }
          });
      }, run);
      await pg.waitForFunction(() => ['remote', 'eval', 'send'].every(x => window.stopped.includes(x)));
      assert.equal(await pg.evaluate(() => window.xss), undefined);
      const policy = (await pg.request.get(pg.url())).headers()['content-security-policy'];
      assert.match(policy, /^default-src 'none'; script-src 'self';/);
      assert.doesNotMatch(policy, /unsafe|\*/);
    },
    { allow: /Content.Security.Policy|Refused to|blocked|violates/i }
  );
});
