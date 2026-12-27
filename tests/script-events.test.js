// Eventos que public/argoz.js deja en el dataLayer, en un navegador real y con el contenido exacto.
import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { site, close, page, evt, ecom, C, CLEAR } from './helpers/browser.js';
import { h36 } from './helpers/worker.js';
import { product, ecommerce, purchase, thanks, num, total } from './helpers/shop.js';

after(close);
const P = { concurrency: process.env.BROWSER ? 2 : 8 },
  el = { source: 'element' };
// Ejecuta la prueba y comprueba siempre que Argoz no dejó errores en la consola.
// Avisos de red que escribe cada navegador en su consola. Los errores de código llegan con el prefijo "error:" y nunca se descartan.
const NET = {
  chromium: /Failed to load resource/,
  firefox: /^(?!error:).*(Cross-Origin Request Blocked|XML Parsing Error|NetworkError)/s,
  webkit: /^(?!error:).*(API cannot load|for keepalive requests|Failed to load resource|restricted network port)/s
}[process.env.BROWSER || 'chromium'];
const run =
  (o, f, { errors = 0 } = {}) =>
  async () => {
    const s = await site(o);
    try {
      await f(s);
      if (!errors)
        assert.deepEqual(
          s.errors.filter(e => !NET.test(e)),
          []
        );
    } finally {
      await s.stop();
    }
  };
const ms = (s, t) => s.page.waitForTimeout(t);
const line = (name, price, quantity = 1) => ({ item_name: name, price, quantity });
const add = (o = {}) => ecom('add_to_cart', { currency: 'CLP', value: 24990, items: [line('Mat Pro', 24990)], ...o });
const buy = (id, v = 24990) =>
  ecom('purchase', { transaction_id: id, currency: 'CLP', value: v, items: [{ item_name: 'Mat Pro', price: v }] });
const click = { event: 'button_click', params: { option: el } };

describe('tipos de sitio', P, () => {
  test(
    'HTML estático: clic en un botón',
    run({ pages: { '/': page('<button id="b">Ver planes</button>') } }, async s => {
      await s.learn('/', '#b', click);
      await s.go();
      await s.page.click('#b');
      assert.deepEqual(await s.dl(), evt('button_click', { option: 'Ver planes' }));
    })
  );

  test(
    'Shadow DOM abierto: clic y formulario',
    run(
      {
        pages: {
          '/': page(
            '<x-c id="x"></x-c><script>var r=document.getElementById("x").attachShadow({mode:"open"});r.innerHTML="<button id=b>Comprar plan</button><form id=f><input name=email type=email><button id=s>Enviar</button></form>";r.getElementById("f").onsubmit=function(e){e.preventDefault()}</script>'
          )
        }
      },
      async s => {
        await s.learn('/', '#b', click);
        await s.learn('/', '#f', { event: 'form_send' });
        await s.go();
        await s.page.click('#b');
        await s.page.click('#s');
        await s.page.click('#s');
        assert.deepEqual(await s.dl(), [...evt('button_click', { option: 'Comprar plan' }), ...evt('form_send'), ...evt('form_send')]);
      }
    )
  );

  const woo = (cls = '') =>
    page(
      `<ul class="products">${[1, 2, 3].map(i => `<li class="product ${cls}${i}"><h2 class="${cls}t">Banda ${'ABC'[i - 1]}</h2><span class="price"><del>$${i}9.990</del> <ins>$${i}4.990</ins></span><a class="button" href="?add-to-cart=${i}" onclick="event.preventDefault()">Agregar</a></li>`).join('')}</ul>`
    );
  const card = {
    event: 'add_to_cart',
    kind: 'ecommerce',
    params: {
      currency: C('CLP'),
      value: { source: 'item', pick: 'number', extract: 'number' },
      items: {
        source: 'array',
        of: [{ item_name: { source: 'item', pick: 'prominent' }, price: { source: 'item', pick: 'number', extract: 'number' } }]
      }
    }
  };
  for (const [name, cls] of [
    ['WooCommerce', ''],
    ['clases con hash', 'css-1x2y3z']
  ])
    test(
      `${name}: cada tarjeta lee su producto y el precio vigente, no el tachado`,
      run({ pages: { '/': woo(cls) } }, async s => {
        await s.learn('/', 'li a', card);
        await s.go();
        await s.page.click('li:nth-child(2) a');
        await s.page.click('li:nth-child(3) a');
        assert.deepEqual(await s.dl(), [
          ...ecom('add_to_cart', { currency: 'CLP', value: 24990, items: [{ item_name: 'Banda B', price: 24990 }] }),
          ...ecom('add_to_cart', { currency: 'CLP', value: 34990, items: [{ item_name: 'Banda C', price: 34990 }] })
        ]);
      })
    );

  test(
    'Shopify: formulario con un campo "id", variante elegida y petición AJAX',
    run(
      {
        pages: {
          '/': page(
            `<h1>Polera</h1><p id="price">$ 15.990</p><form id="f" action="/cart/add"><input type="hidden" name="id" value="40123456789012"><select id="v" name="Talla"><option>S</option><option>M</option></select><button>Agregar</button></form><script>f.onsubmit=function(e){e.preventDefault();fetch('/cart/add.js',{method:'POST'})}</script>`
          )
        },
        api: { 'POST /cart/add.js': (q, r) => r.end('{}') }
      },
      async s => {
        await s.learn('/', '#f', {
          ...ecommerce('add_to_cart'),
          confirm: { m: 'POST', p: '/cart/add.js' },
          params: {
            currency: C('CLP'),
            value: num('#price'),
            items: {
              source: 'array',
              of: [
                {
                  item_id: { source: 'dom', selector: '[name=id]', attr: 'value' },
                  item_name: { source: 'dom', selector: 'h1' },
                  item_variant: { source: 'dom', selector: '#v', attr: 'value' },
                  price: num('#price')
                }
              ]
            }
          }
        });
        await s.go();
        await s.page.selectOption('#v', 'M');
        await s.page.click('form button');
        await ms(s, 400);
        assert.deepEqual(
          await s.dl(),
          ecom('add_to_cart', {
            currency: 'CLP',
            value: 15990,
            items: [{ item_id: '40123456789012', item_name: 'Polera', item_variant: 'M', price: 15990 }]
          })
        );
      }
    )
  );

  test(
    'contenido tardío: la ficha que se pinta después también se mide, una vez',
    run(
      {
        pages: {
          '/': page(
            '<div id="app"></div><script>setTimeout(function(){app.innerHTML=\'<h1>Mat Pro</h1><p id="price">$24.990</p><input id="qty" type="number" value="1">\'},1800)</script>'
          )
        }
      },
      async s => {
        s.route('/', ecommerce('view_item'));
        await s.go('/', { wait: 3500 });
        assert.deepEqual(await s.dl(), ecom('view_item', { currency: 'CLP', value: 24990, items: [line('Mat Pro', 24990)] }));
        await s.flush();
        assert.deepEqual(
          s.sent.map(p => p.unresolved),
          [{}]
        );
      }
    )
  );

  test(
    'si el dato nunca aparece no se envía y se cuenta una sola vez como no resuelto',
    run({ pages: { '/': page('<h1>Mat Pro</h1>') } }, async s => {
      const fp = s.route('/', ecommerce('view_item'));
      await s.go('/', { wait: 6500 });
      assert.deepEqual(await s.dl(), []);
      await s.flush();
      assert.deepEqual(
        s.sent.map(p => p.unresolved),
        [{ [fp]: 1 }]
      );
    })
  );

  test(
    'iframe de un tercero: se registra una vez que se usó, sin leer su interior',
    run(
      {
        pages: {
          '/': page('<button id="b">x</button><iframe title="Pago" src="/pago" width="300" height="200"></iframe>'),
          '/pago': '<input id="i">'
        }
      },
      async s => {
        await s.go();
        await s.page.click('#b');
        await s.page.frames()[1].click('#i');
        await ms(s, 200);
        await s.flush();
        const f = s.sent.flatMap(p => p.items).filter(i => i.ctx && i.ctx.tag === 'frame');
        assert.equal(f.length, 1);
        assert.equal(f[0].ctx.text, 'Pago');
      }
    )
  );
});

