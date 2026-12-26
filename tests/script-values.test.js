// Lectura de valores de public/argoz.js en un navegador real: números, datos personales, identificadores, rutas y almacenamiento.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { site, close, page, routeFp } from './helpers/browser.js';

after(close);
const strings = o => JSON.stringify(o);

describe('números', () => {
  let s;
  before(async () => {
    s = await site({ pages: { '/': page('<p>x</p>') } });
    await s.go('/?argoz_debug=1');
  });
  after(() => s.stop());
  const cases = {
    '1.299.990': 1299990,
    '1,299.50': 1299.5,
    '1.299,50': 1299.5,
    'S/ 1,299.50': 1299.5,
    '89,90 €': 89.9,
    '$99.990': 99990,
    '$ 1.299': 1299,
    '12.50': 12.5,
    '12,5': 12.5,
    '1,299,990': 1299990,
    'Bs. 1.299': 1299,
    '1 299,50 €': 1299.5,
    '1\u00a0299\u00a0990 $': 1299990,
    "CHF 1'299.50": 1299.5,
    '0.125': 0.125,
    'USD 45': 45,
    '$1.299.990 CLP': 1299990,
    '3 x $10.000': 10000,
    '2 por 1: $9.990': 9990,
    '12 cuotas de $10.990': 10990,
    '3 x S/ 100': 100,
    '3 x USD 100': 100,
    'Mat 6 mm 24.990': 24990,
    '20% dcto. $8.000': 8000,
    '$10.000 (-20%)': 10000,
    'Pack 3: 12,50 €': 12.5,
    '$10.000 - $20.000': 10000,
    '10.000-20.000': 10000,
    'Desde $5.990': 5990,
    '2 de 10': 2,
    '× 3': 3,
    'Cantidad: 4': 4,
    '-$5.000': -5000,
    '$-5.000': -5000,
    '-5,50 €': -5.5,
    'Mat-Pro 10': 10,
    'Ref-20 $100': 100,
    '45 € 2 uds': 45,
    '19,99 € 3 cuotas': 19.99,
    '24,90 € 10% dto': 24.9,
    '24,90 € 29,90 €': 24.9,
    '1.299 € 1.499 €': 1299,
    '99 USD 3 left': 99,
    '$20 $30': 20,
    '1 $ 10.000': 10000,
    '10.000$ 2': 10000,
    '$.99': 0.99,
    '.5': 0.5,
    '- $5.000': -5000,
    'Mat Pro - $5.000': 5000,
    '2x1': null,
    'Gratis': null,
    '': null,
    '$': null,
    '-': null,
    'Por confirmar': null
  };
  for (const [t, want] of Object.entries(cases))
    test(`"${t}" → ${want}`, async () => assert.equal(await s.resolve({ source: 'const', value: t, extract: 'number' }), want));
});

