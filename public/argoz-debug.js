/* Argoz · panel de depuración. Solo se carga con ?argoz_debug=1 (no pesa para los visitantes).
   Estilo de la depuración de GA4 con la línea gráfica del dashboard, aislado en Shadow DOM. Los datos se escriben con textContent.
   argoz.js lo inicia con window.__argozDebug(setHost) y le pasa cada evento con add(label, obj, bad, note). */
(function () {
  var PN = null,
    PW = null,
    PL = null,
    PD = null,
    PM = null,
    PFL = null,
    PE = [],
    PSEL = null,
    PJSON = false,
    PF = 'all';
  var PCSS =
    ':host{all:initial}*{box-sizing:border-box;margin:0}' +
    '.w,.m{position:fixed;left:16px;bottom:16px;z-index:2147483647;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;letter-spacing:-.005em;color:#0a0a0a}' +
    '.w{width:720px;max-width:calc(100vw - 32px);height:min(440px,70vh);display:flex;flex-direction:column;background:#fff;border:1px solid #e5e5e5;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.14),0 1px 2px rgba(0,0,0,.06);overflow:hidden}' +
    '.h{display:flex;align-items:center;gap:8px;padding:10px 10px 10px 14px;border-bottom:1px solid #ebebeb;flex:none}' +
    '.lg{display:flex;align-items:center;gap:7px;font-weight:700;font-size:15px;letter-spacing:-.04em}.lg svg{width:20px;height:20px;fill:#0a0a0a}' +
    '.sub{color:#737373;font-size:12.5px}.g{flex:1}' +
    '.ib{border:0;background:none;height:28px;min-width:28px;padding:0 9px;border-radius:6px;color:#737373;cursor:pointer;font:500 12.5px -apple-system,"Segoe UI",sans-serif}.ib:hover{background:#f4f4f4;color:#0a0a0a}.ib.x{font-size:17px;padding:0}' +
    '.bd{flex:1;display:grid;grid-template-columns:300px minmax(0,1fr);min-height:0}' +
    '.l{overflow:auto;border-right:1px solid #ebebeb;background:#fafafa;padding:8px}' +
    '.it{border:1px solid #ebebeb;background:#fff;border-radius:8px;margin-bottom:8px;cursor:pointer;overflow:hidden}.it:hover{border-color:#d4d4d4}' +
    '.it.on{border-color:#0a0a0a;box-shadow:0 0 0 1px #0a0a0a inset}' +
    '.ih{display:flex;align-items:center;gap:6px;padding:7px 10px;border-bottom:1px solid #f2f2f2;font-size:11.5px;color:#737373}.ih .t{margin-left:auto}' +
    '.in{display:flex;align-items:center;gap:8px;padding:9px 10px}.in .n{flex:1}.in .t{color:#a3a3a3;font-size:11px;white-space:nowrap;flex:none}.ix{color:#a3a3a3;font:12px ui-monospace,Menlo,Consolas,monospace;width:14px;flex:none}' +
    '.n{font:600 13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.b{display:inline-flex;align-items:center;height:18px;padding:0 8px;border-radius:999px;font-size:11.5px;font-weight:500;line-height:1;white-space:nowrap;flex:none;background:#f2f2f2;color:#404040}' +
    '.b.green{background:#e3f5ea;color:#0f6b38}.b.red{background:#fdecec;color:#b42318}.b.amber{background:#fff4d6;color:#7a5000}' +
    '.d{display:flex;flex-direction:column;min-height:0}' +
    '.dh{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #ebebeb;background:#fafafa;flex:none}.dh b{font-weight:600}.dh .c{color:#737373}' +
    '.tg{display:flex;border:1px solid #e5e5e5;border-radius:6px;overflow:hidden;margin-left:auto}.tg button{border:0;background:#fff;height:24px;padding:0 8px;cursor:pointer;color:#737373;font:500 11.5px ui-monospace,Menlo,Consolas,monospace}.tg button.on{background:#f2f2f2;color:#0a0a0a}' +
    '.nt{padding:8px 12px;font-size:12.5px;color:#404040;border-bottom:1px solid #ebebeb;display:flex;gap:8px;align-items:center;flex:none}' +
    '.co{margin:10px 12px 8px;padding:9px 12px;border:1px solid #ebebeb;border-left:3px solid #a3a3a3;border-radius:8px;background:#fff;flex:none}' +
    '.co.green{border-left-color:#18a058}.co.amber{border-left-color:#d98a00}.co.red{border-left-color:#e5484d}' +
    '.co b{display:block;font-weight:600;font-size:12.5px;margin-bottom:1px}.co span{display:block;font-size:12.5px;color:#525252}' +
    '.tb{overflow:auto;flex:1}' +
    '.r{display:grid;grid-template-columns:minmax(120px,42%) 1fr auto;gap:10px;align-items:center;padding:9px 14px;border-bottom:1px solid #f2f2f2}' +
    '.kn{font:500 12.5px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#0a0a0a;display:block}.kh{font-size:11.5px;color:#737373;display:block;margin-top:1px}' +
    '.k{color:#404040;font-size:12.5px;word-break:break-word}.v{font:12.5px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#0a0a0a;word-break:break-word}' +
    '.ty{font:10.5px ui-monospace,Menlo,Consolas,monospace;color:#737373;border:1px solid #e5e5e5;border-radius:4px;padding:1px 5px;background:#fafafa}' +
    'pre{margin:0;padding:12px;font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;color:#0a0a0a}' +
    '.empty{padding:18px 14px;color:#737373;font-size:12.5px}' +
    '.fl{display:flex;gap:10px;padding:0 12px;border-bottom:1px solid #ebebeb;border-right:1px solid #ebebeb;background:#fafafa;flex:none;overflow-x:auto;scrollbar-width:none}.fl::-webkit-scrollbar{display:none}' +
    '.fl button{border:0;background:none;display:flex;align-items:center;gap:6px;padding:9px 0 8px;margin-bottom:-1px;border-bottom:2px solid transparent;font:500 12.5px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#737373;cursor:pointer;white-space:nowrap}' +
    '.fl button:hover{color:#0a0a0a}.fl button.on{color:#0a0a0a;border-bottom-color:#0a0a0a}.fl button i{font-style:normal;font-weight:400;font-size:12px;color:#a3a3a3}.fl button.on i{color:#525252}' +
    '.lc{display:flex;flex-direction:column;min-height:0}.lc .l{flex:1}' +
    '@media (max-width:560px){.bd{grid-template-columns:1fr;grid-template-rows:40% 60%}.l{border-right:0;border-bottom:1px solid #ebebeb}}' +
    '.m{display:none;align-items:center;gap:10px;height:48px;padding:0 20px 0 12px;background:#fff;border:1px solid #e5e5e5;border-radius:999px;box-shadow:0 10px 32px rgba(0,0,0,.16),0 1px 2px rgba(0,0,0,.06);cursor:pointer;font-weight:700;font-size:16px;letter-spacing:-.03em}.m:hover{box-shadow:0 12px 36px rgba(0,0,0,.2)}.m svg{width:26px;height:26px;fill:#0a0a0a}.m span{font-weight:500;color:#525252;font-size:14px;letter-spacing:0;padding-left:10px;border-left:1px solid #ebebeb}';
  var PLOGO =
    '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8"/><path d="M5 16c3-5.3 6.8-8 11-8s8 2.7 11 8c-3 5.3-6.8 8-11 8s-8-2.7-11-8z" fill="#fff"/><circle cx="16" cy="16" r="4.6"/><circle cx="17.6" cy="14.4" r="1.4" fill="#fff"/></svg>';
  var PHINT = {
    section: 'Tipo de página',
    sub_section: 'Zona',
    option: 'Elemento',
    sub_option: 'Detalle',
    element_type: 'Tipo de elemento',
    position: 'Posición',
    target_url: 'Destino',
    status: 'Estado',
    search_term: 'Búsqueda',
    method: 'Método',
    step: 'Paso',
    content_type: 'Tipo de contenido',
    content_id: 'Contenido',
    error_type: 'Tipo de error',
    description: 'Descripción',
    currency: 'Moneda',
    value: 'Valor',
    transaction_id: 'Nº de pedido',
    item_list_name: 'Lista',
    item_list_id: 'Lista (código)',
    tax: 'Impuestos',
    shipping: 'Coste de envío',
    coupon: 'Cupón',
    payment_type: 'Medio de pago',
    shipping_tier: 'Tipo de envío',
    percent_scrolled: 'Porcentaje leído',
    source: 'Origen',
    promotion_name: 'Promoción',
    item_name: 'Producto',
    item_id: 'Código',
    price: 'Precio',
    quantity: 'Cantidad',
    item_category: 'Categoría',
    item_brand: 'Marca',
    item_variant: 'Variante',
    index: 'Posición'
  };
  function pel(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  // Abierto o minimizado: empieza como pastilla y se abre con el primer evento, salvo que quien depura lo haya minimizado.
  function pmin(on, user) {
    PW.style.display = on ? 'none' : 'flex';
    PM.style.display = on ? 'flex' : 'none';
    if (user)
      try {
        sessionStorage.setItem('az_pmin', on ? '1' : '0');
      } catch (e) {}
  }
  function ustate() {
    try {
      return sessionStorage.getItem('az_pmin');
    } catch (e) {
      return null;
    }
  }
  // Parámetros planos como en GA4: ecommerce.items.0.item_name → valor y tipo (str, num, bool, null)
  function pflat(o, pre, out) {
    for (var k in o) {
      var v = o[k],
        p = pre ? pre + '.' + k : k;
      if (v && typeof v === 'object') {
        if (!Object.keys(v).length) out.push([p, Array.isArray(v) ? '[]' : '{}', 'obj']);
        else pflat(v, p, out);
      } else
        out.push([
          p,
          v == null ? 'null' : String(v),
          typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : v == null ? 'null' : 'str'
        ]);
    }
    return out;
  }
  var FILT = [
    [
      'all',
      'Todos',
      function () {
        return true;
      }
    ],
    [
      'sent',
      'Enviados',
      function (e) {
        return e.st[1] === 'Enviado';
      }
    ],
    [
      'pend',
      'Pendientes',
      function (e) {
        return e.st[1] === 'Pendiente';
      }
    ],
    [
      'site',
      'Externos',
      function (e) {
        return e.st[1] === 'Externo';
      }
    ]
  ];
  function prender() {
    if (!PN) return;
    PL.textContent = '';
    PD.textContent = '';
    PFL.textContent = '';
    PM.lastChild.textContent = PE.length + (PE.length === 1 ? ' evento' : ' eventos');
    FILT.forEach(function (f) {
      var n = PE.filter(f[2]).length,
        b = pel('button', PF === f[0] ? 'on' : '', f[1]);
      b.appendChild(pel('i', null, String(n)));
      b.onclick = function () {
        PF = f[0];
        PSEL = null;
        prender();
      };
      PFL.appendChild(b);
    });
    var fn = FILT.filter(function (f) {
        return f[0] === PF;
      })[0][2],
      list = PE.filter(fn);
    if (!list.length) {
      PL.appendChild(pel('div', 'empty', PE.length ? 'Nada en este filtro.' : 'Sin eventos todavía. Navega e interactúa con el sitio.'));
      PD.appendChild(pel('div', 'empty', 'Aquí verás los parámetros de cada evento.'));
      return;
    }
    if (list.indexOf(PSEL) < 0) PSEL = list[0];
    list.forEach(function (e) {
      var it = pel('div', 'it' + (e === PSEL ? ' on' : '')),
        row = pel('div', 'in'); // una sola línea: nº · nombre · estado · hora
      row.appendChild(pel('span', 'ix', String(e.n)));
      row.appendChild(pel('span', 'n', e.name));
      row.appendChild(pel('span', 'b' + (e.st[0] ? ' ' + e.st[0] : ''), e.st[1]));
      var tm = pel('span', 't', e.hm);
      tm.title = e.t;
      row.appendChild(tm);
      it.appendChild(row);
      it.onclick = function () {
        PSEL = e;
        prender();
      };
      PL.appendChild(it);
    });
    var e = PSEL,
      rows = pflat(e.show, '', []),
      dh = pel('div', 'dh');
    dh.appendChild(pel('b', null, 'Parámetros del evento'));
    dh.appendChild(pel('span', 'c', '(' + rows.length + ')'));
    var tg = pel('div', 'tg'),
      b1 = pel('button', PJSON ? '' : 'on', 'tabla'),
      b2 = pel('button', PJSON ? 'on' : '', '{ }');
    b1.title = 'Ver como tabla';
    b2.title = 'Ver como JSON';
    b1.onclick = function () {
      PJSON = false;
      prender();
    };
    b2.onclick = function () {
      PJSON = true;
      prender();
    };
    tg.appendChild(b1);
    tg.appendChild(b2);
    dh.appendChild(tg);
    PD.appendChild(dh);
    if (e.note) {
      var TT = {
          'Externo': 'Externo',
          'Pendiente': 'Pendiente',
          'En espera': 'Esperando',
          'Incompleto': 'Incompleto',
          'Bloqueado': 'Bloqueado',
          'Omitido': 'Omitido',
          'Enviado': 'Enviado'
        },
        co = pel('div', 'co' + (e.st[0] ? ' ' + e.st[0] : ''));
      co.appendChild(pel('b', null, TT[e.st[1]] || e.st[1]));
      co.appendChild(pel('span', null, e.note));
      PD.appendChild(co);
    }
    var tb = pel('div', 'tb');
    if (PJSON) tb.appendChild(pel('pre', null, JSON.stringify(e.show, null, 2)));
    else if (!rows.length) tb.appendChild(pel('div', 'empty', 'Sin parámetros.'));
    else
      rows.forEach(function (r) {
        var x = pel('div', 'r'),
          kc = pel('span'),
          pr = r[0].split('.'),
          last = pr[pr.length - 1],
          ii = pr.indexOf('items'),
          num = ii >= 0 && /^\d+$/.test(pr[ii + 1]) ? +pr[ii + 1] + 1 : 0;
        // Columna de parámetros: nombre corto (sin ecommerce., event_data., items.0.) y ayuda en lenguaje simple debajo
        var hint = PHINT[last] || { event_name: 'Nombre del evento' }[last] || '';
        if (num) hint = last === 'item_name' ? 'Nombre del producto ' + num : hint ? hint + ' del producto ' + num : 'Producto ' + num;
        kc.appendChild(pel('span', 'kn', last));
        if (hint) kc.appendChild(pel('span', 'kh', hint));
        x.appendChild(kc);
        x.appendChild(pel('span', 'v', r[1]));
        x.appendChild(pel('span', 'ty', r[2]));
        tb.appendChild(x);
      });
    PD.appendChild(tb);
  }
  function pinit() {
    if (PN || !document.body) return;
    PN = document.createElement('div');
    PN.setAttribute('data-argoz', 'panel');
    var sh = PN.attachShadow ? PN.attachShadow({ mode: 'open' }) : PN;
    var st = document.createElement('style');
    st.textContent = PCSS;
    sh.appendChild(st);
    PW = pel('div', 'w');
    var h = pel('div', 'h'),
      lg = pel('div', 'lg');
    lg.innerHTML = PLOGO;
    lg.appendChild(pel('span', null, 'argoz'));
    h.appendChild(lg);
    h.appendChild(pel('span', 'g'));
    var cl = pel('button', 'ib', 'Limpiar');
    cl.title = 'Borrar la lista';
    cl.onclick = function () {
      PE = [];
      PSEL = null;
      prender();
    };
    var mn = pel('button', 'ib x', '–');
    mn.title = 'Minimizar';
    mn.onclick = function () {
      pmin(true, 1);
    };
    var cx = pel('button', 'ib x', '×');
    cx.title = 'Cerrar (vuelve con ?argoz_debug=1)';
    cx.onclick = function () {
      PN.style.display = 'none';
    };
    h.appendChild(cl);
    h.appendChild(mn);
    h.appendChild(cx);
    PW.appendChild(h);
    var bd = pel('div', 'bd'),
      lc = pel('div', 'lc');
    PFL = pel('div', 'fl');
    PL = pel('div', 'l');
    PD = pel('div', 'd');
    lc.appendChild(PFL);
    lc.appendChild(PL);
    bd.appendChild(lc);
    bd.appendChild(PD);
    PW.appendChild(bd);
    sh.appendChild(PW);
    PM = pel('div', 'm');
    PM.innerHTML = PLOGO;
    PM.appendChild(document.createTextNode('argoz'));
    PM.appendChild(pel('span'));
    PM.onclick = function () {
      pmin(false, 1);
    };
    sh.appendChild(PM);
    document.body.appendChild(PN);
    if (SETHOST) SETHOST(PN);
    pmin(ustate() !== '0');
    prender();
  }
  var SETHOST = null,
    NUM = 0;
  // Estados (mismo vocabulario y colores que el dashboard). Rojo = problema de medición; gris = no se envía a propósito o es del sitio.
  function add(label, obj, bad, note) {
    try {
      pinit();
      if (!PN) return;
      PN.style.display = '';
      var why0 = obj && (obj.motivo || ''),
        st2 =
          label === 'sitio'
            ? ['', 'Externo']
            : bad
              ? obj && obj.faltan
                ? ['red', 'Incompleto']
                : /l[ií]mite/.test(why0)
                  ? ['red', 'Bloqueado']
                  : ['', 'Omitido']
              : label === 'push'
                ? ['green', 'Enviado']
                : label === 'espera'
                  ? ['', 'En espera']
                  : ['amber', 'Pendiente'];
      if (obj && obj.estado && !obj.motivo) obj.motivo = 'la petición respondió ' + obj.estado;
      var reason =
          obj &&
          (obj.faltan ? 'Falta: ' + obj.faltan.join(', ') : obj.motivo ? obj.motivo.charAt(0).toUpperCase() + obj.motivo.slice(1) : ''),
        pend = st2[1] === 'Pendiente',
        show = {};
      if (obj) for (var k in obj) if (!/^(no_emitido|motivo|faltan|estado)$/.test(k)) show[k] = obj[k];
      var first = !PE.length;
      PE.unshift({
        n: ++NUM,
        st: st2,
        name: (obj && (obj.event_name || obj.no_emitido || obj.event)) || 'evento',
        t: new Date().toLocaleTimeString(),
        hm: (function (d) {
          return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
        })(new Date()),
        show: show,
        note: [reason, note, pend ? 'Se enviará al aprobarlo.' : '', label === 'sitio' ? 'Viene de GTM o un plugin, no de Argoz.' : '']
          .filter(Boolean)
          .join(' · ')
      });
      if (PE.length > 40) PE.pop();
      PSEL = PE[0];
      // Desde "Ver en el sitio" sigue como pastilla: abierto taparía el elemento marcado.
      if (first && ustate() !== '1' && !/[?&]argoz_find=/.test(location.search)) pmin(false);
      prender();
    } catch (e) {}
  }
  window.__argozDebug = function (setHost) {
    SETHOST = setHost;
    if (document.body) pinit();
    else document.addEventListener('DOMContentLoaded', pinit);
    return { add: add };
  };
})();