describe('SPA y vistas de página', P, () => {
  const spa = page(product + '<a id="h" href="#opiniones">Opiniones</a><p id="opiniones">x</p>');
  const views = async s => (await s.events()).filter(e => e === 'view_item').length;
  const start = async s => {
    for (const p of ['/', '/p/otro']) s.route(p, ecommerce('view_item'));
    await s.go();
    assert.equal(await views(s), 1);
  };
  test(
    'replaceState con la misma URL no repite la vista',
    run({ pages: { '/': spa } }, async s => {
      await start(s);
      await s.page.evaluate(() => {
        history.replaceState({ a: 1 }, '');
        history.pushState({}, '', location.href);
      });
      await ms(s, 500);
      assert.equal(await views(s), 1);
    })
  );
  test(
    'ir a un ancla de la misma página no repite la vista',
    run({ pages: { '/': spa } }, async s => {
      await start(s);
      await s.page.click('#h');
      await ms(s, 500);
      await s.page.goBack();
      await ms(s, 500);
      assert.equal(await views(s), 1);
    })
  );
  test(
    'limpiar parámetros de campaña no repite la vista',
    run({ pages: { '/': spa } }, async s => {
      for (const p of ['/']) s.route(p, ecommerce('view_item'));
      await s.go('/?utm_source=x&gclid=1');
      await s.page.evaluate(() => history.replaceState({}, '', '/'));
      await ms(s, 500);
      assert.equal(await views(s), 1);
    })
  );
  test(
    'una redirección inmediata cuenta una sola página',
    run({ pages: { '/': spa } }, async s => {
      await start(s);
      await s.page.evaluate(() => {
        history.pushState({}, '', '/p/tmp');
        history.replaceState({}, '', '/p/otro');
      });
      await ms(s, 600);
      assert.equal(await views(s), 2);
    })
  );
  test(
    'otra página y volver atrás sí son vistas nuevas',
    run({ pages: { '/': spa } }, async s => {
      await start(s);
      await s.page.evaluate(() => history.pushState({}, '', '/p/otro'));
      await ms(s, 500);
      assert.equal(await views(s), 2);
      await s.page.goBack();
      await ms(s, 500);
      assert.equal(await views(s), 3);
    })
  );
  test(
    'rutas con hash: cada pantalla se procesa',
    run({ pages: { '/': spa } }, async s => {
      await start(s);
      await s.page.evaluate(() => {
        location.hash = '#/producto/2';
      });
      await ms(s, 500);
      assert.equal(await views(s), 2);
    })
  );
  test(
    'navegar mientras las recetas cargan no pierde ni duplica la vista',
    run({ pages: { '/': spa }, backend: { recipes: null } }, async s => {
      s.route('/p/otro', ecommerce('view_item'));
      s.backend.recipes = (q, r) => {
        setTimeout(
          () =>
            r.setHeader('content-type', 'application/json').end(JSON.stringify({ recipes: s.recipes, saturated: [], config: s.config })),
          900
        );
      };
      await s.page.goto(s.url + '/');
      await s.page.evaluate(() => history.pushState({}, '', '/p/otro'));
      await ms(s, 2000);
      assert.equal(await views(s), 1);
      await s.page.goto(s.url + '/');
      await s.page.evaluate(() => history.pushState({}, '', '/p/otro'));
      await ms(s, 2000);
      assert.equal(await views(s), 1, 'también con recetas en caché');
    })
  );
});

describe('ecommerce', P, () => {
  test(
    'producto simple: add_to_cart exacto, con limpieza después',
    run({ pages: { '/': page(product) } }, async s => {
      await s.learn('/', '#add', ecommerce('add_to_cart'));
      await s.go();
      await s.page.click('#add');
      assert.deepEqual(await s.dl(), add());
    })
  );
  test(
    'cantidad mayor que 1: value es precio por cantidad',
    run({ pages: { '/': page(product) } }, async s => {
      await s.learn('/', '#add', ecommerce('add_to_cart'));
      await s.go();
      await s.page.fill('#qty', '3');
      await s.page.click('#add');
      assert.deepEqual(await s.dl(), add({ value: 74970, items: [line('Mat Pro', 24990, 3)] }));
    })
  );
  test(
    'sin precio legible (gratis) no se envía un add_to_cart inventado',
    run({ pages: { '/': page(product.replace('$24.990', 'Gratis')) } }, async s => {
      const fp = await s.learn('/', '#add', { ...ecommerce('add_to_cart') });
      await s.go();
      await s.page.click('#add');
      assert.deepEqual(await s.dl(), []);
      await s.flush();
      assert.equal(
        s.sent.reduce((n, p) => n + (p.unresolved[fp] || 0), 0),
        1
      );
    })
  );

  const list = n =>
    Array.from({ length: n }, (_, i) => `<li><b>Prod ${String.fromCharCode(65 + i)}</b> <span>$${i + 1}.990</span></li>`).join('');
  const rows = {
    event: 'view_item_list',
    kind: 'ecommerce',
    params: {
      item_list_name: C('Ofertas'),
      items: {
        source: 'rows',
        match: '\\$',
        of: { item_name: { source: 'item', pick: 'prominent' }, price: { source: 'item', pick: 'number', extract: 'number' } }
      }
    }
  };
  const names = async s => (await s.dl()).filter(x => x.event).map(x => x.ecommerce.items.map(i => i.item_name.slice(-1)).join(''));

  test(
    'listado y scroll infinito: cada tanda se envía una vez',
    run({ pages: { '/': page(`<ul id="l">${list(3)}</ul>`) } }, async s => {
      s.recipes[h36('list|list|page')] = { out: 'view_item_list', ...rows };
      await s.go('/', { wait: 1600 });
      assert.deepEqual(await names(s), ['ABC']);
      await s.page.evaluate(h => {
        l.insertAdjacentHTML('beforeend', h);
      }, list(6).split('</li>').slice(3).join('</li>'));
      await ms(s, 300);
      assert.deepEqual(await names(s), ['ABC', 'DEF']);
    })
  );
  // Prototype.js 1.7 lo cambia así: entries() devuelve los elementos, no pares.
  test(
    'un listado se mide en un sitio que cambia los métodos de las listas',
    run(
      {
        pages: { '/': page(`<ul id="l">${list(3)}</ul>`) },
        init: () => {
          Array.prototype.entries = function () {
            return this.slice();
          };
        }
      },
      async s => {
        s.recipes[h36('list|list|page')] = { out: 'view_item_list', ...rows };
        await s.go('/', { wait: 1600 });
        assert.deepEqual(await names(s), ['ABC']);
      }
    )
  );
  test(
    'un listado que se pinta tarde también se mide',
    run({ pages: { '/': page('<ul id="l"></ul>') } }, async s => {
      s.recipes[h36('list|list|page')] = { out: 'view_item_list', ...rows };
      await s.go('/', { wait: 1500 });
      await s.page.evaluate(h => {
        l.innerHTML = h;
      }, list(3));
      await ms(s, 2500);
      assert.deepEqual(await names(s), ['ABC']);
    })
  );

  const cart = page(
      `${product}<p><button id="menos">Quitar uno</button></p><div><button id="rm">Eliminar</button></div><a id="go" href="/checkout">Pagar</a>`
    ),
    checkout = page('<h1>Datos de envío</h1><p id="ship">Envío: $3.990</p><p id="cup">VERANO10</p>');
  const one = q => ({
    ...ecommerce('remove_from_cart'),
    params: {
      ...ecommerce('remove_from_cart').params,
      items: { source: 'array', of: [{ item_name: { source: 'dom', selector: 'h1' }, price: num('#price'), quantity: C(q) }] }
    }
  });
  const setup = async s => {
    await s.learn('/', '#add', ecommerce('add_to_cart'));
    await s.learn('/', '#menos', one(1));
    await s.learn('/', '#rm', one(3));
    s.route('/checkout', {
      event: 'begin_checkout',
      kind: 'ecommerce',
      params: { coupon: { source: 'dom', selector: '#cup' }, shipping: num('#ship') }
    });
  };
  const last = async pg => {
    await pg.waitForFunction(() => dataLayer.some(x => x.event_name === 'begin_checkout'));
    return (await pg.evaluate(() => JSON.parse(JSON.stringify(dataLayer)))).filter(x => x.event).pop();
  };
  test(
    'checkout sin productos a la vista: se completa con el carrito, con cupón y envío; otra pestaña ve lo mismo',
    run({ pages: { '/': cart, '/checkout': checkout } }, async s => {
      await setup(s);
      await s.go();
      await s.page.fill('#qty', '3');
      await s.page.click('#add');
      const tab = s.watch(await s.context.newPage());
      await s.go('/checkout', { page: tab });
      assert.deepEqual((await last(tab)).ecommerce, {
        coupon: 'VERANO10',
        shipping: 3990,
        currency: 'CLP',
        value: 74970,
        items: [line('Mat Pro', 24990, 3)]
      });
    })
  );
  test(
    'quitar una unidad deja las demás en el carrito; quitarlas todas lo vacía',
    run({ pages: { '/': cart, '/checkout': checkout } }, async s => {
      await setup(s);
      await s.go();
      await s.page.fill('#qty', '3');
      await s.page.click('#add');
      await s.page.click('#menos');
      await s.go('/checkout');
      assert.equal((await last(s.page)).ecommerce.items[0].quantity, 2);
      assert.equal((await last(s.page)).ecommerce.value, 49980);
      await s.go();
      await s.page.click('#rm');
      const c = await s.page.evaluate(() => JSON.parse(localStorage.az_mem_demo).cart);
      assert.deepEqual(c, []);
    })
  );
  test(
    'un carrito de más de 24 h no se reutiliza',
    run({ pages: { '/': cart, '/checkout': checkout } }, async s => {
      await setup(s);
      await s.go();
      await s.page.click('#add');
      await s.page.evaluate(() => {
        const m = JSON.parse(localStorage.az_mem_demo);
        m.t -= 25 * 36e5;
        localStorage.az_mem_demo = JSON.stringify(m);
      });
      await s.go('/checkout');
      assert.deepEqual(await s.dl(), []);
    })
  );
  test(
    'compra directa: el checkout lee la página sin add_to_cart previo',
    run({ pages: { '/checkout': page('<p class="line">Mat Pro</p><p id="total">Total: $24.990</p>') } }, async s => {
      s.route('/checkout', { event: 'begin_checkout', kind: 'ecommerce', params: total });
      await s.go('/checkout');
      assert.deepEqual(
        await s.dl(),
        ecom('begin_checkout', { currency: 'CLP', value: 24990, items: [{ item_name: 'Mat Pro', price: 24990 }] })
      );
    })
  );

  const shop = id => ({
    '/pagar': page('<a id="g" href="/gracias">Pagar</a>'),
    '/gracias': page(thanks(id)),
    '/gracias2': page(thanks('1234567891')),
    '/pagar2': page('<a id="g" href="/gracias2">Pagar otra</a>')
  });
  const pay = async (s, p = '/pagar') => {
    await s.go(p);
    await s.page.click('#g');
    await ms(s, 900);
    return s.dl();
  };
  const ready = s => {
    s.route('/gracias', purchase);
    s.route('/gracias2', purchase);
  };
  test(
    'compra con id largo; recargar, volver o abrirla otra vez no la repite; otra compra sí cuenta',
    run({ pages: shop('1234567890') }, async s => {
      ready(s);
      assert.deepEqual(await pay(s), buy('1234567890'));
      await s.page.reload();
      await ms(s, 900);
      assert.deepEqual(await s.dl(), [], 'recarga');
      await s.go('/gracias');
      assert.deepEqual(await s.dl(), [], 'visita directa');
      assert.deepEqual(await pay(s), [], 'mismo pedido');
      assert.deepEqual(await pay(s, '/pagar2'), buy('1234567891'), 'segunda compra');
      await s.page.goBack();
      await ms(s, 900);
      await s.page.goForward();
      await ms(s, 900);
      assert.deepEqual((await s.dl()).filter(x => x.ecommerce && x.event_name === 'purchase').length <= 1, true);
    })
  );
  test(
    'compra sin id: no se emite y queda como no resuelta',
    run({ pages: shop('') }, async s => {
      ready(s);
      assert.deepEqual(await pay(s), []);
      await ms(s, 5500);
      await s.flush();
      assert.ok(s.sent.some(p => Object.values(p.unresolved).includes(1)));
    })
  );
  test(
    'un teléfono leído como número de pedido no se emite como compra',
    run({ pages: shop('+56 9 8765 4321') }, async s => {
      ready(s);
      assert.deepEqual(await pay(s), []);
    })
  );
});

