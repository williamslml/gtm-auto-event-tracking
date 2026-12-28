// Lo que el dashboard no puede hacer mal: guardar en otro sitio, decir que guardó sin guardar, perder lo escrito o dejar de abrirse
// por un dato dañado. Contra el Worker real; los controles se buscan por lo que se lee en ellos.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { close } from './helpers/browser.js';
import { dashboard, demo } from './helpers/dashboard.js';
import { button, route, worker } from './helpers/worker.js';

after(close);
const toast = (pg, hasText) => pg.locator('#toast.on', { hasText });
const menu = (pg, name) => pg.locator('#nav').getByRole('button', { name }).click();
const item = (pg, name) => pg.locator('.it', { hasText: name });
const press = (pg, name, scope = '#det') => pg.locator(scope).getByRole('button', { name, exact: true }).first().click();
// Deja en espera las peticiones que cumplen `which` hasta llamar a la función que devuelve.
async function hold(pg, which) {
  let free;
  const gate = new Promise(r => (free = r));
  await pg.route('**/api/**', async r => {
    if (which(r.request())) await gate;
    await r.fallback();
  });
  return free;
}
// Responde con un fallo a lo que cambia datos, y cuenta cuántas veces se pidió.
async function broken(pg, path, status = 500) {
  const seen = [];
  await pg.route('**/api/' + path + '*', r => {
    if (r.request().method() === 'GET') return r.fallback();
    seen.push(r.request().postData());
    return status ? r.fulfill({ status, json: { error: 'error interno' } }) : r.abort();
  });
  return seen;
}
const FAILS = { allow: /Failed to load resource|NetworkError|access control|due to/ }; // el fallo es a propósito: el navegador lo anota en la consola