describe('datos personales', () => {
  let s;
  before(async () => {
    s = await site({ pages: { '/': page('<p>x</p><a id="tel" href="tel:+56 9 8765 4321">Llamar</a><p>Teléfono: 912345678</p>') } });
    await s.go('/?argoz_debug=1');
  });
  after(() => s.stop());
  const cases = [
    ['Escribe a juan.perez@mail.com hoy', 'Escribe a [email] hoy'],
    ['Llama al +56 9 8765 4321', 'Llama al [phone]'],
    ['987 654 321', '[phone]'],
    ['(01) 234-567-890', '([phone]'],
    ['Gracias, Juan Pérez', 'Gracias, [nombre]'],
    ['Av. Los Pinos 1234', '[dirección]'],
    ['RUT 12.345.678-9', 'RUT [id]'],
    ['DNI: 45678912', 'DNI: [id]'],
    ['1.299.990', '1.299.990'],
    ['12/05/2026', '12/05/2026'],
    ['Mat Pro 6 mm', 'Mat Pro 6 mm'],
    ['Nike Run 12345', 'Nike Run 12345'],
    ['RUN: 12345678', 'RUN: [id]'],
    ['Contacto: ' + 'x'.repeat(10) + ' juan.perez@gma', 'Contacto: ' + 'x'.repeat(10) + ' [email]']
  ];
  for (const [t, want] of cases) test(t, async () => assert.equal(await s.resolve({ source: 'const', value: t }), want));

  const param = (name, value) =>
    s.page.evaluate(
      ([n, v]) => {
        const o = { source: 'array', of: [{ [n]: { source: 'const', value: v } }] };
        return window.argozResolve(o)[0][n];
      },
      [name, value]
    );
  for (const id of [
    '1234567890',
    '123456789012345678',
    'ORD-2026-000123',
    'gid1234567890',
    '114-1234567-1234567',
    '2024-000123',
    '555088-101',
    '#1234567890',
    '2026/000123456',
    'Pedido 1234567890'
  ])
    for (const p of ['transaction_id', 'item_id']) test(`${p} ${id} se conserva`, async () => assert.equal(await param(p, id), id));
  for (const tel of [
    '+56987654321',
    '9 8765 4321 0',
    '(01) 234567890',
    '56987654321',
    '987654321',
    '912345678',
    '987-654-321',
    '9-8765-4321',
    '98765-4321',
    'Tel 987654322',
    '12.345.678-9',
    '12345678-9',
    'juan@mail.com'
  ])
    test(`transaction_id nunca sale con un dato personal: ${tel}`, async () => assert.equal(await param('transaction_id', tel), undefined));
  test('un teléfono en cualquier otro parámetro se oculta, también si es un número', async () => {
    assert.equal(await param('item_name', '987654321'), '[phone]');
    assert.equal(await param('item_name', 987654321), '[phone]');
  });
  test('un precio largo no se confunde con un teléfono', async () => {
    assert.equal(await param('price', '1299990.00'), 1299990);
    assert.equal(await param('price', '125000000'), 125000000);
  });
  test('un objeto leído del sitio sale sin datos personales', async () => {
    await s.page.evaluate(() => {
      window.pedido = {
        items: [{ item_id: '1234567890', item_name: 'Mat para juan@mail.com', price: 1299990, notas: { tel: '987 654 321' } }]
      };
    });
    assert.deepEqual(await s.resolve({ source: 'global', path: 'pedido.items' }), [
      { item_id: '1234567890', item_name: 'Mat para [email]', price: 1299990, notas: { tel: '[phone]' } }
    ]);
  });
  test('la fuente cookie conserva los valores con "="', async () => {
    await s.page.evaluate(() => {
      document.cookie = 'plan=a=b==; path=/';
      document.cookie = 'vacia=; path=/';
    });
    assert.equal(await s.resolve({ source: 'cookie', name: 'plan' }), 'a=b==');
    assert.equal(await s.resolve({ source: 'cookie', name: 'vacia' }), null);
    assert.equal(await s.resolve({ source: 'cookie', name: 'nada' }), null);
  });
});