describe('formularios y confirmación', P, () => {
  const form = (id = 'f', url = '/api/lead', done = 'm.textContent=t') =>
    `<form id="${id}"><input name="email"><button>Enviar</button></form><p id="m"></p><script>document.getElementById('${id}').onsubmit=function(e){e.preventDefault();fetch('${url}',{method:'POST'}).then(function(r){return r.text()}).then(function(t){${done}}).catch(function(){m.textContent='Error de red'})}</script>`;
  const lead = (p = '/api/lead', ok) => ({ event: 'generate_lead', kind: 'standard', confirm: { m: 'POST', p, ...(ok ? { ok } : {}) } }),
    LEAD = evt('generate_lead');
  const reply =
    (body = 'Gracias, te escribiremos', code = 200, delay = 0) =>
    (q, r) =>
      setTimeout(() => r.writeHead(code).end(body), delay);
  const go = (h, rec, f, o = {}) =>
    run(
      { pages: { '/': page(o.html || form()) }, api: { 'POST /api/lead': h } },
      async s => {
        await s.learn('/', 'form', rec);
        await s.go();
        await f(s);
      },
      o
    );
  const send = async (s, t = 500) => {
    await s.page.click('form button');
    await ms(s, t);
    return s.dl();
  };

  let answer;
  const answered = new Promise(ok => (answer = ok)); // el servidor responde cuando lo dice la prueba, no a los tantos milisegundos
  test(
    'éxito: se envía al responder 2xx, no antes',
    go(
      (q, r) => answered.then(() => r.writeHead(200).end('ok')),
      lead(),
      async s => {
        assert.deepEqual(await send(s, 200), []);
        answer();
        await ms(s, 900);
        assert.deepEqual(await s.dl(), LEAD);
      }
    )
  );
  test(
    'respuesta lenta (4 s) con mensaje en la misma página',
    go(reply(undefined, 200, 4000), lead('/api/lead', 'te escribiremos'), async s => {
      assert.deepEqual(await send(s, 3000), []);
      await ms(s, 1800);
      assert.deepEqual(await s.dl(), LEAD);
    })
  );
  test(
    '200 con mensaje de error no cuenta',
    go(reply('El correo no es válido'), lead('/api/lead', 'te escribiremos'), async s => assert.deepEqual(await send(s, 4500), []))
  );
  for (const code of [400, 422, 500, 503])
    test(
      `${code} no cuenta`,
      go(reply('x', code), lead(), async s => assert.deepEqual(await send(s), []))
    );
  test(
    'sin conexión no cuenta; al reintentar con éxito cuenta una vez',
    go(reply(), lead(), async s => {
      await s.context.setOffline(true);
      assert.deepEqual(await send(s), []);
      await s.context.setOffline(false);
      assert.deepEqual(await send(s), LEAD);
    })
  );
  test(
    'validación del navegador fallida: no hay envío',
    go(reply(), lead(), async s => assert.deepEqual(await send(s), []), { html: form().replace('name="email"', 'name="email" required') })
  );
  test(
    'validación propia fallida y luego correcta: una sola conversión',
    go(
      reply(),
      lead(),
      async s => {
        assert.deepEqual(await send(s), []);
        await s.page.fill('[name=email]', 'a@b.co');
        assert.deepEqual(await send(s), LEAD);
      },
      { html: form().replace('e.preventDefault();', 'e.preventDefault();if(!this.email.value)return;') }
    )
  );
  test(
    'doble clic: una sola conversión',
    go(reply('ok', 200, 300), lead(), async s => {
      await s.page.dblclick('form button');
      await ms(s, 1200);
      assert.deepEqual(await s.dl(), LEAD);
    })
  );
  test(
    'doble clic con un solo envío del sitio: una sola conversión',
    go(
      reply('ok', 200, 300),
      lead(),
      async s => {
        await s.page.dblclick('form button');
        await ms(s, 1200);
        assert.deepEqual(await s.dl(), LEAD);
      },
      { html: form().replace('e.preventDefault();', 'e.preventDefault();if(window.ya)return;ya=1;') }
    )
  );
  test(
    'dos envíos seguidos de verdad cuentan dos',
    go(reply(), lead(), async s => {
      await send(s);
      assert.deepEqual(await send(s), [...LEAD, ...LEAD]);
    })
  );

  for (const [name, seen, now] of [
    ['un número', '/api/orders/123/pay', '/api/orders/456/pay'],
    ['un código', '/api/orders/ord_81f2a9c3/pay', '/api/orders/ord_77b1d0e4/pay'],
    ['un uuid', '/api/x/3f2504e0-4f89-41d3-9a0c-0305e82c3301', '/api/x/9b2504e0-4f89-41d3-9a0c-0305e82c3302'],
    ['la forma :id', '/api/orders/:id', '/api/orders/789']
  ])
    test(
      `la petición que confirma lleva ${name}: vuelve a coincidir y no se envía el id`,
      run({ pages: { '/': page(form('f', now)) }, api: { ['POST ' + now]: reply() } }, async s => {
        await s.learn('/', 'form', lead(seen));
        await s.go();
        assert.deepEqual(await send(s), LEAD);
        await ms(s, 2500);
        await s.flush();
        const net = s.sent.flatMap(p => p.items).flatMap(i => (i.outcome && i.outcome.net) || []);
        assert.equal(net.length, 1);
        assert.ok(net[0].p.endsWith(':id') || net[0].p.endsWith(':id/pay'), net[0].p);
      })
    );
  test(
    'otra petición distinta no confirma',
    run({ pages: { '/': page(form('f', '/api/buscar')) }, api: { 'POST /api/buscar': reply() } }, async s => {
      await s.learn('/', 'form', lead('/api/lead'));
      await s.go();
      assert.deepEqual(await send(s), []);
    })
  );
  test(
    'con XMLHttpRequest reutilizado también se confirma una vez por envío',
    go(
      reply(),
      lead(),
      async s => {
        await send(s);
        assert.deepEqual(await send(s), [...LEAD, ...LEAD]);
      },
      {
        html: '<form><input name="email"><button>Enviar</button></form><script>var x=new XMLHttpRequest();document.forms[0].onsubmit=function(e){e.preventDefault();x.open("POST","/api/lead");x.send()}</script>'
      }
    )
  );
  test(
    'redirección a una página de gracias: la página cuenta, una vez',
    run(
      {
        pages: {
          '/': page('<form id="f" action="/ok"><input name="q" value="1"><button>Enviar</button></form>'),
          '/ok': page('<h1>Listo</h1>')
        }
      },
      async s => {
        s.route('/ok', { event: 'generate_lead', kind: 'standard', confirm: { from: true } });
        await s.go();
        assert.deepEqual(await send(s, 1000), LEAD);
        await s.page.reload();
        await ms(s, 900);
        assert.deepEqual(await s.dl(), []);
      }
    )
  );
  test(
    'varios formularios iguales en la página: cada envío cuenta una vez',
    run(
      {
        pages: {
          '/': page(
            [1, 2].map(i => `<div><form id="f${i}"><input name="email"><button>Enviar</button></form></div>`).join('') +
              '<script>[].forEach.call(document.forms,function(f){f.onsubmit=function(e){e.preventDefault();fetch("/api/lead",{method:"POST"})}})</script>'
          )
        },
        api: { 'POST /api/lead': reply() }
      },
      async s => {
        await s.learn('/', '#f1', lead());
        await s.go();
        await s.page.click('#f1 button');
        await ms(s, 400);
        await s.page.click('#f2 button');
        await ms(s, 400);
        assert.deepEqual(await s.dl(), [...LEAD, ...LEAD]);
      }
    )
  );
});