describe('el dashboard contra el Worker', () => {
  let w;
  before(async () => {
    w = await worker();
    for (const site of ['demo', 'otro'])
      await w.collect({ site, items: [{ fp: 'pg' + site, ctx: route('/solo-de-' + site) }] }, { origin: `https://${site}.test` });
    for (const [i, name] of ['uno', 'dos', 'tres', 'cuatro', 'cinco'].entries())
      await w.approved(
        'ev' + i,
        button('Botón ' + name),
        { event: 'evento_' + name, params: { option: { source: 'element' } } },
        { status: 'proposed' }
      );
  });
  after(() => w.stop());
  const reset = () => w.db.prepare("update elements set status='proposed' where recipe_id is not null").run();

  test('«Aprobar todos» no enseña a otros sitios, y no rebaja lo que ya se aprobó una por una', async () => {
    await reset();
    await w.db
      .prepare("update recipes set approved_how=case when id=(select recipe_id from elements where fp='ev0') then 'manual' end")
      .run();
    await dashboard(w, async pg => {
      await press(pg, 'Aprobar todos', '#barActs');
      await pg.click('.modal button[data-ok]');
      await toast(pg, 'aprobados').waitFor();
    });
    const rows = await w.all(
      "select e.fp, r.approved_how how from elements e join recipes r on r.id=e.recipe_id where e.site='demo' order by e.fp"
    );
    assert.deepEqual(
      rows.map(r => r.how),
      ['manual', 'bulk', 'bulk', 'bulk', 'bulk']
    );
    await reset();
  });

  test('al cambiar de sitio desaparece lo del anterior, y lo que se guarda va al sitio que se ve', async () => {
    await dashboard(w, async pg => {
      await menu(pg, 'Páginas');
      await pg.locator('#content', { hasText: '/solo-de-demo' }).waitFor();
      const free = await hold(pg, r => r.method() === 'GET' && r.url().includes('site=otro'));
      await pg.selectOption('#siteSel', 'otro');
      await pg.locator('#content', { hasText: 'Cargando' }).waitFor();
      assert.equal(await pg.locator('#content input[type=checkbox]').count(), 0);
      assert.ok(!(await pg.innerText('#content')).includes('/solo-de-demo'));
      await menu(pg, 'Ajustes');
      assert.equal(await pg.locator('#content input').count(), 0, 'ninguna vista se ofrece hasta tener sus datos');
      await menu(pg, 'Páginas');
      free();
      await pg.locator('#content', { hasText: '/solo-de-otro' }).waitFor();
      await pg.locator('#content label.sw').first().click();
      await toast(pg).waitFor();
      assert.deepEqual(
        (await w.api('pages', { site: 'otro' })).body.rules.map(r => r.pattern),
        ['/solo-de-otro']
      );
      assert.deepEqual((await w.api('pages')).body.rules, []);
    });
  });

  test('una respuesta que llega tarde no se pinta sobre otro sitio ni sobre otra vista', async () => {
    await dashboard(w, async pg => {
      const old = r => /elements\?site=otro/.test(r.url()),
        free = await hold(pg, r => r.method() === 'GET' && old(r));
      // Llega tarde o, como ya no hace falta, el dashboard la cancela.
      const late = Promise.race([pg.waitForResponse(old), pg.waitForEvent('requestfailed', old)]);
      await pg.selectOption('#siteSel', 'otro');
      await pg.selectOption('#siteSel', 'demo');
      await item(pg, 'evento_uno').waitFor();
      free();
      await late;
      await pg.waitForTimeout(100); // demostrar que no se pinta
      assert.equal(await item(pg, 'evento_uno').count(), 1);
      const freeSave = await hold(pg, r => r.method() === 'PUT');
      await menu(pg, 'Ajustes');
      await pg.selectOption('#dup', 'replace');
      await menu(pg, 'Eventos');
      freeSave();
      await toast(pg).waitFor();
      assert.equal(await pg.textContent('#title'), 'Eventos');
      assert.equal(await item(pg, 'evento_uno').count(), 1);
    });
  });

  for (const status of [500, 0])
    test(`si guardar falla (${status || 'sin conexión'}), se dice y nada cambia`, async () => {
      await reset();
      await dashboard(
        w,
        async pg => {
          const good = async why => {
            // De una vez: el aviso se va solo a los pocos segundos.
            const shown = await pg.waitForFunction(() => {
              const t = document.querySelector('#toast.on');
              return t && { text: t.textContent, red: !!t.querySelector('.dot.red') };
            });
            const { text, red } = await shown.jsonValue();
            assert.doesNotMatch(text, /aprobado|descartado|guardad|activad/i, why);
            assert.ok(red, why);
          };
          // El aviso sale antes de que se vuelva a pintar: se espera a que el interruptor quede como estaba (si no vuelve, falla).
          const back = (sel, was) =>
            pg.waitForFunction(([s, on]) => document.querySelector(s)?.checked === on, [sel, was], { timeout: 3000 });
          await broken(pg, 'status', status);
          await item(pg, 'evento_uno').click();
          await press(pg, 'Aprobar');
          await good('aprobar');
          assert.equal(await item(pg, 'evento_uno').count(), 1);
          await menu(pg, 'Páginas');
          await broken(pg, 'pages', status);
          await pg.locator('#toast:not(.on)').waitFor({ state: 'attached' });
          await pg.locator('#content label.sw').first().click();
          await good('páginas');
          await back('#content input[type=checkbox]', true);
          await menu(pg, 'Ajustes');
          await broken(pg, 'config', status);
          for (const id of ['#cstrict', '#auto']) {
            await pg.locator('#toast:not(.on)').waitFor({ state: 'attached' });
            const was = await pg.isChecked(id);
            await pg.locator(`label.sw:has(${id})`).click();
            await good(id);
            await back(id, was);
          }
        },
        FAILS
      );
      assert.equal((await w.el('ev0')).status, 'proposed');
    });

  test('si falla un servicio de fuera, el aviso dice el motivo', async () => {
    await dashboard(
      w,
      async pg => {
        await menu(pg, 'Ajustes');
        await pg.route('**/api/webhook*', r => r.fulfill({ status: 502, json: { error: 'No se pudo enviar: el servicio respondió 404' } }));
        await pg.fill('#hook', 'https://hooks.slack.com/services/x');
        await pg
          .locator('.card', { has: pg.locator('#hook') })
          .getByRole('button', { name: 'Guardar' })
          .click();
        await toast(pg).filter({ hasText: 'el servicio respondió 404' }).waitFor({ timeout: 5000 });
        assert.equal(await pg.inputValue('#hook'), 'https://hooks.slack.com/services/x');
      },
      FAILS
    );
  });

  test('guardar un ajuste no borra lo que se estaba escribiendo en otro', async () => {
    await dashboard(w, async pg => {
      await menu(pg, 'Ajustes');
      await pg.fill('#ga4', 'G-ABC123');
      await pg.fill('#frames', 'https://a-medias.test');
      await pg.selectOption('#dup', 'adopt');
      await toast(pg).waitFor();
      assert.equal(await pg.inputValue('#ga4'), 'G-ABC123');
      assert.equal(await pg.inputValue('#frames'), 'https://a-medias.test');
      assert.equal(await pg.inputValue('#dup'), 'adopt');
    });
  });

  test('al aprobar se respeta lo que se eligió mientras tanto, la posición de la lista y el foco', async () => {
    await reset();
    await dashboard(
      w,
      async pg => {
        const free = await hold(pg, r => r.url().includes('/api/status'));
        await item(pg, 'evento_uno').click();
        await press(pg, 'Aprobar');
        await item(pg, 'evento_cuatro').click();
        const top = await pg.locator('#lb').evaluate(el => ((el.scrollTop = 60), el.scrollTop));
        assert.ok(top > 0, 'la lista se desplaza');
        free();
        await item(pg, 'evento_uno').waitFor({ state: 'detached' });
        assert.match(await pg.locator('.it.on').innerText(), /evento_cuatro/);
        assert.equal(await pg.textContent('#det h2'), 'evento_cuatro');
        assert.equal(await pg.locator('#lb').evaluate(el => el.scrollTop), top);
        assert.equal(await pg.evaluate(() => document.activeElement !== document.body), true, 'el foco no se pierde');
      },
      { viewport: { width: 1100, height: 330 } }
    );
  });

  test('pulsar dos veces envía la acción una sola vez', async () => {
    await reset();
    await dashboard(w, async pg => {
      const sent = [];
      pg.on('request', r => r.method() === 'POST' && sent.push(r.postData()));
      const free = await hold(pg, r => r.url().includes('/api/status'));
      await item(pg, 'evento_dos').click();
      await press(pg, 'Aprobar');
      await pg
        .locator('#det')
        .getByRole('button', { name: 'Aprobar', exact: true })
        .first()
        .click({ force: true })
        .catch(() => {});
      await pg.keyboard.press('a');
      free();
      await toast(pg).waitFor();
      await item(pg, 'evento_dos').waitFor({ state: 'detached' });
      assert.deepEqual(
        sent.map(x => JSON.parse(x).fp),
        ['ev1']
      );
    });
  });

  test('un dato dañado que ya estaba guardado, o un patrón inválido de la IA, no impiden abrir Eventos', async () => {
    const bad = { toString: 0, valueOf: 0 };
    const x = await worker();
    try {
      await x.approved(
        'malo',
        button('Dañado'),
        {
          event: 'roto',
          params: {
            a: { source: 'page', pick: 'match', pattern: '(' },
            b: { source: 'path', pattern: '[' },
            c: { source: 'rows', match: '*' }
          }
        },
        { status: 'proposed' }
      );
      await x.approved('bien', button('Correcto'), { event: 'sano' }, { status: 'proposed' });
      const ctx = {
        ...button('Dañado'),
        group: { count: bad },
        heading: bad,
        zone: bad,
        view: [{ t: bad, fs: bad }],
        rows: { sample: [[{ t: 'x' }]] }
      };
      await x.db.prepare('update elements set ctx=? where fp=?').bind(JSON.stringify(ctx), 'malo').run();
      await dashboard(x, async pg => {
        await item(pg, 'roto').click();
        assert.equal(await pg.textContent('#det h2'), 'roto');
        await press(pg, 'dataLayer');
        await item(pg, 'sano').click();
        assert.equal(await pg.textContent('#det h2'), 'sano');
      });
    } finally {
      await x.stop();
    }
  });

  test('si los datos del sitio no llegan, se dice y se puede reintentar', async () => {
    await dashboard(
      w,
      async pg => {
        let down = true;
        await pg.route('**/api/elements*', r => (down ? r.fulfill({ status: 500, json: { error: 'error interno' } }) : r.fallback()));
        await pg.selectOption('#siteSel', 'otro');
        await pg.locator('#content [role=alert]').waitFor();
        down = false;
        await pg.locator('#content').getByRole('button', { name: 'Reintentar' }).click();
        await item(pg, '/solo-de-otro').waitFor();
      },
      FAILS
    );
  });

  test('«Ver en el sitio» pregunta antes de abrir si las señales llegan de varios dominios', async () => {
    const x = await worker();
    try {
      await x.approved('v1', button('Comprar'), { event: 'compra' }, { status: 'proposed' });
      await x.collect({ items: [{ fp: 'v1', ctx: button('Comprar') }] }, { origin: 'https://tienda.test' });
      for (let i = 0; i < 3; i++) await x.collect({ items: [{ fp: 'v1', ctx: button('Comprar') }] }, { origin: 'https://falso.test' });
      await dashboard(x, async pg => {
        await pg.context().route(/\.test\//, r => r.fulfill({ contentType: 'text/html', body: 'sitio' }));
        const opened = [];
        pg.context().on('page', p => opened.push(p));
        const asked = [];
        pg.on('request', r => r.url().includes('captoken') && asked.push(r.url()));
        await item(pg, 'compra').click();
        await pg
          .locator('#det')
          .getByRole('button', { name: /^Ver (en el sitio )?↗$/ })
          .first()
          .click();
        const box = pg.getByRole('dialog');
        await box.waitFor();
        assert.match(await box.innerText(), /falso\.test/);
        assert.equal(opened.length, 0);
        assert.equal(asked.length, 0, 'sin confirmar no se pide el permiso');
        await box.getByRole('button', { name: 'https://tienda.test' }).click();
        for (let i = 0; i < 100 && !opened.length; i++) await pg.waitForTimeout(20);
        await opened[0].waitForURL('https://tienda.test/**');
        assert.ok(new URL(opened[0].url()).searchParams.get('argoz_cap'));
      });
    } finally {
      await x.stop();
    }
  });
});

test('la ventana de confirmación retiene el foco y lo devuelve al cerrarse', async () => {
  await demo(async pg => {
    const open = pg.locator('#barActs').getByRole('button', { name: 'Aprobar todos' });
    await open.click();
    const box = pg.getByRole('dialog');
    await box.waitFor();
    assert.ok(
      await box.evaluate(el => el.getAttribute('aria-label') || document.getElementById(el.getAttribute('aria-labelledby'))?.textContent)
    );
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await pg.keyboard.press(key);
      assert.ok(await box.evaluate(el => el.contains(document.activeElement)), key);
    }
    await pg.keyboard.press('Escape');
    await box.waitFor({ state: 'detached' });
    assert.equal(await open.evaluate(el => el === document.activeElement), true);
  });
});