describe('lo que se envía a Argoz', () => {
  test('del almacenamiento solo viajan claves y tipos, nunca valores', async () => {
    const s = await site({
      pages: { '/': page('<button id="b">Abrir</button>') },
      init: () => {
        localStorage.setItem('perfil', JSON.stringify({ nombre: 'Juan', email: 'j@x.com', carrito: [{ sku: 'Rojo' }], edad: 5 }));
        sessionStorage.setItem('estado', '"Lima"');
        localStorage.setItem('token', 'secreto');
        localStorage.setItem('ana@mail.com', '1');
        document.cookie = 'ciudad=Lima';
      }
    });
    try {
      await s.go();
      await s.page.click('#b');
      await s.flush();
      const t = strings(s.sent);
      for (const v of ['Juan', 'j@x.com', 'Rojo', 'Lima', 'secreto', 'ana@mail.com']) assert.ok(!t.includes(v), v);
      const st = s.sent.flatMap(p => p.items).find(i => i.ctx.tag === 'button').ctx.stores;
      assert.deepEqual(st.local.perfil, { nombre: 'string', email: '(sensible)', carrito: [{ sku: 'string' }], edad: 'number' });
      assert.deepEqual(st.cookies, ['ciudad']);
    } finally {
      await s.stop();
    }
  });

  test('de los mensajes de un iframe viaja la forma y el nombre del evento, no los datos', async () => {
    const s = await site({ pages: { '/': page('<button id="b">Abrir</button><iframe id="f" srcdoc="<p>widget</p>"></iframe>') } });
    try {
      await s.go();
      await s.page.click('#b');
      await s.page.frames()[1].evaluate(() => {
        parent.postMessage(
          { type: 'hsFormCallback', eventName: 'onFormSubmitted', data: { name: 'Juan', ciudad: 'Lima', email: 'j@x.com', id: 987654321 } },
          '*'
        );
        parent.postMessage(JSON.stringify({ event: 'calendly.event_scheduled', invitado: 'Pedro' }), '*');
      });
      await s.page.waitForTimeout(2700);
      await s.flush();
      const t = strings(s.sent);
      for (const v of ['Juan', 'Lima', 'Pedro', 'j@x.com', '987654321']) assert.ok(!t.includes(v), v);
      for (const v of ['hsFormCallback', 'onFormSubmitted', 'calendly.event_scheduled']) assert.ok(t.includes(v), v);
    } finally {
      await s.stop();
    }
  });

  test('ni textos, ni rutas, ni filas, ni peticiones llevan datos personales', async () => {
    const html = page(
      '<h1>Hola, Juan Pérez</h1><p>juan@mail.com</p><ul><li><b>Casa</b> <span>+56 9 8765 4321</span> <button class="q">Quitar</button></li><li><b>Oficina</b> <span>+56 9 1111 2222</span> <button>Quitar</button></li><li><b>Otra</b> <span>+56 9 3333 4444</span> <button>Quitar</button></li></ul><a id="l" href="/u/ana%40mail.com">Perfil</a>' +
        '<script>document.querySelector(".q").onclick=function(){fetch("/api/orders/123456/juan@mail.com",{method:"POST"});this.parentNode.remove()};document.getElementById("l").onclick=function(e){e.preventDefault()}</script>',
      '<title>Cuenta de juan@mail.com</title>'
    );
    const s = await site({ pages: { '/u/juan@mail.com': html }, api: { 'POST /api/orders/123456/juan@mail.com': (q, r) => r.end('{}') } });
    try {
      await s.go('/u/juan@mail.com?email=juan@mail.com#tel=987654321');
      await s.page.click('.q');
      await s.page.waitForTimeout(2700);
      await s.page.click('#l');
      await s.flush();
      const t = strings(s.sent);
      for (const v of ['mail.com', 'Juan', 'Pérez', '8765', '1111', '123456', '987654321'])
        assert.ok(!t.includes(v), v + ' en ' + t.slice(Math.max(0, t.indexOf(v) - 80), t.indexOf(v) + 40));
    } finally {
      await s.stop();
    }
  });

  test('lo escrito en un formulario nunca se envía ni se publica', async () => {
    const s = await site({
      pages: {
        '/': page(
          '<form id="f"><input name="nombre" id="n"><input name="email" type="email" id="e"><textarea name="m" id="m"></textarea><button>Enviar</button></form><script>f.onsubmit=function(e){e.preventDefault()}</script>'
        )
      }
    });
    try {
      await s.learn('/', '#f', {
        event: 'form_send',
        params: { option: { source: 'dom', selector: '#n', attr: 'value' }, status: { source: 'dom', selector: '#m', attr: 'value' } }
      });
      await s.go();
      await s.page.fill('#n', 'Juan');
      await s.page.fill('#e', 'j@x.com');
      await s.page.fill('#m', 'secreto');
      await s.page.click('button');
      await s.flush();
      const t = strings(s.sent) + strings(await s.dl());
      for (const v of ['Juan', 'j@x.com', 'secreto']) assert.ok(!t.includes(v), v);
      assert.ok(t.includes('email:email'));
      assert.ok(t.includes('form_send'));
    } finally {
      await s.stop();
    }
  });
});

describe('huellas', () => {
  test('no cambian: las recetas aprobadas siguen valiendo', async () => {
    const cards = [1, 2, 3]
      .map(i => `<div class="card"><h3>Producto ${i}</h3><p>$${i}.990</p><a href="/p/x${i}">Ver</a><button>Agregar</button></div>`)
      .join('');
    const s = await site({
      pages: {
        '/': page(
          `<nav><a id="a" href="/tienda/123?x=1">Tienda (2)</a></nav><button id="b">Añadir al carrito – $24.990</button><form id="f" name="contacto"><input name="nombre"><input name="email" type="email"><button>Enviar</button></form><div id="g"><button>L</button><button>M</button><button>X</button></div><section id="s">${cards}</section><a id="m" href="mailto:hola@tienda.com">Escríbenos a hola@tienda.com o al +56 9 8765 4321</a>`
        )
      }
    });
    try {
      await s.go('/?argoz_debug=1');
      const fps = await s.page.evaluate(() =>
        ['#a', '#b', '#f', '#g button', '#s .card a', '#s .card button', '#m'].map(q => window.argozFp(document.querySelector(q)).fp)
      );
      assert.deepEqual(fps, ['1sxfjxp', '1fnqki9', 't30kef', '1lht2fa', 'ocb5ra', '1634p82', '16xr7lo']);
      assert.equal(routeFp('/'), 'o06prj');
    } finally {
      await s.stop();
    }
  });
});