describe('consentimiento', P, () => {
  const shop = { '/': page(product) },
    prep = async s => {
      s.route('/', ecommerce('view_item'));
      await s.learn('/', '#add', ecommerce('add_to_cart'));
    };
  const say = (s, v, m = 'update') =>
    s.page.evaluate(
      ([v, m]) => {
        function gtag() {
          dataLayer.push(arguments);
        }
        gtag('consent', m, { analytics_storage: v });
      },
      [v, m]
    );
  const stored = s => s.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('az_mem')));
  const events = async s => (await s.events()).filter(e => e !== 'consent');
  test(
    'wait: nada antes de aceptar (ni eventos ni envíos); al aceptar se procesa la página ya cargada, una vez',
    run({ pages: shop, attrs: 'data-consent="wait"' }, async s => {
      await prep(s);
      await s.go();
      await s.page.evaluate(() => dataLayer.push({ event: 'propio' }));
      await s.page.click('#add');
      await ms(s, 100);
      await s.flush();
      assert.deepEqual(await events(s), ['propio']);
      assert.deepEqual(s.sent, []);
      await s.page.evaluate(() => {
        dispatchEvent(new Event('argoz:consent'));
        dispatchEvent(new Event('argoz:consent'));
      });
      await ms(s, 600);
      assert.deepEqual(await events(s), ['propio', 'view_item']);
      await s.page.click('#add');
      assert.deepEqual(await events(s), ['propio', 'view_item', 'add_to_cart']);
      await s.flush();
      assert.equal(s.sent.length, 1);
    })
  );
  test(
    'wait: si acepta antes de que lleguen las recetas, la página cuenta una vez',
    run({ pages: shop, attrs: 'data-consent="wait"', backend: {} }, async s => {
      await prep(s);
      s.backend.recipes = (q, r) => {
        setTimeout(() => r.end(JSON.stringify({ recipes: s.recipes, saturated: [], config: s.config })), 700);
      };
      await s.page.goto(s.url + '/');
      await s.page.evaluate(() => dispatchEvent(new Event('argoz:consent')));
      await ms(s, 1600);
      assert.deepEqual(await events(s), ['view_item']);
    })
  );
  test(
    'rechazar analítica: sin memoria del embudo ni muestras; al cambiar de opinión, sí',
    run({ pages: shop }, async s => {
      await prep(s);
      await s.go();
      await s.page.evaluate(() => localStorage.clear());
      await s.flush();
      s.sent.length = 0;
      await say(s, 'denied');
      await s.page.click('#add');
      assert.deepEqual(await stored(s), []);
      await s.flush();
      assert.ok(s.sent.every(p => !p.vals));
      await say(s, 'granted');
      await s.page.click('#add');
      assert.deepEqual(await stored(s), ['az_mem_demo']);
      await say(s, 'denied');
      await s.page.evaluate(() => localStorage.clear());
      await s.page.click('#add');
      assert.deepEqual(await stored(s), []);
    })
  );
  test(
    'strict: sin señal reconocible se asume que no hay consentimiento',
    run({ pages: shop, attrs: 'data-consent="strict"' }, async s => {
      await prep(s);
      await s.go();
      await s.page.click('#add');
      assert.deepEqual(await stored(s), []);
      await s.flush();
      assert.ok(s.sent.every(p => !p.vals));
      await say(s, 'granted');
      await s.page.click('#add');
      assert.deepEqual(await stored(s), ['az_mem_demo']);
    })
  );
  test(
    'el rechazo se recuerda aunque GTM recorte el dataLayer',
    run({ pages: shop }, async s => {
      await prep(s);
      await s.go();
      await s.page.evaluate(() => localStorage.clear());
      await say(s, 'denied');
      await s.page.click('#add');
      await s.page.evaluate(() => dataLayer.splice(0, dataLayer.length));
      await s.page.click('#add');
      assert.deepEqual(await stored(s), []);
    })
  );
});

describe('duplicados', P, () => {
  const own = "dataLayer.push({event:'add_to_cart',ecommerce:{currency:'CLP',value:24990,items:[]}})",
    html = js => page(product + `<script>add.addEventListener('click',function(){${js}})</script>`);
  const names = async s => (await s.dl()).filter(x => x.event).map(x => x.event);
  const prep = async s => {
    await s.learn('/', '#add', ecommerce('add_to_cart'));
    await s.go();
  };
  test(
    'el sitio envía el mismo evento justo antes: Argoz no lo repite',
    run(
      {
        pages: {
          '/': page(product + `<script>addEventListener('click',function(){${own}},true)</script>`).replace(
            '<script>addEv',
            '<script>window.addEv'
          )
        }
      },
      async s => {
        await prep(s);
        await s.page.click('#add');
        await ms(s, 100);
        assert.deepEqual(await names(s), ['add_to_cart']);
      }
    )
  );
  test(
    'también después de que GTM recorte el dataLayer',
    run({ pages: { '/': page(product + `<script>window.addEventListener('click',function(){${own}},true)</script>`) } }, async s => {
      await prep(s);
      await s.page.evaluate(() => {
        for (let i = 0; i < 30; i++) dataLayer.push({ event: 'x' + i });
      });
      await ms(s, 2200);
      await s.page.evaluate(() => dataLayer.splice(0, dataLayer.length));
      await s.page.click('#add');
      await ms(s, 100);
      assert.deepEqual(await names(s), ['add_to_cart']);
    })
  );
  test(
    'el sitio lo envía después: se avisa al dashboard con nombre y parámetros, sin valores',
    run({ pages: { '/': html(`setTimeout(function(){${own}},50)`) } }, async s => {
      await prep(s);
      await s.page.click('#add');
      await ms(s, 2300);
      await s.flush();
      assert.deepEqual(
        s.sent.flatMap(p => p.dl || []),
        [{ n: 'add_to_cart', k: ['currency', 'items', 'value'] }]
      );
    })
  );
  test(
    'el script instalado dos veces envía una sola vez',
    run({ pages: { '/': page(product) }, scripts: 2 }, async s => {
      s.route('/', ecommerce('view_item'));
      await s.learn('/', '#add', click);
      await s.go();
      await s.page.click('#add');
      assert.deepEqual(await s.events(), ['view_item', 'button_click']);
      await s.flush();
      assert.deepEqual(
        s.sent.flatMap(p => Object.values(p.fires)),
        [1, 1]
      );
      assert.ok(s.sent.every(p => !p.dl));
    })
  );
  test(
    'volver atrás a la página de gracias no repite la conversión',
    run({ pages: { '/': page('<a id="g" href="/ok">Ir</a>'), '/ok': page('<h1>Listo</h1><a id="s" href="/">Salir</a>') } }, async s => {
      s.route('/ok', { event: 'generate_lead', kind: 'standard', confirm: { from: true } });
      await s.go();
      await s.page.click('#g');
      await ms(s, 900);
      assert.deepEqual(await s.events(), ['generate_lead']);
      await s.page.click('#s');
      await ms(s, 3200);
      await s.page.goBack();
      await ms(s, 1000);
      assert.ok((await s.events()).length <= 1);
      await s.page.evaluate(() => {
        window.dataLayer.length = 0;
      });
      await ms(s, 500);
      assert.deepEqual(await s.events(), []);
    })
  );
});