test('los avisos se anuncian y nada que se pulse queda fuera del teclado', async () => {
  await demo(async pg => {
    assert.equal(await pg.locator('#toast').getAttribute('role'), 'status');
    for (const view of ['Eventos', 'Catálogo', 'Páginas', 'Knowledge', 'Ajustes']) {
      await menu(pg, view);
      assert.equal(await pg.locator('a:not([href])').count(), 0, view);
    }
    await menu(pg, 'Eventos');
    await pg.locator('#content .ltabs').getByRole('button', { name: 'Activos' }).focus();
    await pg.keyboard.press('Enter');
    assert.match(await pg.evaluate(() => document.activeElement.textContent), /Activos/);
  });
});

test('en el CSV, un valor que una hoja de cálculo leería como fórmula sale como texto', async () => {
  const w = await worker();
  try {
    await w.approved('f1', button('x'), {
      event: 'formula',
      params: Object.fromEntries(
        ['=1+1', '+1', '-1+1', '@SUM(A1)', '\t=1', '-5', 'normal', 'x;=1+1;'].map((value, i) => ['p' + i, { source: 'const', value }])
      )
    });
    await dashboard(w, async pg => {
      await menu(pg, 'Catálogo');
      const [file] = await Promise.all([pg.waitForEvent('download'), pg.getByRole('button', { name: 'Exportar CSV' }).click()]);
      let text = '';
      for await (const part of await file.createReadStream()) text += part;
      const values = text
        .split('\n')
        .filter(l => /^"formula","p\d/.test(l))
        .map(l => l.split('","')[2]);
      assert.deepEqual(values, ["'=1+1", "'+1", "'-1+1", "'@SUM(A1)", "'\t=1", '-5', 'normal', "x;'=1+1;"]);
    });
  } finally {
    await w.stop();
  }
});

test('si se crea una invitación y después falla la recarga, el enlace se muestra igual y solo se cierra con su botón', async () => {
  const w = await worker();
  try {
    await dashboard(
      w,
      async pg => {
        await menu(pg, 'Equipo');
        await pg.getByRole('button', { name: 'Nuevo cliente' }).click();
        await pg.getByLabel('Nombre del cliente').fill('Acme');
        await pg.getByRole('button', { name: 'Guardar' }).click();
        await pg.getByRole('button', { name: 'Renombrar: Acme' }).waitFor();
        await pg.route('**/api/sites*', route => route.fulfill({ status: 500, json: { error: 'x' } }));
        await pg.getByRole('button', { name: 'Invitar' }).click();
        await pg.getByLabel('Nombre', { exact: true }).fill('Eva');
        await pg.getByRole('checkbox', { name: /Acme/ }).check();
        await pg.getByRole('button', { name: 'Crear invitación' }).click();
        await pg.locator('#inviteLink', { hasText: 'http' }).waitFor();
        await pg.keyboard.press('Escape');
        await pg.mouse.click(5, 5);
        assert.equal(await pg.locator('#inviteLink').count(), 1);
        await pg.evaluate(() => {
          navigator.clipboard.writeText = () => Promise.reject(new Error('x'));
        });
        await pg.getByRole('button', { name: 'Copiar' }).click();
        await toast(pg, 'No se pudo copiar').waitFor();
        await pg.getByRole('button', { name: 'Cerrar', exact: true }).click();
        assert.equal(await pg.locator('.modal').count(), 0);
      },
      { allow: /500/ }
    );
    assert.equal((await w.all('select * from invites')).length, 1);
  } finally {
    await w.stop();
  }
});

test('si la clave de IA no funciona, se sigue viendo al ir a otra vista y volver', async () => {
  const w = await worker({
    net: (url, body) => (body ? new Response('', { status: 402 }) : Response.json({ data: [{ id: 'claude-opus-5-6' }] }))
  });
  try {
    await dashboard(
      w,
      async pg => {
        await menu(pg, 'Ajustes');
        await pg.locator('.ai-pick', { hasText: 'Claude' }).click();
        await menu(pg, 'Páginas');
        await menu(pg, 'Ajustes');
        await pg.fill('#aiKey', 'sk-ant-secreta-123');
        await pg.click('#aiGo');
        const problem = pg.locator('#aiMsg', { hasText: 'Su cuenta no tiene saldo' });
        await problem.waitFor();
        await menu(pg, 'Páginas');
        await menu(pg, 'Ajustes');
        await problem.waitFor();
      },
      { allow: /502/ }
    );
  } finally {
    await w.stop();
  }
});

test('una letra solo decide sobre un evento con el foco en la lista o en el detalle', async () => {
  await demo(async pg => {
    const pending = () => pg.locator('.ltabs button.on .cnt').textContent();
    const before = await pending();
    await pg.locator('#nav button').first().focus();
    await pg.keyboard.press('d');
    assert.equal(await pending(), before);
    assert.equal(await toast(pg).count(), 0);
    await pg.locator('.it.on').focus();
    await pg.keyboard.press('d');
    await toast(pg, 'Evento descartado').waitFor();
  });
});