describe('envío a Argoz', P, () => {
  const many = page(
    `<button id="b0">Hola</button>${Array.from({ length: 60 }, (_, i) => `<section><h2>${'Sección larga '.repeat(4)}</h2><p>${'texto de relleno '.repeat(6)}</p><form><input name="campo_${String.fromCharCode(97 + (i % 26)).repeat(3 + i)}"><button>Enviar</button></form></section>`).join('')}<script>addEventListener('submit',function(e){e.preventDefault()})</script>`
  );
  const fire = s =>
    s.page.evaluate(() => {
      b0.click();
      [].forEach.call(document.forms, f => f.requestSubmit());
    });
  const texts = s =>
    new Set(
      s.sent
        .flatMap(p => p.items)
        .filter(i => i.ctx && i.ctx.tag === 'form')
        .map(i => i.fp)
    ).size;
  test(
    'más de 64 KB: no se pierde ninguna huella y los contadores van una vez',
    run({ pages: { '/': many } }, async s => {
      const fp = await s.learn('/', '#b0', click);
      await s.go();
      await fire(s);
      for (let i = 0; i < 6; i++) await s.flush();
      assert.ok(JSON.stringify(s.sent).length > 64000, 'la prueba supera el límite');
      assert.ok(s.sent.length > 1);
      const steps = s.sent.flatMap(p => p.steps);
      assert.equal(steps.filter(x => x.fp === fp).length >= 1, true);
      assert.equal(texts(s), 60);
      assert.ok(s.sent.every(p => JSON.stringify(p).length < 64000));
      assert.equal(
        s.sent.reduce((a, p) => a + (p.fires[fp] || 0), 0),
        (await s.events()).length
      );
      assert.equal(steps.length, new Set(steps.map(x => x.n)).size);
    })
  );
  test(
    'lo que no cupo al salir se envía en la página siguiente',
    run({ pages: { '/': many, '/b': page('<p>b</p>') } }, async s => {
      await s.go();
      await fire(s);
      await s.page.goto(s.url + '/b');
      await ms(s, 1500);
      assert.ok(JSON.stringify(s.sent).length > 64000);
      assert.equal(texts(s), 60);
    })
  );
  test(
    'salir con un envío a medias no pierde el paquete',
    run({ pages: { '/': many, '/b': page('<p>b</p>') } }, async s => {
      let hold = true,
        held = 0;
      s.backend.collect = (q, r, b) => hold && q.headers['sec-fetch-mode'] === 'cors' && ++held > 0;
      await s.go();
      await fire(s);
      await s.page.evaluate(() => argozFlush());
      await ms(s, 300);
      await s.page.goto(s.url + '/b');
      hold = false;
      await ms(s, 1500);
      assert.equal(
        held,
        process.env.BROWSER === 'firefox' ? 0 : 1,
        'quedó uno a medias (los beacon sí llegan; Firefox no los limita a 64 KB)'
      );
      assert.equal(texts(s), 60);
    })
  );
  test(
    'con consentimiento pendiente, lo que esperaba en la cola no se pierde',
    run(
      {
        pages: { '/': page('<p>a</p>') },
        attrs: 'data-consent="wait"',
        init: () => {
          if (!sessionStorage.x) {
            sessionStorage.x = 1;
            sessionStorage.az_q_demo = JSON.stringify(['{"site":"demo","items":[]}']);
          }
        }
      },
      async s => {
        await s.go();
        await s.go();
        assert.deepEqual(s.sent, []);
        await s.page.evaluate(() => dispatchEvent(new Event('argoz:consent')));
        await ms(s, 400);
        await s.flush();
        assert.ok(s.sent.length >= 2);
      }
    )
  );
  test(
    'si el envío falla se reintenta sin perder ni duplicar',
    run(
      {
        pages: { '/': page('<button id="b">Hola</button>') },
        init: () => {
          navigator.sendBeacon = () => false;
        }
      },
      async s => {
        const fp = await s.learn('/', '#b', click);
        let fail = true;
        s.backend.collect = (q, r) => fail && (r.destroy(), true);
        await s.go();
        await s.page.click('#b');
        await s.flush();
        await ms(s, 300);
        assert.equal(s.sent.length, 0);
        fail = false;
        await s.flush();
        await ms(s, 200);
        await s.flush();
        assert.equal(s.sent.length, 1);
        assert.equal(s.sent[0].fires[fp], 1);
      }
    )
  );
  test(
    'un error 500 del servidor también se reintenta',
    run(
      {
        pages: { '/': page('<button id="b">Hola</button>') },
        init: () => {
          navigator.sendBeacon = () => false;
        }
      },
      async s => {
        let fail = true;
        s.backend.collect = (q, r) => fail && (r.writeHead(500).end(), true);
        await s.go();
        await s.page.click('#b');
        await s.flush();
        fail = false;
        await ms(s, 200);
        await s.flush();
        assert.equal(s.sent.length, 1);
      }
    )
  );
});

describe('entorno', P, () => {
  const html = page('<button id="b">Hola</button>'),
    clicks = async s => {
      await s.page.click('#b');
      await ms(s, 50);
      return s.dl();
    };
  for (const [name, body] of [
    ['sin recipes', '{}'],
    ['un error', '{"error":"x"}'],
    ['null', 'null'],
    ['recipes nulo', '{"recipes":null}'],
    ['recipes lista', '{"recipes":[1],"saturated":5,"config":7}'],
    ['HTML', '<h1>502</h1>'],
    ['recetas mal formadas', '{"recipes":{"x":null,"y":5}}']
  ])
    test(
      `/recipes responde ${name}: los clics siguen funcionando y se usa la última copia buena`,
      run({ pages: { '/': html } }, async s => {
        await s.learn('/', '#b', click);
        await s.go();
        assert.deepEqual(await clicks(s), evt('button_click', { option: 'Hola' }));
        s.backend.recipes = (q, r) => r.end(body);
        await s.go();
        const dl = await clicks(s);
        if (!/recipes":[[{]/.test(body)) assert.deepEqual(dl, evt('button_click', { option: 'Hola' }));
        await ms(s, 2600);
        await s.flush();
        assert.ok(s.sent.length);
        const copy = await s.page.evaluate(() => JSON.parse(localStorage.argoz_r_demo));
        assert.ok(copy.recipes && !Array.isArray(copy.recipes));
      })
    );
  for (const bad of ['{}', 'null', '5', '{"recipes":7}', '{mal', '{"recipes":{}}'])
    test(
      `copia local ${bad} con el backend caído: sin errores`,
      run({ pages: { '/': html }, backend: { recipes: (q, r) => r.destroy() } }, async s => {
        await s.context.addInitScript(b => localStorage.setItem('argoz_r_demo', b), bad);
        await s.go();
        assert.deepEqual(await clicks(s), []);
        await ms(s, 2600);
      })
    );
  test(
    'backend caído: el sitio funciona y las recetas guardadas siguen enviando',
    run({ pages: { '/': html } }, async s => {
      await s.learn('/', '#b', click);
      await s.go();
      s.backend.recipes = (q, r) => r.destroy();
      s.backend.collect = (q, r) => (r.destroy(), true);
      await s.go();
      assert.deepEqual(await clicks(s), evt('button_click', { option: 'Hola' }));
      await s.flush();
    })
  );
  const flow = async s => {
    await s.learn('/', '#add', ecommerce('add_to_cart'));
    s.route('/', ecommerce('view_item'));
    await s.go();
    await s.page.click('#add');
    assert.deepEqual(await s.events(), ['view_item', 'add_to_cart']);
    await ms(s, 2600);
    await s.flush();
    // El envío puede tardar en llegar: se espera a que llegue, no un tiempo fijo.
    for (let i = 0; i < 100 && !s.sent.length; i++) await ms(s, 50);
    assert.ok(s.sent.length);
  };
  test(
    'almacenamiento bloqueado',
    run(
      {
        pages: { '/': page(product) },
        init: () => {
          for (const k of ['localStorage', 'sessionStorage'])
            Object.defineProperty(window, k, {
              get() {
                throw new DOMException('bloqueado', 'SecurityError');
              }
            });
        }
      },
      flow
    )
  );
  test(
    'almacenamiento lleno',
    run(
      {
        pages: { '/': page(product) },
        init: () => {
          Storage.prototype.setItem = () => {
            throw new DOMException('lleno', 'QuotaExceededError');
          };
        }
      },
      flow
    )
  );
  test(
    'CSP estricta que permite Argoz: funciona',
    run(
      {
        pages: { '/': page('<button id="b">Hola</button>') },
        headers: { 'content-security-policy': "default-src 'self'; script-src BACK; connect-src BACK 'self'" }
      },
      async s => {
        await s.learn('/', '#b', click);
        await s.go();
        assert.deepEqual(await clicks(s), evt('button_click', { option: 'Hola' }));
        await s.flush();
        assert.deepEqual(
          s.sent.flatMap(p => Object.values(p.fires)),
          [1]
        );
      }
    )
  );
  test(
    'CSP que bloquea las peticiones: solo avisa el navegador',
    run(
      { pages: { '/': html }, headers: { 'content-security-policy': "default-src 'self'; script-src BACK" } },
      async s => {
        await s.page.goto(s.url + '/');
        await ms(s, 700);
        await s.page.click('#b');
        await ms(s, 2700);
        await s.flush().catch(() => {});
        assert.deepEqual(
          s.errors.filter(e => /^error:/.test(e)),
          []
        );
        assert.ok(
          s.errors.every(e => /Content.Security.Policy|Failed to load|API cannot load/i.test(e)),
          s.errors.join('\n')
        );
      },
      { errors: 1 }
    )
  );
  test(
    'elementos raros (SVG, li con valor, sin texto) no rompen el clic',
    run(
      {
        pages: {
          '/': page(
            '<ul><li id="l" value="3" onclick="1" style="height:20px"></li></ul><svg width="50" height="50"><a id="a" href="#x"><rect width="50" height="50"/></a></svg><button id="b"></button>'
          )
        }
      },
      async s => {
        await s.go();
        for (const q of ['#l', '#a rect', '#b']) await s.page.click(q, { force: true });
        await ms(s, 2700);
      }
    )
  );
  test(
    'el resultado de fetch y XHR del sitio no cambia',
    run({ pages: { '/': html }, api: { 'POST /x': (q, r, b) => r.end('eco ' + b) } }, async s => {
      await s.go();
      assert.deepEqual(
        await s.page.evaluate(async () => {
          const a = await (await fetch(new Request('/x', { method: 'POST', body: '1' }))).text(),
            c = await fetch('http://127.0.0.1:1/').catch(e => e.name);
          return [
            a,
            c,
            await new Promise(r => {
              const x = new XMLHttpRequest();
              x.onload = () => r(x.responseText);
              x.open('POST', '/x');
              x.send('2');
            })
          ];
        }),
        ['eco 1', 'TypeError', 'eco 2']
      );
    })
  );
  test(
    'nombre de evento de más de 40 caracteres no se envía; un texto largo se recorta a 100',
    run({ pages: { '/': page(`<button id="b">Hola</button><p id="t">${'a'.repeat(150)}</p>`) } }, async s => {
      const fp = await s.learn('/', '#b', { ...click, params: { option: { source: 'dom', selector: '#t' } } });
      await s.go();
      assert.equal((await clicks(s))[0].event_data.option.length, 100);
      s.recipes[fp].out = 'x'.repeat(41);
      await s.go();
      assert.deepEqual(await clicks(s), []);
    })
  );
  test('la limpieza posterior no lleva la clave event', () => assert.ok(!('event' in CLEAR)));
});

describe('cambios del sitio', P, () => {
  const rec = { event: 'button_click', params: { option: el } },
    base = '<button id="b">Comprar</button>';
  const after = html =>
    run({ pages: { '/': page(base), '/n': page(html) } }, async s => {
      await s.learn('/', '#b', rec);
      await s.go('/n');
      if (await s.page.$('#b')) await s.page.click('#b');
      s.res = await s.dl();
      assert.deepEqual(s.res, /Comprar</.test(html) ? evt('button_click', { option: 'Comprar' }) : []);
    });
  test(
    'otra posición o contenedor: sigue funcionando',
    after('<section><h2>Oferta</h2><p>x</p><div><button id="b" class="nuevo">Comprar</button></div></section>')
  );
  test('texto distinto (test A/B): no usa la receta del otro', after('<button id="b">Cotizar</button>'));
  test('elemento eliminado: no se envía nada', after('<p>Nada</p>'));
  test(
    'presencia: informa qué elementos siguen y cuáles faltan',
    run({ pages: { '/': page('<button id="b">Comprar</button><button id="c">Cotizar</button>') } }, async s => {
      const b = await s.learn('/', '#b', { ...rec, path: '/' });
      s.recipes.noexiste = { ...rec, act: 1, path: '/' };
      await s.go('/', { wait: 3500 });
      await s.flush();
      assert.deepEqual(
        s.sent.flatMap(p => p.pres || []),
        [{ path: '/', seen: [b], miss: ['noexiste'] }]
      );
    })
  );
});

describe('consentimiento del gestor del sitio con wait', P, () => {
  const shop = { '/': page(product) },
    attrs = 'data-consent="wait"',
    names = async s => (await s.events()).filter(e => e !== 'consent');
  const start = async s => {
    s.route('/', ecommerce('view_item'));
    await s.go();
    assert.deepEqual(await names(s), []);
  };
  const consent = (s, v, m = 'update') =>
    s.page.evaluate(
      ([v, m]) => {
        function gtag() {
          dataLayer.push(arguments);
        }
        gtag('consent', m, { analytics_storage: v });
      },
      [v, m]
    );
  test(
    'Consent Mode: denegado sigue esperando; concedido procesa la página una vez',
    run({ pages: shop, attrs }, async s => {
      await start(s);
      await consent(s, 'denied', 'default');
      await ms(s, 900);
      assert.deepEqual(await names(s), []);
      await s.flush();
      assert.deepEqual(s.sent, []);
      await consent(s, 'granted');
      await ms(s, 1100);
      await s.page.evaluate(() => dispatchEvent(new Event('argoz:consent')));
      await ms(s, 500);
      assert.deepEqual(await names(s), ['view_item']);
    })
  );
  const cmps = {
    OneTrust: [
      () => {
        window.OnetrustActiveGroups = ',C0001,';
      },
      () => {
        window.OnetrustActiveGroups = ',C0001,C0002,';
      }
    ],
    Cookiebot: [
      () => {
        window.Cookiebot = { consent: { statistics: false } };
      },
      () => {
        window.Cookiebot.consent.statistics = true;
      }
    ],
    // Dice que hay respuesta, pero no de qué: no cuenta como aceptar.
    CookieConsent: [
      () => {
        window.CookieConsent = { consent: true };
      },
      () => {
        window.CookieConsent = { consent: { statistics: true } };
      }
    ]
  };
  for (const [name, [no, yes]] of Object.entries(cmps))
    test(
      name + ': solo empieza al aceptar la analítica',
      run({ pages: shop, attrs }, async s => {
        await start(s);
        await s.page.evaluate(no);
        await ms(s, 900);
        assert.deepEqual(await names(s), []);
        await s.page.evaluate(yes);
        await ms(s, 1100);
        assert.deepEqual(await names(s), ['view_item']);
      })
    );
  test(
    'con reglas por región, el valor por defecto no cuenta como aceptar; la respuesta del visitante sí',
    run(
      {
        pages: {
          '/': page(
            product,
            "<script>window.dataLayer=[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{analytics_storage:'denied',region:['ES','CL']});gtag('consent','default',{analytics_storage:'granted'})</script>"
          )
        },
        attrs
      },
      async s => {
        await start(s);
        await ms(s, 900);
        assert.deepEqual(await names(s), []);
        await s.flush();
        assert.deepEqual(s.sent, []);
        await consent(s, 'granted');
        await ms(s, 1100);
        assert.deepEqual(await names(s), ['view_item']);
      }
    )
  );
  for (const attrs of ['', 'data-consent="strict"'])
    test(
      'con reglas por región y sin respuesta no se guarda memoria ni salen muestras' + (attrs && ' (strict)'),
      run(
        {
          pages: {
            '/': page(
              product,
              "<script>window.dataLayer=[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{analytics_storage:'denied',region:['ES']});gtag('consent','default',{analytics_storage:'granted'})</script>"
            )
          },
          attrs
        },
        async s => {
          s.route('/', ecommerce('view_item'));
          await s.go('/', { wait: 900 });
          await s.flush();
          assert.ok(s.sent.length);
          assert.ok(s.sent.every(p => !p.vals));
          assert.equal(await s.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('az_mem')).length), 0);
        }
      )
    );
  test(
    'si ya había aceptado antes, la página cuenta desde el principio',
    run(
      {
        pages: shop,
        attrs,
        init: () => {
          window.OnetrustActiveGroups = ',C0001,C0002,';
        }
      },
      async s => {
        s.route('/', ecommerce('view_item'));
        await s.go('/', { wait: 1200 });
        assert.deepEqual(await names(s), ['view_item']);
      }
    )
  );
});

describe('políticas de duplicados', P, () => {
  // El sitio envía su add_to_cart, con más datos que el de Argoz, "ms" milisegundos después del clic.
  const own = ms =>
    "<script>document.getElementById('add').addEventListener('click',function(){setTimeout(function(){dataLayer.push({event:'add_to_cart',ecommerce:{currency:'CLP',value:24990,coupon:'X',email:'a@b.co',items:[{item_id:'SKU1',item_name:'Mat Pro',price:'24990',quantity:2}]}})}," +
    ms +
    ')})</script>';
  const go = (policy, delay, f, extra = {}) =>
    run(
      { pages: { '/': page(product + (delay == null ? '' : own(delay))), '/checkout': page('<h1>Pago</h1>') }, config: policy },
      async s => {
        await s.learn('/', '#add', ecommerce('add_to_cart'));
        s.route('/checkout', { event: 'begin_checkout', kind: 'ecommerce' });
        await s.go();
        await f(s);
      }
    );
  const count = async s => (await s.dl()).filter(x => x.event === 'atm_ecommerce').length;
  for (const d of [0, 700])
    test(
      'adopt: manda el del sitio aunque llegue ' + d + ' ms después y con otros parámetros',
      go({ duplicate_policy: 'adopt' }, d, async s => {
        await s.page.click('#add');
        await ms(s, 2300);
        assert.equal(await count(s), 0);
      })
    );
  test(
    'adopt: los datos del sitio completan el checkout, sin datos personales',
    go({ duplicate_policy: 'adopt' }, 0, async s => {
      await s.page.click('#add');
      await ms(s, 100);
      await s.go('/checkout', { wait: 7500 });
      assert.deepEqual(
        (await s.dl()).filter(x => x.event),
        [
          ecom('begin_checkout', {
            items: [{ item_id: 'SKU1', item_name: 'Mat Pro', price: 24990, quantity: 2 }],
            currency: 'CLP',
            value: 49980
          })[0]
        ]
      );
      assert.ok(!(await s.page.evaluate(() => JSON.stringify(localStorage))).includes('a@b.co'));
    })
  );
  test(
    'adopt: si el sitio no lo envía, Argoz sí, también al salir de la página',
    go({ duplicate_policy: 'adopt' }, null, async s => {
      await s.page.click('#add');
      assert.equal(await count(s), 0);
      await ms(s, 1700);
      assert.deepEqual(
        (await s.dl()).filter(x => x.event),
        [add()[0]]
      );
      await s.page.evaluate(() => {
        window.addEventListener('pagehide', () => sessionStorage.setItem('fin', dataLayer.filter(x => x.event).length));
      });
      await s.page.click('#add');
      await s.page.goto(s.url + '/checkout');
      assert.equal(await s.page.evaluate(() => sessionStorage.fin), '2');
    })
  );
  const bought = (id, n = 'purchase') =>
    "<script>window.dataLayer=window.dataLayer||[];dataLayer.push({event:'" +
    n +
    "',ecommerce:{transaction_id:'" +
    id +
    "',currency:'CLP',value:24990,tax:1,items:[{item_name:'Mat Pro',price:24990}]}})</script>";
  const late = (html, t) => '<div id="z"></div><script>setTimeout(function(){z.innerHTML=' + JSON.stringify(html) + '},' + t + ')</script>';
  for (const [name, wait, delay] of [
    ['sus datos se pintan tarde', 1500, 0],
    ['las recetas tardan', 0, 3500]
  ])
    test(
      'adopt: una compra que el sitio envió al cargar no se repite aunque ' + name,
      run({ pages: { '/ok': page(bought('A-1') + late(thanks('A-1'), wait)) }, config: { duplicate_policy: 'adopt' } }, async s => {
        s.route('/ok', { ...purchase, confirm: undefined });
        if (delay)
          s.backend.recipes = (q, r) => {
            setTimeout(() => r.end(JSON.stringify({ recipes: s.recipes, saturated: [], config: s.config })), delay);
          };
        await s.page.goto(s.url + '/ok');
        await ms(s, 6500);
        assert.deepEqual(await s.events(), ['purchase']);
      })
    );
  test(
    'adopt: el id de una compra del sitio se recuerda en otra página',
    run({ pages: { '/a': page(bought('A-1')), '/ok': page(thanks('A-1')) }, config: { duplicate_policy: 'adopt' } }, async s => {
      s.route('/ok', { ...purchase, confirm: undefined });
      await s.go('/a');
      await s.go('/ok', { wait: 2500 });
      assert.deepEqual(await s.events(), []);
    })
  );
  test(
    'adopt: en una SPA, lo que el sitio envió en la página anterior no silencia la siguiente',
    run({ pages: { '/': page(product + bought('x', 'view_item')) }, config: { duplicate_policy: 'adopt' } }, async s => {
      for (const p of ['/', '/b']) s.route(p, ecommerce('view_item'));
      await s.go('/', { wait: 4000 });
      assert.equal(await count(s), 0);
      await s.page.evaluate(() => history.pushState({}, '', '/b'));
      await ms(s, 2200);
      assert.equal(await count(s), 1);
    })
  );
  test(
    'adopt: lo que Argoz no envía no se cuenta como enviado, sino como cubierto por el sitio',
    go({ duplicate_policy: 'adopt' }, 0, async s => {
      await s.page.click('#add');
      await ms(s, 1800);
      await s.flush();
      assert.deepEqual(
        s.sent.flatMap(p => Object.keys(p.fires)),
        []
      );
      assert.deepEqual(
        s.sent.flatMap(p => Object.values(p.covered || {})),
        [1]
      );
    })
  );
  test(
    'adopt: un cambio en un campo no se silencia por un evento anterior de la misma página',
    run(
      {
        pages: { '/': page('<select id="q"><option>1<option>2</select>' + bought('x', 'add_to_cart')) },
        config: { duplicate_policy: 'adopt' }
      },
      async s => {
        const pick = async () => {
          await s.go('/', { wait: 4000 });
          await s.page.selectOption('#q', '2');
          await ms(s, 3500);
          await s.flush();
        };
        await pick();
        const fp = s.sent.flatMap(p => p.items).find(i => i.ctx && i.ctx.tag !== 'route').fp;
        s.recipes[fp] = {
          event: 'add_to_cart',
          out: 'add_to_cart',
          kind: 'ecommerce',
          path: '/',
          params: { currency: C('CLP'), value: C(5), items: { source: 'array', of: [{ item_name: C('Mat') }] } }
        };
        await pick();
        assert.equal((await s.dl()).filter(x => x.event_name === 'add_to_cart').length, 1);
      }
    )
  );
  test(
    'adopt con wait en una SPA: lo que el sitio envió antes en otra página no silencia la actual',
    run(
      { pages: { '/': page(product + bought('x', 'view_item')) }, config: { duplicate_policy: 'adopt' }, attrs: 'data-consent="wait"' },
      async s => {
        s.route('/b', ecommerce('view_item'));
        await s.go('/', { wait: 3800 });
        await s.page.evaluate(() => {
          history.pushState({}, '', '/b');
          dispatchEvent(new Event('argoz:consent'));
        });
        await ms(s, 2400);
        assert.equal(await count(s), 1);
      }
    )
  );
  test(
    'adopt: un paso posterior ya cuenta con el evento de Argoz que estaba en espera',
    run({ pages: { '/': page(product + '<a id="pay" href="#">Pagar</a>') }, config: { duplicate_policy: 'adopt' } }, async s => {
      await s.learn('/', '#add', ecommerce('add_to_cart'));
      await s.learn('/', '#pay', { event: 'begin_checkout', kind: 'ecommerce' });
      await s.go();
      await s.page.click('#add');
      await ms(s, 300);
      await s.page.click('#pay');
      await ms(s, 2000);
      assert.deepEqual(await s.events(), ['add_to_cart', 'begin_checkout']);
      assert.deepEqual(s.reports, []);
    })
  );
  test(
    'adopt: sin consentimiento no se guarda el id de la compra del sitio',
    run(
      {
        pages: {
          '/': page(
            bought('A-1') + "<script>(function(){dataLayer.push(arguments)})('consent','default',{analytics_storage:'denied'})</script>"
          )
        },
        config: { duplicate_policy: 'adopt' }
      },
      async s => {
        await s.go('/', { wait: 2600 });
        assert.equal(await s.page.evaluate(() => localStorage.getItem('az_tx_demo')), null);
      }
    )
  );
  test(
    'replace: Argoz envía siempre el suyo',
    go({ dedupe_site: false }, 0, async s => {
      await s.page.click('#add');
      await ms(s, 300);
      assert.equal(await count(s), 1);
    })
  );
});

describe('mensajes e iframes de orígenes permitidos', P, () => {
  const total = { event: 'button_click', params: { total: { source: 'message', path: 'data.total' } } };
  // Página principal en un origen y el contenido del iframe en otro.
  const pair = (o, f) => async () => {
    const child = await site({ pages: { '/': page(o.child) }, ...o.childSite }),
      parent = await site({
        pages: { '/': page('<h1>Pago</h1><button id="b">Ver</button><iframe src="' + child.url + '/" width="300" height="200"></iframe>') },
        attrs: o.attrs
      });
    try {
      const list = o.list ? o.list(parent, child) : [parent.url, child.url];
      parent.config.allowed_frame_origins = list;
      child.config.allowed_frame_origins = o.childList ? o.childList(parent, child) : list;
      await f(parent, child, parent.page);
      assert.deepEqual(
        parent.errors.filter(e => !/Failed to load resource/.test(e)),
        []
      );
    } finally {
      await parent.stop();
      await child.stop();
    }
  };
  const sender = "<script>parent.postMessage({data:{total:5000,email:'a@b.co'}},'*')</script>",
    click1 = { event: 'button_click', params: { option: el } };
  const read = async (p, params) => {
    await p.learn('/', '#b', { event: 'button_click', params });
    await p.go();
    await p.page.click('#b');
    return p.dl();
  };
  test(
    'lee el valor de un mensaje de un origen permitido',
    pair({ child: sender }, async p => assert.deepEqual(await read(p, total.params), evt('button_click', { total: 5000 })))
  );
  test(
    'ignora los mensajes de un origen no permitido',
    pair({ child: sender, list: () => ['https://otro.test'] }, async p =>
      assert.deepEqual(await read(p, total.params), evt('button_click'))
    )
  );
  test(
    'muchos mensajes de otro origen no borran el dato del permitido',
    run({ pages: { '/': page('<button id="b">Ver</button>') }, config: { allowed_frame_origins: ['https://ok.test'] } }, async s => {
      await s.learn('/', '#b', total);
      await s.go();
      await s.page.evaluate(() => {
        const m = (origin, data) => window.dispatchEvent(new MessageEvent('message', { origin, data }));
        m('https://ok.test', { data: { total: 5000 } });
        for (let i = 0; i < 150; i++) m('https://chat.test', { x: i });
      });
      await s.page.click('#b');
      assert.deepEqual(await s.dl(), evt('button_click', { total: 5000 }));
    })
  );
  test(
    'nunca lee una clave sensible',
    pair({ child: sender }, async p =>
      assert.deepEqual(await read(p, { total: { source: 'message', path: 'data.email' } }), evt('button_click'))
    )
  );

  const inner = '<button id="pay">Pagar</button>';
  const use = async (p, c) => {
    await c.learn('/', '#pay', click1);
    await p.go('/', { wait: 1800 });
    await p.page.frameLocator('iframe').locator('#pay').click();
    await ms(p, 500);
  };
  const inside = p => p.page.frames()[1].evaluate(() => dataLayer.length);
  test(
    'un iframe propio entrega sus eventos a la página y comparte su sesión',
    pair({ child: inner }, async (p, c) => {
      await use(p, c);
      assert.deepEqual(await p.dl(), evt('button_click', { option: 'Pagar' }));
      assert.equal(await inside(p), 0);
      await p.page.click('#b');
      await p.flush();
      await p.page.frames()[1].evaluate(() => window.argozFlush());
      await ms(p, 300);
      assert.equal(c.sent.at(-1).sid, p.sent.at(-1).sid);
      const steps = p.sent.flatMap(x => x.steps),
        paid = c.sent.at(-1).steps.at(-1).n;
      assert.ok(steps[0].n < paid && paid < steps.at(-1).n);
    })
  );
  test(
    'la página cuenta el evento del iframe donde se envía, una vez',
    pair({ child: inner }, async (p, c) => {
      await use(p, c);
      await p.flush();
      await p.page.frames()[1].evaluate(() => window.argozFlush());
      await ms(p, 300);
      const f = [...p.sent, ...c.sent].flatMap(x => Object.values(x.fires));
      assert.deepEqual(f, [1]);
    })
  );
  test(
    'si la página acepta el consentimiento pasados 10 s, el iframe conecta igual',
    pair({ child: inner, attrs: 'data-consent="wait"' }, async (p, c) => {
      await c.learn('/', '#pay', click1);
      await p.go('/', { wait: 11500 });
      await p.page.evaluate(() => dispatchEvent(new Event('argoz:consent')));
      await ms(p, 5500);
      await p.page.frameLocator('iframe').locator('#pay').click();
      await ms(p, 500);
      assert.deepEqual(await p.dl(), evt('button_click', { option: 'Pagar' }));
    })
  );
  test(
    'si el iframe navega antes de conectar, su evento queda en su dataLayer',
    pair(
      {
        child:
          '<a id="pay" href="/">Pagar</a><script>window.addEventListener("pagehide",function(){localStorage.setItem("fin",JSON.stringify(dataLayer))})</script>',
        list: p => [p.url],
        childList: (p, c) => [p.url, c.url]
      },
      async (p, c) => {
        await c.learn('/', '#pay', click1);
        await p.go('/', { wait: 900 });
        await p.page.frameLocator('iframe').locator('#pay').click();
        await ms(p, 900);
        assert.deepEqual(JSON.parse(await p.page.frames()[1].evaluate(() => localStorage.fin)), evt('button_click', { option: 'Pagar' }));
      }
    )
  );
  test(
    'un iframe conectado que cambia de dominio no deja avisos en la consola',
    pair({ child: '<a id="pay" href="about:blank">Pagar</a>' }, async (p, c) => {
      const log = [];
      p.page.on('console', m => /postMessage/.test(m.text()) && log.push(m.text()));
      await p.go('/', { wait: 1800 });
      await p.page.frames()[1].evaluate(
        u => {
          location.href = u;
        },
        p.url.replace('127.0.0.1', 'localhost') + '/nada'
      );
      await ms(p, 900);
      for (let i = 0; i < 3; i++) await p.page.click('#b');
      await ms(p, 300);
      assert.deepEqual(log, []);
    })
  );
  for (const duplicate_policy of ['skip', 'adopt'])
    test(
      'si el iframe ya envía el evento por su cuenta, Argoz no lo repite en la página (' + duplicate_policy + ')',
      pair(
        {
          child:
            inner +
            '<script>pay.addEventListener("pointerdown",function(){dataLayer.push({event:"button_click",event_data:{option:"x"}})})</script>'
        },
        async (p, c) => {
          c.config.duplicate_policy = p.config.duplicate_policy = duplicate_policy;
          await use(p, c);
          await ms(p, 2000);
          assert.deepEqual(await p.events(), []);
        }
      )
    );
  test(
    'adopt: el evento del iframe llega a la página aunque navegue enseguida',
    pair({ child: '<a id="pay" href="/nada">Pagar</a>' }, async (p, c) => {
      c.config.duplicate_policy = p.config.duplicate_policy = 'adopt';
      await use(p, c);
      await ms(p, 1800);
      assert.deepEqual(await p.dl(), evt('button_click', { option: 'Pagar' }));
    })
  );
  test(
    'la página no acepta eventos de un iframe que no está en su lista',
    pair({ child: inner, list: p => [p.url], childList: (p, c) => [p.url, c.url] }, async (p, c) => {
      await use(p, c);
      assert.deepEqual(await p.dl(), []);
    })
  );
  test(
    'el iframe no entrega nada a una página que no está en su lista',
    pair({ child: inner, childList: (p, c) => [c.url] }, async (p, c) => {
      await use(p, c);
      assert.deepEqual(await p.dl(), []);
    })
  );
  // El mismo mensaje, bien formado, desde un origen de la lista y desde uno que no lo está: solo cambia el origen.
  const fake = "<script>parent.postMessage({__argoz:'demo',t:'push',fp:'abc',ev:'purchase',obj:{event:'falso'},data:{}},'*')</script>";
  test(
    'un mensaje con forma de evento de Argoz desde un origen permitido llega al dataLayer',
    pair({ child: fake }, async p => {
      await p.go();
      assert.deepEqual(await p.dl(), [{ event: 'falso' }, CLEAR]);
    })
  );
  test(
    'un mensaje que imita a Argoz desde un origen no permitido no llega al dataLayer',
    pair({ child: fake, list: () => ['https://otro.test'] }, async p => {
      await p.go();
      assert.deepEqual(await p.dl(), []);
    })
  );
});

describe('ver en el sitio con el panel de depuración', P, () => {
  const pages = { '/': page('<h1>Mat Pro</h1><button id="b">Ver planes</button>') };
  // Abre la página como lo hace el dashboard: elemento marcado, permiso de captura y panel.
  const view = async (s, viewport) => {
    if (viewport) await s.page.setViewportSize(viewport);
    const fp = await s.learn('/', '#b', { event: 'button_click', params: { option: el } });
    s.route('/', { event: 'view_page' });
    await s.go(`/?argoz_debug=1&argoz_cap=permiso&argoz_find=${fp}`, { wait: 1800 });
    return {
      pill: s.page.locator('[data-argoz=panel] .m'),
      win: s.page.locator('[data-argoz=panel] .w'),
      bar: s.page.locator('body > div', { hasText: 'elemento marcado' }).last()
    };
  };
  for (const [name, viewport] of [
    ['escritorio', { width: 1280, height: 720 }],
    ['móvil', { width: 375, height: 700 }]
  ])
    test(
      `el panel espera minimizado y no tapa la barra de captura (${name})`,
      run({ pages }, async s => {
        const { pill, win, bar } = await view(s, viewport);
        assert.equal(await win.isVisible(), false);
        assert.match(await pill.textContent(), /1 evento/, 'el evento de la página ya se registró');
        const clear = async (panel, what) => {
          const a = await panel.boundingBox(),
            b = await bar.boundingBox();
          assert.ok(b.y + b.height <= a.y, `${what}: la barra acaba en ${b.y + b.height} y empieza en ${a.y}`);
        };
        await clear(pill, 'minimizado');
        await s.page.click('#b');
        await pill.click();
        assert.equal(await win.isVisible(), true);
        assert.match(await win.textContent(), /button_click/);
        await clear(win, 'abierto');
      })
    );
  test(
    'sin elemento marcado, el panel se abre con el primer evento',
    run({ pages }, async s => {
      s.route('/', { event: 'view_page' });
      await s.go('/?argoz_debug=1', { wait: 900 });
      assert.equal(await s.page.locator('[data-argoz=panel] .w').isVisible(), true);
    })
  );
  test(
    'ni la barra ni el panel salen en la captura, y vuelven si se cancela',
    run(
      {
        pages,
        init: () =>
          Object.defineProperty(navigator, 'mediaDevices', {
            value: {
              getDisplayMedia: () =>
                new Promise((ok, no) => {
                  window.cancelCapture = no;
                })
            }
          })
      },
      async s => {
        const { pill, bar } = await view(s);
        await bar.locator('button').click();
        assert.deepEqual([await pill.isVisible(), await bar.isVisible()], [false, false]);
        await s.page.evaluate(() => window.cancelCapture(new Error('cancelada')));
        await s.page.locator('text=captura cancelada').waitFor();
        assert.equal(await pill.isVisible(), true);
      }
    )
  );
});

describe('aviso de receta que ya no resuelve', P, () => {
  test(
    'avisa una vez por sesión, con el dato que falta y el contexto actual sin datos personales',
    run({ pages: { '/': page(product.replace('$24.990', 'Escribe a ana@tienda.cl')) } }, async s => {
      const fp = await s.learn('/', '#add', ecommerce('add_to_cart'));
      await s.go();
      await s.page.click('#add');
      await s.page.click('#add');
      await s.go();
      await s.page.click('#add');
      await ms(s, 300);
      assert.equal(s.reports.length, 1);
      const r = s.reports[0];
      assert.equal(r.fp, fp);
      assert.deepEqual(r.missing, ['value']);
      assert.equal(r.ctx.tag, 'button');
      assert.ok(r.ctx.view.length);
      assert.ok(!JSON.stringify(r).includes('ana@'));
    })
  );
  test(
    'sin consentimiento no se avisa de lo que completa la memoria del embudo',
    run(
      {
        pages: {
          '/': page(
            '<h1>Pago</h1>',
            "<script>window.dataLayer=[];(function(){dataLayer.push(arguments)})('consent','default',{analytics_storage:'denied'})</script>"
          )
        }
      },
      async s => {
        s.route('/', { event: 'begin_checkout', kind: 'ecommerce' });
        await s.go('/', { wait: 5800 });
        await s.flush();
        assert.ok(s.sent.some(p => Object.values(p.unresolved).includes(1)));
        assert.deepEqual(s.reports, []);
      }
    )
  );
  test(
    'una receta que funciona no avisa',
    run({ pages: { '/': page(product) } }, async s => {
      await s.learn('/', '#add', ecommerce('add_to_cart'));
      await s.go();
      await s.page.click('#add');
      await ms(s, 300);
      assert.deepEqual(await s.dl(), add());
      assert.deepEqual(s.reports, []);
    })
  );
});
