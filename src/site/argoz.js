// Argoz: script genérico. Percibe y envía en bruto; la IA (backend) interpreta. Aplica recetas aprobadas.
// Este es el fuente. Lo que se sirve, public/argoz.js, se genera minificado con `npm run build`: no se edita a mano.
(function () {
  var scriptTag = document.currentScript || document.querySelector('script[src*="argoz.js"]');
  if (!scriptTag || !scriptTag.src) {
    return;
  }
  var apiOrigin = new URL(scriptTag.src).origin,
    siteId = scriptTag.getAttribute('data-site') || 'demo',
    debugOn = (function () {
      try {
        var match = location.search.match(/argoz_debug(=(\w*))?/);
        if (match) {
          if (match[2] === '0') {
            sessionStorage.removeItem('az_dbg');
          } else {
            sessionStorage.setItem('az_dbg', '1');
          }
        }
        return sessionStorage.getItem('az_dbg') === '1';
      } catch (e) {
        return /argoz_debug/.test(location.search);
      }
    })() /* el debug se mantiene en la sesión; ?argoz_debug=0 lo apaga */,
    active = scriptTag.getAttribute('data-consent') !== 'wait',
    recipeSet = { recipes: {}, saturated: [], config: {} },
    SATURATED = {},
    pendingItems = {},
    fireCounts = {},
    coveredCounts = {},
    unresolvedCounts = {},
    sessionSteps = [],
    seenKeys = {},
    recentRequests = [],
    pageInventory = null,
    sentOnce = 0,
    hasChanges = 0,
    lastAction = null;
  var INSTALLED = (window.__argoz = window.__argoz || {});
  if (INSTALLED[siteId]) {
    return;
  }
  INSTALLED[siteId] = 1; // instalado dos veces (GTM y HTML): solo trabaja el primero
  var log = function () {
    debugOn && console.log.apply(console, ['[argoz]'].concat([].slice.call(arguments)));
  };
  // Panel de depuración: vive en argoz-debug.js y solo se carga con ?argoz_debug=1 (no pesa para los visitantes).
  // Mientras carga, los eventos esperan en cola. panelNode = el panel (sus clics y textos no cuentan como del sitio).
  var panelNode = null,
    PANEL_API = null,
    panelQueue = [];
  function panel(label, obj, bad, note) {
    if (!debugOn) {
      return;
    }
    if (PANEL_API) {
      PANEL_API.add(label, obj, bad, note);
    } else if (panelQueue.length < 50) {
      panelQueue.push([label, obj, bad, note]);
    }
  }
  if (debugOn) {
    try {
      var debugScript = document.createElement('script');
      debugScript.src = apiOrigin + '/argoz-debug.js';
      debugScript.async = true;
      debugScript.onload = function () {
        if (!window.__argozDebug) {
          return;
        }
        PANEL_API = window.__argozDebug(function (node) {
          panelNode = node;
        });
        panelQueue.forEach(function (queued) {
          PANEL_API.add.apply(null, queued);
        });
        panelQueue = [];
      };
      (document.head || document.documentElement).appendChild(debugScript);
    } catch (e) {}
  }
  window.dataLayer = window.dataLayer || [];
  // Eventos que el sitio ya envía al dataLayer (GTM, plugins): solo el nombre, para avisar de duplicados en el dashboard.
  var siteEventSeen = {},
    SITE_LAST = {},
    ownEventLast = {},
    SITE_NEW_EVENTS = [],
    OWN_SET = typeof WeakSet !== 'undefined' ? new WeakSet() : null,
    dlIndex = 0,
    dlLastItem = null,
    consentState = null,
    regionalDefaults = 0; // dlLastItem: último elemento revisado (GTM recorta el dataLayer y mueve los índices). consentState: último consentimiento visto. regionalDefaults: solo hay valores por defecto con reglas por región, y no se sabe cuál es la del visitante
  function dlEventName(entry) {
    try {
      if (!entry || typeof entry !== 'object') {
        return null;
      }
      if (entry[0] === 'event' && typeof entry[1] === 'string') {
        return entry[1];
      }
      var eventName = entry.event;
      return typeof eventName === 'string' && !/^gtm\./.test(eventName) ? eventName : null;
    } catch (e) {
      return null;
    }
  }
  // Estructura de un evento = nombres de sus parámetros (nunca valores), sin el envoltorio (ecommerce / event_data).
  function dlParamNames(entry) {
    try {
      var payload = entry[0] === 'event' ? entry[2] || {} : entry,
        source =
          payload.ecommerce && typeof payload.ecommerce === 'object'
            ? payload.ecommerce
            : payload.event_data && typeof payload.event_data === 'object'
              ? payload.event_data
              : payload,
        names = [];
      for (var name in source) {
        if (name !== 'event' && name !== 'event_name' && name !== 'source' && name.indexOf('gtm.') !== 0) {
          names.push(name);
        }
      }
      return names.sort();
    } catch (e) {
      return [];
    }
  }
  function ownParamNames(data) {
    return Object.keys(data || {})
      .filter(function (name) {
        return name !== 'source';
      })
      .sort();
  }
  function scanDataLayer() {
    try {
      var layer = window.dataLayer;
      if (dlIndex && layer[dlIndex - 1] !== dlLastItem) {
        dlIndex = layer.lastIndexOf(dlLastItem) + 1;
      }
      while (dlIndex < layer.length) {
        var next = (dlLastItem = layer[dlIndex++]);
        if (next && next[0] === 'consent' && next[2] && next[2].analytics_storage) {
          consentState = next[2].analytics_storage === 'granted';
          if (next[1] === 'update') {
            regionalDefaults = 0;
          } else if (next[2].region) {
            regionalDefaults = 1;
          }
        }
        if (OWN_SET && next && typeof next === 'object' && OWN_SET.has(next)) {
          continue;
        }
        var name = dlEventName(next);
        if (!name || name.length > 60) {
          continue;
        }
        var keys = dlParamNames(next),
          signature = name + '|' + keys.join(',');
        SITE_LAST[name] = { t: Date.now(), k: keys };
        if (!siteEventSeen[signature]) {
          siteEventSeen[signature] = 1;
          SITE_NEW_EVENTS.push({ n: name, k: keys });
          hasChanges = 1;
        }
        if (requiredParams.hasOwnProperty(name) && adoptQueue.length < 50) {
          adoptQueue.push({ n: name, x: next });
        }
        if (debugOn) {
          try {
            var copy = {};
            if (next[0] === 'event') {
              copy.event = next[1];
              if (next[2] && typeof next[2] === 'object') {
                for (var key in next[2]) {
                  copy[key] = next[2][key];
                }
              }
            } else {
              for (var key2 in next) {
                if (key2.indexOf('gtm.') !== 0) {
                  copy[key2] = next[key2];
                }
              }
            }
            var ownLast = ownEventLast[name],
              duplicated = ownLast && Date.now() - ownLast.t < 5000 && ownLast.k.join() === keys.join();
            panel(
              'sitio',
              JSON.parse(JSON.stringify(copy)),
              0,
              duplicated
                ? 'Argoz también lo envió hace un momento: llegó duplicado. Descártalo en el dashboard.'
                : ''
            );
          } catch (er) {}
        }
      }
    } catch (e) {}
  }
  // Protección: si el sitio acaba de enviar el mismo evento con la misma estructura, Argoz no envía el suyo (opción dedupe_site, activa por defecto).
  // since (solo "adopt"): desde cuándo cuenta lo que envió el sitio.
  function siteAlreadySent(names, data, since) {
    if ((recipeSet.config || {}).dedupe_site === false) {
      return false;
    }
    scanDataLayer();
    for (var i = 0; i < names.length; i++) {
      var siteLast = SITE_LAST[names[i]];
      if (
        siteLast &&
        (isAdoptPolicy()
          ? siteLast.t >= since
          : Date.now() - siteLast.t < 3000 && siteLast.k.join() === ownParamNames(data).join())
      ) {
        return true;
      }
    }
    return false;
  }
  // Política "adopt": manda el evento del sitio, aunque lleve otros parámetros. Argoz espera un momento antes de enviar el suyo, por si el
  // del sitio llega después, y guarda lo que el sitio publica en la memoria del embudo para completar los pasos siguientes.
  var adoptQueue = [],
    deferredPushes = [];
  function isAdoptPolicy() {
    return (recipeSet.config || {}).duplicate_policy === 'adopt' && !!OWN_SET;
  }
  function adoptSiteEvents() {
    scanDataLayer();
    if (!active || !ready) {
      return;
    }
    var queued = adoptQueue;
    adoptQueue = [];
    if (isAdoptPolicy()) {
      queued.forEach(function (siteEvent) {
        try {
          var ownLast = ownEventLast[siteEvent.n];
          if (ownLast && Date.now() - ownLast.t < 5000) {
            return;
          }
          var body = siteEvent.x[0] === 'event' ? siteEvent.x[2] || {} : siteEvent.x,
            source = isObject(body.ecommerce)
              ? body.ecommerce
              : isObject(body.event_data)
                ? body.event_data
                : body,
            data = {};
          for (var key in source) {
            if (key === 'event' || sensitiveName.test(key) || key.indexOf('gtm.') === 0) {
              continue;
            }
            var value = tidy(key, cleanDeep(source[key], key, 0));
            if (key === 'items' && Array.isArray(value)) {
              value = value.filter(isObject).map(function (item) {
                for (var field in item) {
                  item[field] = tidy(field, item[field]);
                }
                return item;
              });
            }
            if (value != null) {
              data[key] = value;
            }
          }
          if (data.transaction_id != null && hasConsent()) {
            isDuplicateTransaction(siteEvent.n, data);
          }
          remember(siteEvent.n, data);
        } catch (e) {}
      });
    }
  } // su compra queda anotada: Argoz no la repite
  setInterval(adoptSiteEvents, 2000);
  window.addEventListener('pagehide', function () {
    if (heldPushes) {
      releaseHeld();
    }
    deferredPushes.slice().forEach(function (deferred) {
      deferred();
    });
    adoptSiteEvents();
  });
  // Consentimiento: Consent Mode de Google y CMPs comunes. Sin consentimiento de analítica no se guarda memoria del embudo ni se
  // envían muestras de valores (los pushes al dataLayer siguen: GTM aplica el consentimiento a sus etiquetas).
  // data-consent="strict" (o la opción del dashboard): si no se reconoce el estado, se asume que NO hay consentimiento.
  // cmpState: true/false si el sitio dice su estado; null si no se reconoce ninguno.
  function cmpState() {
    scanDataLayer();
    var state = regionalDefaults ? null : consentState; // con reglas por región no se sabe cuál es la del visitante hasta que responde
    if (state === null && typeof window.OnetrustActiveGroups === 'string') {
      state = /,C0002,/.test(',' + window.OnetrustActiveGroups + ',');
    }
    if (state === null && window.Cookiebot && window.Cookiebot.consent) {
      state = !!window.Cookiebot.consent.statistics;
    }
    if (state === null && window.CookieConsent && window.CookieConsent.consent) {
      state = !!window.CookieConsent.consent.statistics;
    }
    return state;
  }
  function hasConsent() {
    try {
      var state = cmpState();
      if (state !== null) {
        return state;
      }
      return !(
        regionalDefaults ||
        scriptTag.getAttribute('data-consent') === 'strict' ||
        (recipeSet.config && recipeSet.config.consent === 'strict')
      );
    } catch (e) {
      return true;
    }
  }
  function start() {
    if (!active) {
      active = true;
      onRoute();
    }
  } // la página ya cargada también cuenta
  window.addEventListener('argoz:consent', start);
  // data-consent="wait": empieza cuando el gestor de consentimiento del sitio acepta la analítica, o con argoz:consent.
  if (!active)
    var consentWait = setInterval(function () {
      try {
        if (!active && cmpState() === true) {
          start();
        }
      } catch (e) {}
      if (active) {
        clearInterval(consentWait);
      }
    }, 300);
  var sessionId = 'x',
    stepCount = 0;
  try {
    sessionId = sessionStorage.getItem('az_s');
    if (!sessionId) {
      sessionId = Math.random().toString(36).slice(2);
      sessionStorage.setItem('az_s', sessionId);
    }
    stepCount = +sessionStorage.getItem('az_n') || 0;
  } catch (e) {}
  // Datos personales: correo; nombre tras un saludo; dirección; RUT/documento; teléfono (≥9 dígitos, que no sea fecha ni número con
  // puntos de miles como 1.299.990).
  var piiRules = [
    [/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]'],
    [
      /((?:[Hh]ola|[Gg]racias|[Bb]ienvenid[oa]s?|[Hh]i|[Hh]ello|[Tt]hanks|[Tt]hank you|[Ww]elcome)[,!¡]?\s+)([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){0,2})/g,
      '$1[nombre]'
    ], // "Gracias, Juan Pérez"
    [
      /\b(calle|av\.?|avda\.?|avenida|pasaje|pje\.?|camino|street|st\.|avenue|ave\.?|road|rd\.)\s+[^\d,\n]{2,40}?\s*#?\s*\d{1,5}\b/gi,
      '[dirección]'
    ],
    [/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, '[id]'], // RUT / documentos con dígito verificador
    [
      /\+?\d[\d\s().-]{7,}\d/g,
      function (match) {
        var trimmed = match.trim();
        return match.replace(/\D/g, '').length < 9 ||
          /^\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}$/.test(trimmed) ||
          /^\d{1,3}(\.\d{3})+$/.test(trimmed)
          ? match
          : '[phone]';
      }
    ]
  ];
  function scrub(value) {
    if (typeof value !== 'string') {
      return value;
    }
    piiRules.forEach(function (rule) {
      value = value.replace(rule[0], rule[1]);
    });
    return value.slice(0, 100);
  }
  // scrub forma parte de la huella (textos), así que no se cambia. Lo que sale del navegador pasa además por aquí: correos en una URL o
  // cortados al final, y documentos con su etiqueta ("DNI: 45678912").
  var PII_OUT = piiRules.concat([
    [/[\w.+-]+%40[\w.%-]+/gi, '[email]'],
    [/[\w.+-]+@[\w.-]*$/, '[email]'],
    [
      /\b(dni|rut|c[eé]dula|nif|nie|ruc|cpf|cnpj|curp|cuit|cuil|pasaporte|passport)(\s*(?:n[°ºo.]*)?\s*[:#]?\s*)[A-Z]{0,4}\d[\w.-]{4,}/gi,
      '$1$2[id]'
    ],
    [/\b(run|documento)(\s*(?:n[°ºo.]+\s*:?|[:#])\s*)[A-Z]{0,4}\d[\w.-]{4,}/gi, '$1$2[id]']
  ]); // palabras comunes: solo con separador
  function mask(value) {
    if (typeof value !== 'string') {
      return value;
    }
    PII_OUT.forEach(function (rule) {
      value = value.replace(rule[0], rule[1]);
    });
    return value;
  }
  // Identificadores (GA4): un número largo es un id, no un teléfono, salvo que la página lo muestre como teléfono o venga escrito como tal
  // (con +, espacios o paréntesis). Si lo leído lleva un dato personal, no hay id.
  var idKeys = /^(transaction_id|item_id|item_list_id|promotion_id|location_id)$/;
  var telCache = null; // textos de teléfono de la página: se reutilizan un momento (una lista lee muchos ids seguidos)
  function looksLikePhone(value) {
    var digitRuns = value.replace(/[-\/]/g, '').match(/\d{9,15}/g);
    if (!digitRuns) {
      return false;
    }
    if (!telCache || Date.now() - telCache.at > 500) {
      telCache = {
        at: Date.now(),
        t: document.body.innerText,
        l: [].map
          .call(document.querySelectorAll('a[href^="tel:"],a[href*="wa.me/"]'), function (link) {
            return link.getAttribute('href').replace(/\D/g, '');
          })
          .filter(function (digits) {
            return digits.length >= 8;
          })
      };
    }
    return digitRuns.some(function (run) {
      return (
        telCache.l.some(function (digits) {
          return digits.slice(-run.length) === run || run.slice(-digits.length) === digits;
        }) ||
        new RegExp(
          '(?:\\+\\d{0,3}[\\s().-]*|(?:^|[^a-zà-ÿ])(?:tel[eé]fono|tel|phone|fono|celular|m[oó]vil|whatsapp)[\\s:.#°º+-]*)' +
            run.split('').join('[\\s().-]*') +
            '(?!\\d)',
          'i'
        ).test(telCache.t + '\n' + value)
      );
    });
  }
  // Un id es una sola pieza, con o sin rótulo delante ("Pedido 123"): con letras, o solo cifras en uno o dos grupos (2024-000123).
  // Tres grupos cortos (987-654-321) se escriben así en los teléfonos.
  function cleanId(value) {
    var text = String(value).trim(),
      piece = (text.match(/^(?:[^\d@+()]*[\s:#.])?([\w#\/-]+)$/) || [])[1] || (/\s/.test(text) ? '' : text),
      digitCount = piece.replace(/\D/g, '').length;
    if (
      !/[+()@]/.test(text) &&
      piece &&
      (/[A-Za-z]/.test(piece) ||
        digitCount > 15 ||
        (/^[\d#\/-]+$/.test(piece) && piece.split(/[-\/]/).filter(Boolean).length < 3))
    ) {
      for (var i = 0, masked = text; i < PII_OUT.length; i++) {
        if (PII_OUT[i] !== piiRules[piiRules.length - 1]) {
          masked = masked.replace(PII_OUT[i][0], PII_OUT[i][1]);
        }
      }
      return masked !== text || looksLikePhone(text)
        ? null
        : typeof value === 'string'
          ? text.slice(0, 100)
          : value;
    }
    return mask(text) === text ? text.slice(0, 100) : null;
  }
  // Valor que va a un parámetro (param = su nombre). Los numéricos se convierten después (tidy): ahí un precio largo no es un teléfono.
  function cleanValue(param, value) {
    if (typeof value === 'function') {
      return null;
    }
    if (idKeys.test(param)) {
      return cleanId(value);
    }
    if (typeof value === 'string') {
      return numericParams.test(param) ? value : mask(value).slice(0, 100);
    }
    return typeof value === 'number' &&
      value % 1 === 0 &&
      !numericParams.test(param) &&
      mask(String(value)) !== String(value)
      ? mask(String(value))
      : value;
  }
  // Objetos y listas leídos del sitio (variable global, almacenamiento, JSON-LD): se limpian por dentro y sin claves sensibles.
  function cleanDeep(value, param, depth) {
    if (value == null) {
      return value;
    }
    if (typeof value !== 'object') {
      return typeof value === 'string' && numericParams.test(param)
        ? param !== 'value' && /^[\d.,\s]+$/.test(value)
          ? value
          : mask(value).slice(0, 100)
        : cleanValue(param, value);
    }
    if (depth > 5 || value.nodeType || value === window) {
      return null;
    }
    if (Array.isArray(value)) {
      return value.slice(0, 200).map(function (entry) {
        return cleanDeep(entry, param, depth + 1);
      });
    }
    var out = {},
      count = 0;
    for (var key in value) {
      if (count++ > 60) {
        break;
      }
      if (!sensitiveName.test(key) && typeof value[key] !== 'function') {
        out[mask(key)] = cleanDeep(value[key], key, depth + 1);
      }
    }
    return out;
  }
  function hash(text) {
    for (var acc = 5381, i = 0; i < text.length; i++) {
      acc = ((acc * 33) ^ text.charCodeAt(i)) >>> 0;
    }
    return acc.toString(36);
  }
  // Texto visible; si es un icono (menos de 3 letras) vale más su aria-label/title, y en imágenes su alt.
  function visibleText(el) {
    var text = String(el.innerText || el.value || '')
        .replace(/\s+/g, ' ')
        .trim(),
      label = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'));
    if ((!text || text.replace(/[^\wÀ-ÿ]/g, '').length < 3) && label) {
      text = label;
    }
    if (!text && el.tagName === 'IMG') {
      text = el.alt || '';
    }
    if (!text && el.querySelector) {
      var img = el.querySelector('img[alt]');
      if (img) {
        text = img.alt;
      }
    }
    return String(text).replace(/\s+/g, ' ').trim().slice(0, 60);
  }
  function queryOne(selector) {
    try {
      return document.querySelector(selector);
    } catch (e) {}
  }
  function isIgnoredPath() {
    var patterns = (recipeSet.config && recipeSet.config.ignore) || [],
      path = routeOf(location.pathname);
    return patterns.some(function (pattern) {
      return new RegExp(
        '^' +
          pattern
            .split('*')
            .map(function (part) {
              return part.replace(/[^\w\/:-]/g, '\\$&');
            })
            .join('.*') +
          '$'
      ).test(path);
    });
  }
  function routeOf(path) {
    path = path
      .replace(/\/(\d[\w-]*|[0-9a-f]{8}-[0-9a-f-]{27})/gi, '/:id')
      .replace(/^\/(es|en|pt|fr|de|it|nl|ca|eu|gl)(-[a-z]{2})?(?=\/|$)/i, '/:lang');
    var templates = (recipeSet && recipeSet.config && recipeSet.config.templates) || [];
    for (var i = 0; i < templates.length; i++) {
      var template = templates[i],
        rest = path.slice(template.length);
      if (path.indexOf(template) === 0 && rest && rest.indexOf('/') < 0 && rest !== ':item') {
        return template + ':item';
      }
    }
    return path;
  }
  // ---- ojos: red (método, ruta y estado; nunca contenido) ----
  // recordRequest: cada petición vista (método, ruta, estado; nunca contenido). Llega por el interceptor de fetch/XHR o, si la app guardó su propio
  // fetch o usa otra vía, por PerformanceObserver (método '?'). Se deduplica por URL para no contarla dos veces.
  var requestSeenAt = {};
  // Ruta de una petición sin sus identificadores (/api/orders/123 → /api/orders/:id): así se reconoce la próxima vez y el id no se envía.
  function normalizePath(path) {
    return path.charAt(0) !== '/'
      ? mask(path)
      : mask(
          path
            .split('/')
            .map(function (segment) {
              return /^\d/.test(segment) ||
                /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(segment) ||
                (segment.length >= 8 && (segment.match(/\d/g) || []).length >= 3)
                ? ':id'
                : segment;
            })
            .join('/')
        );
  }
  function recordRequest(method, url, status, fromObserver) {
    try {
      var parsed = new URL(url, location.href);
      if (parsed.origin === apiOrigin && /^\/(collect|recipes|report)/.test(parsed.pathname)) {
        return;
      }
      if (fromObserver) {
        if (requestSeenAt[parsed.href] && Date.now() - requestSeenAt[parsed.href] < 5000) {
          return;
        }
      } else {
        requestSeenAt[parsed.href] = Date.now();
      }
      var path = parsed.host === location.host ? normalizePath(parsed.pathname) : mask(parsed.host);
      recentRequests.push({ m: String(method).toUpperCase(), p: path, s: status, t: Date.now() });
      if (recentRequests.length > 30) {
        recentRequests.shift();
      }
      confirmWaiting(String(method).toUpperCase(), path, status);
    } catch (e) {}
  }
  try {
    new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (entry) {
        if (/^(fetch|xmlhttprequest|beacon|other)$/.test(entry.initiatorType) && entry.responseStatus) {
          setTimeout(function () {
            recordRequest('?', entry.name, entry.responseStatus, 1);
          }, 60);
        }
      });
    }).observe({ type: 'resource', buffered: false });
  } catch (e) {}
  // ---- confirmación de conversiones (cualquier stack) ----
  // Una acción-conversión no se envía al hacer clic: espera a que la petición que la confirma responda 2xx. Si además hay texto de éxito
  // (ok), exige que ese texto APAREZCA en pantalla después (muchos backends —WordPress, CF7, GraphQL— responden 200 aunque fallen).
  var WAITING = [];
  function countMatches(pattern) {
    try {
      return (document.body.innerText.match(new RegExp(pattern, 'gi')) || []).length;
    } catch (e) {
      return 0;
    }
  }
  // Textos que aparecen o cambian mientras hay conversiones esperando: confirma aunque el aviso nuevo reemplace a uno igual.
  var freshTexts = [],
    TEXT_WAITERS = 0;
  try {
    new MutationObserver(function (mutations) {
      if (!WAITING.length && !TEXT_WAITERS) {
        return;
      }
      var now = Date.now();
      mutations.forEach(function (mutation) {
        var node = mutation.type === 'characterData' ? mutation.target.parentElement : mutation.target;
        if (node && node.nodeType === 1 && node !== panelNode && !(panelNode && panelNode.contains(node))) {
          var text = (node.innerText || '').slice(0, 300);
          if (text) {
            freshTexts.push({ t: text, at: now });
          }
        }
      });
      if (freshTexts.length > 80) {
        freshTexts = freshTexts.slice(-80);
      }
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden']
    });
  } catch (e) {}
  // El texto de éxito se compara también sin puntuación ("Gracias, revisa…" = "gracias revisa…").
  function stripPunctuation(text) {
    return String(text)
      .replace(/[^\w\sÀ-ÿ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function freshTextMatches(pattern, since) {
    try {
      var regex = new RegExp(pattern, 'i');
      return freshTexts.some(function (fresh) {
        return fresh.at >= since && (regex.test(fresh.t) || regex.test(stripPunctuation(fresh.t)));
      });
    } catch (e) {
      return false;
    }
  }
  // Una respuesta confirma una acción por receta. Si hay varias esperas iguales (doble clic, reenvío impaciente) y salió bien, cuenta una;
  // en el carrito cada clic suma, así que las demás esperan su propia respuesta. Si falla, solo se descarta la más antigua.
  function confirmWaiting(method, path, status) {
    var now = Date.now(),
      used = {},
      confirmed = [],
      succeeded = status >= 200 && status < 300;
    WAITING = WAITING.filter(function (waiting) {
      if (now - waiting.t > 20000) {
        log('no emitido: sin respuesta', waiting.obj);
        return false;
      }
      if (normalizePath(waiting.c.p) !== path || (method !== '?' && waiting.c.m && waiting.c.m !== method)) {
        return true;
      }
      if (used[waiting.fp]) {
        return !succeeded || /^(add_to|remove_from)_cart$/.test(waiting.ev);
      }
      used[waiting.fp] = 1;
      confirmed.push(waiting);
      return false;
    });
    confirmed.forEach(function (waiting) {
      if (!(status >= 200 && status < 300)) {
        log('no emitido: la petición falló', status);
        panel(
          'push',
          { no_emitido: waiting.obj.event_name || waiting.obj.event, estado: status },
          1,
          'la petición falló'
        );
        return;
      }
      if (!waiting.c.ok) {
        return emit(
          waiting.fp,
          waiting.re ? waiting.re() : waiting.obj,
          waiting.ev,
          waiting.data,
          waiting.since
        );
      }
      TEXT_WAITERS++;
      var tries = 0,
        timer = setInterval(function () {
          if (freshTextMatches(waiting.c.ok, waiting.t) || countMatches(waiting.c.ok) > waiting.base) {
            clearInterval(timer);
            TEXT_WAITERS--;
            emit(
              waiting.fp,
              waiting.re ? waiting.re() : waiting.obj,
              waiting.ev,
              waiting.data,
              waiting.since
            );
          } else if (++tries > 25) {
            clearInterval(timer);
            TEXT_WAITERS--;
            log('no emitido: respuesta 2xx pero sin mensaje de éxito');
            panel(
              'push',
              { no_emitido: waiting.obj.event_name || waiting.obj.event, motivo: 'sin mensaje de éxito' },
              1,
              'sin confirmación visible'
            );
          }
        }, 150);
    });
  }
  // ---- memoria del embudo (solo en el navegador del visitante, sessionStorage; nunca se envía a Argoz) ----
  // Guarda los últimos valores de cada parámetro de ecommerce y el carrito acumulado con los add_to_cart.
  // Si a un paso posterior (begin_checkout, view_cart, purchase…) le falta un dato obligatorio en su página, se completa desde aquí.
  // El embudo real no es lineal (comprar directo, volver atrás, quitar productos, otra pestaña): nada depende del orden.
  // Se guarda lo último de cada evento con su hora y el carrito; al completar se usa lo MÁS RECIENTE y lo de la página siempre manda.
  // localStorage (compartido entre pestañas del sitio), caduca a las 24 h y se vacía al comprar. Nunca sale del navegador.
  var laterSteps = /^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/,
    memoryKey = 'az_mem_' + siteId;
  function loadMemory() {
    try {
      var funnelMemory = JSON.parse(localStorage.getItem(memoryKey));
      if (funnelMemory && Date.now() - funnelMemory.t < 864e5) {
        return funnelMemory;
      }
    } catch (e) {}
    return { t: Date.now(), cart: [], ev: {}, cur: null };
  }
  function memorySave(memory) {
    try {
      memory.t = Date.now();
      localStorage.setItem(memoryKey, JSON.stringify(memory));
    } catch (e) {}
  }
  function sumItems(items) {
    var total = 0;
    for (var i = 0; i < items.length; i++) {
      if (typeof items[i].price !== 'number') {
        return null;
      }
      total += items[i].price * (items[i].quantity || 1);
    }
    return total;
  }
  function remember(event, data) {
    if (!event || !data || !hasConsent()) {
      return;
    }
    try {
      var funnelMemory = loadMemory(),
        copy = {},
        param;
      for (param in data) {
        if (param !== 'source' && param !== 'transaction_id') {
          copy[param] = data[param];
        }
      }
      funnelMemory.ev[event] = { d: copy, t: Date.now() };
      if (typeof data.currency === 'string') {
        funnelMemory.cur = data.currency;
      }
      var itemKey = function (item) {
        return item.item_id || item.item_name;
      };
      if (event === 'add_to_cart' && data.items) {
        data.items.forEach(function (item) {
          var found = funnelMemory.cart.filter(function (cartItem) {
            return itemKey(cartItem) === itemKey(item);
          })[0];
          if (found) {
            found.quantity = (found.quantity || 1) + (item.quantity || 1);
          } else {
            funnelMemory.cart.push(JSON.parse(JSON.stringify(item)));
          }
        });
      }
      if (event === 'remove_from_cart' && data.items) {
        data.items.forEach(function (item) {
          funnelMemory.cart = funnelMemory.cart.filter(function (line) {
            if (itemKey(line) !== itemKey(item)) {
              return true;
            }
            line.quantity = item.quantity ? (line.quantity || 1) - item.quantity : 0;
            return line.quantity > 0;
          });
        });
      } // sin cantidad: se quitó la línea entera
      if (
        /^(view_cart|begin_checkout|add_shipping_info|add_payment_info)$/.test(event) &&
        data.items &&
        data.items.length
      ) {
        funnelMemory.cart = JSON.parse(JSON.stringify(data.items));
      } // la lista que muestra la página manda
      if (event === 'purchase') {
        funnelMemory.cart = [];
        funnelMemory.ev = {};
      }
      memorySave(funnelMemory);
    } catch (e) {}
  }
  // Lo más reciente de otro paso posterior (carrito/checkout) que tenga ese dato. Nunca un view_item/add_to_cart (son de un solo producto).
  // Valor más reciente de un parámetro en CUALQUIER evento anterior (p. ej. la fecha de select_date para la reserva); opcionalmente de un evento concreto.
  function latestParam(funnelMemory, param, onlyEvent) {
    var best = null;
    for (var event in funnelMemory.ev) {
      if (
        (!onlyEvent || event === onlyEvent) &&
        funnelMemory.ev[event].d[param] != null &&
        (!best || funnelMemory.ev[event].t > best.t)
      ) {
        best = funnelMemory.ev[event];
      }
    }
    return best ? best.d[param] : undefined;
  }
  function latestFromLaterStep(funnelMemory, eventName, param) {
    var best = null;
    for (var otherEvent in funnelMemory.ev) {
      if (
        otherEvent !== eventName &&
        laterSteps.test(otherEvent) &&
        funnelMemory.ev[otherEvent].d[param] != null &&
        (!best || funnelMemory.ev[otherEvent].t > best.t)
      ) {
        best = funnelMemory.ev[otherEvent];
      }
    }
    return best && best.d[param];
  }
  function fillFromMemory(event, data) {
    if (!laterSteps.test(event) || !requiredParams[event]) {
      return [];
    }
    var memory = loadMemory(),
      used = [];
    requiredParams[event].forEach(function (key) {
      if (data[key] != null && !(Array.isArray(data[key]) && !data[key].length)) {
        return;
      }
      if (key === 'transaction_id') {
        return;
      } // un id de pedido nunca se reutiliza
      if (key === 'items') {
        var items = memory.cart.length ? memory.cart : latestFromLaterStep(memory, event, 'items');
        if (items && items.length) {
          data.items = items;
          used.push(key);
        }
      } else if (key === 'value') {
        var raw = data.items && data.items.length ? sumItems(data.items) : null;
        if (raw == null) {
          raw = memory.cart.length ? sumItems(memory.cart) : null;
        }
        if (raw == null) {
          raw = latestFromLaterStep(memory, event, 'value');
        }
        if (raw != null) {
          data.value = raw;
          used.push(key);
        }
      } else if (key === 'currency') {
        if (memory.cur) {
          data.currency = memory.cur;
          used.push(key);
        }
      } else {
        var latest = latestFromLaterStep(memory, event, key);
        if (latest != null) {
          data[key] = latest;
          used.push(key);
        }
      }
    });
    if (used.length) {
      log('completado con pasos anteriores:', used);
    }
    return used;
  }
  var valueSamples = {},
    presenceReports = [];
  // Presencia: para la salud de los eventos (punto 3). Busca en la página los elementos de los eventos activos que se esperan en esta
  // ruta y avisa cuáles están y cuáles no. Los que aparecen solo tras una acción (menús, modales) se tratan en el servidor.
  function isErrorPage() {
    var heading = queryOne('h1');
    return /\b404\b|error\s*50\d|\b50\d\s*(error|internal|server)|no encontrad|not found|p[aá]gina de error|en mantenimiento|maintenance|service unavailable/i.test(
      document.title + ' ' + (heading ? heading.textContent : '')
    );
  }
  function checkPresence() {
    try {
      var path = mask(routeOf(location.pathname)),
        key = 'az_pres_' + path;
      if (isErrorPage() || sessionStorage.getItem(key)) {
        return;
      }
      var want = {},
        wantedCount = 0;
      Object.keys(recipeSet.recipes || {}).forEach(function (fp) {
        var recipe = recipeSet.recipes[fp];
        if (recipe.path === path && recipe.act && !recipe.preview) {
          want[fp] = 1;
          wantedCount++;
        }
      });
      if (!wantedCount) {
        return;
      }
      sessionStorage.setItem(key, '1');
      var run = function () {
        var seen = {},
          nodes = document.querySelectorAll('body *'),
          done = [];
        for (var i = 0; i < nodes.length && i < 5000; i++) {
          var el = clickable(nodes[i]);
          if (!el || done.indexOf(el) > -1) {
            continue;
          }
          done.push(el);
          try {
            var fp = fpOf(el);
            if (want[fp]) {
              seen[fp] = 1;
            }
          } catch (e) {}
        }
        for (var j = 0; j < document.forms.length; j++) {
          try {
            var formFp = fpOf(document.forms[j]);
            if (want[formFp]) {
              seen[formFp] = 1;
            }
          } catch (e) {}
        }
        presenceReports.push({
          path: path,
          seen: Object.keys(seen),
          miss: Object.keys(want).filter(function (fp) {
            return !seen[fp];
          })
        });
        hasChanges = 1;
      };
      (
        window.requestIdleCallback ||
        function (callback) {
          setTimeout(callback, 1500);
        }
      )(function () {
        setTimeout(run, 1200);
      });
    } catch (e) {}
  }
  function sampleValues(fp, data) {
    if (!hasConsent()) {
      return;
    }
    try {
      var samples = valueSamples[fp] || (valueSamples[fp] = {}),
        add = function (param, value) {
          if (value == null || typeof value === 'object') {
            return;
          }
          value = scrub(String(value)).slice(0, 60);
          if (!value) {
            return;
          }
          var list = samples[param] || (samples[param] = []);
          if (list.indexOf(value) < 0 && list.length < 20) {
            list.push(value);
          }
        };
      Object.keys(data || {}).forEach(function (name) {
        if (name === 'transaction_id' || name === 'coupon') {
          return;
        }
        var value = data[name];
        if (name === 'items' && value && value.length) {
          value.slice(0, 10).forEach(function (item) {
            ['item_name', 'item_category', 'item_brand', 'item_variant'].forEach(function (field) {
              if (item && item[field] != null) {
                add('items.' + field, item[field]);
              }
            });
          });
        } else {
          add(name, value);
        }
      });
    } catch (e) {}
  }
  // Compras duplicadas: cada transaction_id (o, si no hay, total + productos + día) se envía una sola vez en este navegador.
  function isDuplicateTransaction(eventName, data) {
    if (!/^(purchase|refund)$/.test(eventName)) {
      return false;
    }
    try {
      var key =
          eventName +
          '|' +
          (data.transaction_id != null
            ? 't:' + data.transaction_id
            : 'h:' +
              hash(
                JSON.stringify([
                  data.value,
                  (data.items || []).map(function (item) {
                    return item.item_name || item.item_id;
                  }),
                  new Date().toISOString().slice(0, 10)
                ])
              )),
        keys = JSON.parse(localStorage.getItem('az_tx_' + siteId) || '[]');
      if (keys.indexOf(key) >= 0) {
        return true;
      }
      keys.push(key);
      localStorage.setItem('az_tx_' + siteId, JSON.stringify(keys.slice(-50)));
    } catch (e) {}
    return false;
  }
  function emit(fp, obj, ev, data, since) {
    enqueuePush({ fp: fp, obj: obj, ev: ev, data: data, since: since });
  }
  // Un evento va al dataLayer de esta página o, en un iframe propio conectado, al de la página que lo contiene. Se cuenta donde se envía.
  function enqueuePush(push) {
    if (heldPushes) {
      return heldPushes.push(push);
    }
    if (!isAdoptPolicy()) {
      return pushEvent(push);
    }
    var deferred = function () {
      var index = deferredPushes.indexOf(deferred);
      if (index < 0) {
        return;
      }
      deferredPushes.splice(index, 1);
      pushEvent(push);
    };
    deferredPushes.push(deferred);
    setTimeout(deferred, 1500);
  }
  function pushEvent(push) {
    var config = recipeSet.config || {},
      obj = push.obj,
      ev = push.ev,
      data = push.data,
      fp = push.fp;
    if (siteAlreadySent([ev, obj.event_name].filter(Boolean), data, push.since)) {
      coveredCounts[fp] = (coveredCounts[fp] || 0) + 1;
      hasChanges = 1;
      panel('push', { no_emitido: ev, motivo: 'el sitio ya lo envió' }, 1);
      return log('el sitio ya lo envió, no se duplica', ev);
    }
    if (BRIDGE) {
      postTo(window.parent, BRIDGE, { t: 'push', fp: fp, obj: obj, ev: ev, data: data, since: push.since });
      return remember(ev, data);
    }
    if (isDuplicateTransaction(ev, data)) {
      panel('push', { no_emitido: ev, motivo: 'ya se había enviado' }, 1);
      return log('duplicada, no se envía', ev);
    }
    if (OWN_SET) {
      OWN_SET.add(obj);
    }
    remember(ev, data);
    sampleValues(fp, data);
    fireCounts[fp] = (fireCounts[fp] || 0) + 1;
    hasChanges = 1;
    log('push', obj);
    panel('push', obj);
    dataLayer.push(obj);
    ownEventLast[ev] = { t: Date.now(), k: ownParamNames(data) };
    if (obj.event_name) {
      ownEventLast[obj.event_name] = ownEventLast[ev];
    }
    if (config.clear_after && config.clear_after.length) {
      var clearing = {};
      config.clear_after.forEach(function (key) {
        clearing[key] = null;
      });
      if (OWN_SET) {
        OWN_SET.add(clearing);
      }
      dataLayer.push(clearing);
    }
  }
  var navigationType = 'navigate';
  try {
    navigationType = performance.getEntriesByType('navigation')[0].type || 'navigate';
  } catch (e) {} // navigate | reload | back_forward
  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (input, options) {
      var method = (options && options.method) || (input && input.method) || 'GET',
        url = (input && input.url) || input;
      return nativeFetch.apply(this, arguments).then(
        function (response) {
          recordRequest(method, url, response.status);
          return response;
        },
        function (error) {
          recordRequest(method, url, 0);
          throw error;
        }
      );
    };
  }
  var nativeXhrOpen = XMLHttpRequest.prototype.open,
    nativeXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this._a = [method, url];
    return nativeXhrOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    xhr.addEventListener(
      'loadend',
      function () {
        xhr._a && recordRequest(xhr._a[0], xhr._a[1], xhr.status);
      },
      { once: true }
    );
    return nativeXhrSend.apply(this, arguments);
  };
  // ---- ojos: estructura y aspecto ----
  function selectorOf(el) {
    var parts = [];
    for (var i = 0; el && el.nodeType === 1 && i < 4 && el !== document.body; i++, el = el.parentElement) {
      var id = el.getAttribute('id');
      if (id) {
        parts.unshift('#' + CSS.escape(id));
        break;
      }
      var nth = 1,
        other = el;
      while ((other = other.previousElementSibling)) {
        if (other.tagName === el.tagName) {
          nth++;
        }
      }
      parts.unshift(el.tagName.toLowerCase() + ':nth-of-type(' + nth + ')');
    }
    return parts.join('>');
  }
  // Selector corto y estable (etiqueta + id o hasta 2 clases sin pinta de hash) para buscar cerca del elemento clicado.
  function shortSelector(node) {
    var tag = node.tagName.toLowerCase(),
      id = node.getAttribute('id');
    if (id) {
      return tag + '#' + CSS.escape(id);
    }
    var classes = [].filter
      .call(node.classList, function (className) {
        return !/\d{3}|^css-|^sc-|^jsx-|__[a-z0-9]{4,}$/i.test(className);
      })
      .slice(0, 2);
    return (
      tag +
      (classes.length
        ? '.' +
          classes
            .map(function (className) {
              return CSS.escape(className);
            })
            .join('.')
        : '')
    );
  }
  // ---- bloque repetido (agnóstico al stack: no usa clases, atributos ni etiquetas semánticas) ----
  // Sube desde el elemento hasta el contenedor que tiene "gemelos" (hermanos con la misma etiqueta y forma parecida)
  // y al menos 2 textos: la tarjeta de un plan, un producto, una fila... sea Elementor, React o HTML a mano.
  function childTags(el) {
    return [].map.call(el.children, function (child) {
      return child.tagName;
    });
  }
  function isTwin(a, b) {
    if (a.tagName !== b.tagName) {
      return false;
    }
    var tagsA = childTags(a),
      tagsB = childTags(b);
    if (!tagsA.length && !tagsB.length) {
      return true;
    }
    var matches = 0,
      unmatched = tagsB.slice();
    tagsA.forEach(function (tag) {
      var index = unmatched.indexOf(tag);
      if (index >= 0) {
        matches++;
        unmatched.splice(index, 1);
      }
    });
    return matches / Math.max(tagsA.length, tagsB.length, 1) >= 0.5;
  }
  function itemOf(el) {
    for (
      var node = el, i = 0;
      node && parentOf(node) && node !== document.body && i < 12;
      node = parentOf(node), i++
    ) {
      var parent = node.parentNode && node.parentNode.children ? node.parentNode : parentOf(node),
        twins = 0;
      for (var j = 0; j < parent.children.length; j++) {
        if (parent.children[j] !== node && isTwin(node, parent.children[j])) {
          twins++;
        }
      }
      if (twins && visibleTexts(node, el).length >= 2) {
        return { el: node, twins: twins };
      }
    }
    // Sin bloques gemelos (p. ej. la ficha de un producto): el contenedor más cercano con al menos 3 textos y alguno con números.
    for (
      node = el, i = 0;
      node && node.parentElement && node !== document.body && i < 8;
      node = node.parentElement, i++
    ) {
      var found = visibleTexts(node, el, 30);
      if (
        found.length >= 3 &&
        found.some(function (text) {
          return /\d/.test(text.t) && !text.self;
        })
      ) {
        return { el: node, twins: 0 };
      }
    }
    return null;
  }
  // Textos visibles del bloque, en orden, con su aspecto. Solo el texto propio de cada nodo (granular: "$39.990" y "/ mes" por separado).
  function visibleTexts(box, clicked, max) {
    var out = [];
    max = max || 20;
    (function visit(node) {
      for (var child = node.firstChild; child && out.length < max; child = child.nextSibling) {
        if (child.nodeType === 3) {
          var text = child.nodeValue.replace(/\s+/g, ' ').trim();
          if (text && node.getClientRects().length) {
            var style = getComputedStyle(node);
            out.push({
              t: text.slice(0, 80),
              fs: Math.round(parseFloat(style.fontSize)),
              fw: parseInt(style.fontWeight) || 400,
              self: !!(clicked && clicked.contains(node)),
              del:
                !!(node.closest && node.closest('del,s,strike')) ||
                /line-through/.test(style.textDecorationLine || style.textDecoration || '')
            });
          }
        } else if (
          child.nodeType === 1 &&
          child !== panelNode &&
          !/^(SCRIPT|STYLE|SVG|NOSCRIPT|TEMPLATE)$/.test(child.tagName)
        ) {
          visit(child);
        }
      }
    })(box);
    return out;
  }
  // "Ojos" de página: los textos más destacados que se ven (en orden de lectura) y los NOMBRES de los parámetros de la URL (nunca valores).
  // Incluye los 8 textos más destacados y hasta 8 con números (totales, nº de pedido, fechas), en orden de lectura.
  function pageView() {
    try {
      var all = visibleTexts(document.body, null, 200),
        top = all
          .slice()
          .sort(function (a, b) {
            return b.fs - a.fs || b.fw - a.fw;
          })
          .slice(0, 8),
        nums = all
          .filter(function (text) {
            return /\d/.test(text.t) && top.indexOf(text) < 0;
          })
          .slice(0, 8);
      return all
        .filter(function (text) {
          return top.indexOf(text) >= 0 || nums.indexOf(text) >= 0;
        })
        .map(function (text) {
          return { t: scrub(text.t), fs: text.fs };
        });
    } catch (e) {
      return [];
    }
  }
  // Filas repetidas de la página (líneas de carrito o de pedido) sin selectores: el grupo más grande de hermanos gemelos
  // donde cada uno tiene al menos 2 textos y alguno con números.
  // Todos los grupos candidatos: hermanos gemelos con ≥2 textos (alguno con números) y PARECIDOS entre sí
  // (cantidad de textos similar): así un contenedor y la caja del total no pasan por "filas".
  function rowGroups() {
    var out = [];
    [].forEach.call(document.body.querySelectorAll('*'), function (parent) {
      var children = parent.children;
      if (
        children.length < 2 ||
        children.length > 60 ||
        parent === panelNode ||
        (panelNode && panelNode.contains(parent))
      ) {
        return;
      }
      var used = [];
      for (var i = 0; i < children.length; i++) {
        if (used[i]) {
          continue;
        }
        var rows = [children[i]];
        for (var j = i + 1; j < children.length; j++) {
          if (!used[j] && isTwin(children[i], children[j])) {
            rows.push(children[j]);
            used[j] = 1;
          }
        }
        if (rows.length < 2) {
          continue;
        }
        var texts = rows.map(function (row) {
          return visibleTexts(row, null, 20);
        });
        if (
          !texts.every(function (texts) {
            return (
              texts.length >= 2 &&
              texts.some(function (text) {
                return /\d/.test(text.t);
              })
            );
          })
        ) {
          continue;
        }
        var lengths = texts.map(function (rowText) {
          return rowText.length;
        });
        if (Math.min.apply(0, lengths) / Math.max.apply(0, lengths) < 0.6) {
          continue;
        }
        out.push({ rows: rows, n: Math.max.apply(0, lengths) });
      }
    });
    return out.sort(function (a, b) {
      return b.rows.length - a.rows.length || b.n - a.n;
    });
  }
  // Con patrón (match): el grupo cuyas filas TODAS lo cumplen (la IA lo elige viendo los candidatos). Sin patrón: el más grande.
  function findRows(pattern) {
    var groups = rowGroups();
    if (pattern) {
      var regex;
      try {
        regex = new RegExp(pattern, 'i');
      } catch (e) {
        regex = null;
      }
      if (regex) {
        for (var i = 0; i < groups.length; i++) {
          if (
            groups[i].rows.every(function (row) {
              return regex.test(
                visibleTexts(row, null, 20)
                  .map(function (text) {
                    return text.t;
                  })
                  .join(' ')
              );
            })
          ) {
            return groups[i].rows;
          }
        }
        return [];
      }
    }
    return groups.length ? groups[0].rows : [];
  }
  function rowsContext() {
    try {
      var groups = rowGroups().slice(0, 3);
      if (!groups.length) {
        return null;
      }
      return {
        count: groups[0].rows.length,
        sample: groups[0].rows.slice(0, 2).map(function (row) {
          return visibleTexts(row, null, 12).map(function (text) {
            return { t: scrub(text.t), fs: text.fs, fw: text.fw };
          });
        }),
        groups: groups.map(function (group) {
          return {
            count: group.rows.length,
            sample: visibleTexts(group.rows[0], null, 10).map(function (text) {
              return scrub(text.t);
            })
          };
        })
      };
    } catch (e) {
      return null;
    }
  }
  // Parámetros de la URL (query y #hash): nombre + FORMA del valor ("4 dígitos", "12 alfanum."), nunca el valor.
  // Así la IA sabe que ?order=… o #pedido-… traen un id y puede leerlo en el momento del evento.
  function valueShape(value) {
    value = String(value || '');
    if (!value) {
      return 'vacío';
    }
    if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value)) {
      return 'uuid';
    }
    if (/^\d+$/.test(value)) {
      return value.length + ' dígitos';
    }
    if (/^[\w-]+$/.test(value)) {
      return value.length + ' alfanum.';
    }
    return 'texto';
  }
  function queryNames() {
    try {
      var out = [],
        known = {};
      function add(name, value) {
        if (trackingKeys.test(name) || known[name]) {
          return;
        }
        known[name] = 1;
        out.push({ name: name, shape: sensitiveName.test(name) ? '(sensible)' : valueShape(value) });
      }
      new URLSearchParams(location.search).forEach(function (value, name) {
        add(name, value);
      });
      var fragment = location.hash.replace(/^#/, '');
      if (fragment) {
        if (fragment.indexOf('=') > 0) {
          new URLSearchParams(fragment).forEach(function (value, name) {
            add('#' + name, value);
          });
        } else {
          add('#', fragment);
        }
      }
      return out.slice(0, 12);
    } catch (e) {
      return [];
    }
  }
  function itemContext(el) {
    try {
      var item = itemOf(el);
      if (!item) {
        return null;
      }
      return {
        twins: item.twins,
        texts: visibleTexts(item.el, el).map(function (text) {
          return { t: scrub(text.t), fs: text.fs, fw: text.fw, num: /\d/.test(text.t), self: text.self };
        })
      };
    } catch (err) {
      return null;
    }
  }
  // pickText: elige un texto de una caja según su aspecto. Caja = la fila en curso (rows), el bloque del clic (item) o toda la página (page).
  var currentRow = null;
  function pickText(spec, box) {
    if (!box) {
      if (currentRow) {
        box = currentRow;
      } else {
        var item = clickedEl && itemOf(clickedEl);
        if (!item) {
          return;
        }
        box = item.el;
      }
    }
    var candidates = visibleTexts(box, clickedEl, box === document.body ? 200 : 30).filter(function (text) {
        return (spec.self || !text.self) && !(text.del && (spec.pick === 'number' || spec.pick === 'match'));
      }),
      chosen; /* precio tachado (anterior) no cuenta */
    if (spec.pick === 'prominent') {
      chosen = candidates.slice().sort(function (a, b) {
        return b.fs - a.fs || b.fw - a.fw;
      })[spec.n || 0];
    } // n=1: el segundo más destacado
    else if (spec.pick === 'number') {
      chosen = candidates.filter(function (text) {
        return /\d/.test(text.t);
      })[spec.n || 0];
    } else if (spec.pick === 'match') {
      var regex;
      try {
        regex = new RegExp(spec.pattern, 'i');
      } catch (err) {
        return;
      }
      for (var i = 0; i < candidates.length; i++) {
        var match = candidates[i].t.match(regex);
        if (match) {
          return match[1] != null ? match[1] : candidates[i].t;
        }
      }
      // Etiqueta y valor suelen ir en nodos distintos ("Total: " + "$87.960", "$" + "24.990"): se prueba también sobre el texto seguido.
      var joined = candidates
        .map(function (text) {
          return text.t;
        })
        .join(' ')
        .match(regex);
      return joined ? (joined[1] != null ? joined[1] : joined[0]) : undefined;
    } else if (spec.pick === 'index') {
      chosen = candidates[spec.n || 0];
    }
    return chosen && chosen.t;
  }
  function neighbors(el) {
    var container = el,
      out = [];
    for (var i = 0; i < 3 && container.parentElement; i++) {
      container = container.parentElement;
    }
    [].slice.call(container.querySelectorAll('*')).forEach(function (node) {
      if (out.length < 12 && node !== el && !node.children.length && node.offsetParent) {
        var text = node.textContent.trim();
        if (text && text.length < 40) {
          out.push({ sel: selectorOf(node), near: shortSelector(node), text: scrub(text) });
        }
      }
    });
    return out;
  }
  function headingOf(el) {
    var block = el.closest('section,article,main,form,div'),
      title = block && block.querySelector('h1,h2,h3');
    return title ? scrub(title.textContent.trim()).slice(0, 60) : '';
  }
  function visualOf(el) {
    var rect = el.getBoundingClientRect(),
      style = getComputedStyle(el);
    return {
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      y: Math.round(rect.top + scrollY),
      bg: style.backgroundColor,
      fs: style.fontSize
    };
  }
  function describe(target) {
    var tag = target.tagName.toLowerCase(),
      ctx = {
        tag: tag,
        role: target.getAttribute('role') || '',
        type: target.type || '',
        text: scrub(visibleText(target)),
        path: routeOf(location.pathname),
        title: scrub(document.title).slice(0, 60),
        heading: headingOf(target),
        vis: visualOf(target),
        neighbors: neighbors(target),
        data: [].filter
          .call(target.attributes, function (attr) {
            return /^data-/.test(attr.name);
          })
          .map(function (attr) {
            return attr.name;
          })
          .slice(0, 8), // solo nombres de atributos data-*, nunca valores
        item: itemContext(target)
      }; // también formularios: en muchas tiendas cada tarjeta tiene su propio formulario de "agregar"
    if (tag === 'a') {
      ctx.href = /^https?:$/.test(target.protocol)
        ? target.host === location.host
          ? routeOf(target.pathname)
          : target.host
        : target.protocol;
    }
    if (tag === 'form') {
      // atributos, no propiedades: en Shopify un <input name=id> "tapa" form.id
      ctx.formId = target.getAttribute('id') || target.getAttribute('name') || '';
      ctx.text = '';
      ctx.fields = [].map
        .call(target.elements, function (field) {
          return field.name && field.type !== 'hidden'
            ? field.name + ':' + (field.type || field.tagName.toLowerCase())
            : '';
        })
        .filter(Boolean)
        .join(',');
    }
    return ctx;
  }
  // Moneda declarada por la página (JSON-LD priceCurrency o meta de producto). Es un código, no un dato personal.
  function declaredCurrency() {
    var currency = null;
    function search(node) {
      if (currency || !node || typeof node !== 'object') {
        return;
      }
      if (Array.isArray(node)) {
        return node.forEach(search);
      }
      if (typeof node.priceCurrency === 'string') {
        currency = node.priceCurrency;
      }
      for (var key in node) {
        if (typeof node[key] === 'object') {
          search(node[key]);
        }
      }
    }
    [].forEach.call(document.querySelectorAll('script[type="application/ld+json"]'), function (script) {
      try {
        search(JSON.parse(script.textContent));
      } catch (e) {}
    });
    if (!currency) {
      var meta = queryOne('meta[property="product:price:currency"],meta[property="og:price:currency"]');
      currency = meta && meta.content;
    }
    return currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : null;
  }
  // Qué guarda el sitio en almacenamiento: SOLO nombres de claves y la forma del JSON (claves y tipos), nunca valores.
  var sensitiveName = /token|session|auth|pass|secret|jwt|card|cvv|email|phone|user|login|csrf|key$/i;
  function typeShape(value, depth) {
    // solo tipos: ningún valor sale de aquí
    if (Array.isArray(value)) {
      return depth > 2 ? 'array' : [value.length ? typeShape(value[0], depth + 1) : 'empty'];
    }
    if (value && typeof value === 'object') {
      if (depth > 2) {
        return 'object';
      }
      var out = {},
        count = 0;
      for (var key in value) {
        if (count++ > 12) {
          break;
        }
        out[mask(key)] = sensitiveName.test(key) ? '(sensible)' : typeShape(value[key], depth + 1);
      }
      return out;
    }
    return typeof value;
  }
  function storageShape() {
    var out = { local: {}, session: {}, cookies: [] };
    try {
      [
        ['local', localStorage],
        ['session', sessionStorage]
      ].forEach(function (store) {
        for (var i = 0; i < store[1].length && i < 30; i++) {
          var key = store[1].key(i);
          if (/^(az_|argoz)/.test(key) || sensitiveName.test(key) || mask(key) !== key) {
            continue;
          }
          var raw = store[1].getItem(key),
            json;
          try {
            json = JSON.parse(raw);
          } catch (e) {
            json = null;
          }
          out[store[0]][key] =
            json !== null && typeof json === 'object'
              ? typeShape(json, 0)
              : isNaN(+raw)
                ? 'string'
                : 'number';
        }
      });
    } catch (e) {}
    try {
      document.cookie.split('; ').forEach(function (cookie) {
        var name = cookie.split('=')[0];
        if (
          name &&
          !sensitiveName.test(name) &&
          mask(name) === name &&
          !/^(_ga|_gid|_fbp|_gcl|__cf|cf_)/.test(name) &&
          out.cookies.length < 20
        ) {
          out.cookies.push(name);
        }
      });
    } catch (e) {}
    return out;
  }
  function jsonLdTypes() {
    var types = [];
    function add(entry) {
      if (!entry || typeof entry !== 'object') {
        return;
      }
      if (Array.isArray(entry)) {
        return entry.forEach(add);
      }
      if (entry['@graph']) {
        add(entry['@graph']);
      }
      [].concat(entry['@type'] || []).forEach(function (type) {
        type = String(type);
        types.indexOf(type) < 0 && types.push(type);
      });
    }
    [].forEach.call(document.querySelectorAll('script[type="application/ld+json"]'), function (script) {
      try {
        add(JSON.parse(script.textContent));
      } catch (e) {}
    });
    return types.slice(0, 10);
  }
  function inventory() {
    var metaNames = [];
    [].forEach.call(document.querySelectorAll('meta[property],meta[name]'), function (meta) {
      metaNames.push(meta.getAttribute('property') || meta.getAttribute('name'));
    });
    return { jsonld: jsonLdTypes(), meta: metaNames.slice(0, 30) };
  }
  // ---- ojos: qué cambió tras la acción (diff crudo) ----
  // Cualquier stack muestra mensajes distinto: nodos nuevos, texto cambiado en un nodo existente (CF7) o un nodo oculto que pasa a verse.
  // Se recoge el texto visible de todos esos casos, sin duplicados. Ventana de 2,5 s para backends lentos.
  // La ventana de una acción termina cuando empieza la siguiente: así un clic rápido no se queda con el resultado de otro.
  var actionTimes = [];
  function nextActionAfter(since) {
    for (var i = 0; i < actionTimes.length; i++) {
      if (actionTimes[i] > since) {
        return actionTimes[i];
      }
    }
    return Infinity;
  }
  var externalSignals = []; // solo la forma de los mensajes (claves y tipos) y el nombre del evento, nunca los demás valores
  function isEventWord(value) {
    return typeof value === 'string' && value.length < 40 && /^[A-Za-z_:.-]+$/.test(value);
  } // nombres de evento sí; tokens, ids y textos no
  var eventNameKeys = /^(type|event|event_?name|action|method|status)$/i;
  function messageShape(msg, depth, key) {
    if (msg == null) {
      return 'null';
    }
    if (Array.isArray(msg)) {
      return depth > 2 ? 'lista' : [messageShape(msg[0], depth + 1)];
    }
    if (typeof msg !== 'object') {
      return eventNameKeys.test(key || '') && isEventWord(msg) ? msg : typeof msg;
    }
    var out = {},
      count = 0;
    for (var field in msg) {
      if (count++ > 12) {
        break;
      }
      out[mask(field)] = sensitiveName.test(field)
        ? '(sensible)'
        : depth > 2
          ? typeof msg[field]
          : messageShape(msg[field], depth + 1, field);
    }
    return out;
  }
  // Orígenes permitidos (allowed_frame_origins): solo de ellos se leen valores de mensajes y se aceptan eventos.
  var recentMessages = [],
    BRIDGE = null,
    heldPushes = null,
    helloSent = 0,
    kidFrames = [],
    IN_FRAME = window.parent !== window; // BRIDGE: origen de la página que nos contiene. kidFrames: iframes conectados. heldPushes: eventos que esperan a conectar
  function isAllowedOrigin(origin) {
    return ((recipeSet.config || {}).allowed_frame_origins || []).indexOf(origin) >= 0;
  }
  function postTo(target, origin, message) {
    message.__argoz = siteId;
    try {
      target.postMessage(message, origin);
    } catch (e) {}
  }
  // Iframe propio con este mismo script: comparte la sesión de la página que lo contiene y le entrega sus eventos. Los dos lados comprueban
  // el origen del otro, así que ambos deben estar en la lista. Si nadie contesta en 10 s (o el iframe se
  // cierra antes), los eventos se quedan en el iframe; sigue llamando por si la página acepta el consentimiento más tarde.
  function hello() {
    if (helloSent || !IN_FRAME || !((recipeSet.config || {}).allowed_frame_origins || []).length) {
      return;
    }
    helloSent = 1;
    heldPushes = [];
    var attempts = 0;
    (function go() {
      if (BRIDGE) {
        return;
      }
      if (++attempts === 20) {
        releaseHeld();
      }
      postTo(window.parent, '*', { t: 'hi' });
      setTimeout(go, attempts < 20 ? 500 : 5000);
    })();
  }
  function releaseHeld() {
    var held = heldPushes || [];
    heldPushes = null;
    held.forEach(enqueuePush);
  }
  function handleBridge(event) {
    var msg = event.data;
    if (!isObject(msg) || typeof msg.__argoz !== 'string') {
      return false;
    }
    if (msg.__argoz !== siteId || !isAllowedOrigin(event.origin)) {
      return true;
    }
    if (IN_FRAME && event.source === window.parent) {
      if (msg.t === 'sid' && !BRIDGE && helloSent && typeof msg.sid === 'string') {
        BRIDGE = event.origin;
        sessionId = msg.sid.slice(0, 40);
        stepCount = Math.max(stepCount, Math.floor(+msg.n) || 0);
        releaseHeld();
      } else if (BRIDGE && msg.t === 'who') {
        postTo(window.parent, BRIDGE, { t: 'hi' });
      } else if (BRIDGE && (msg.t === 'n' || msg.t === 'sid')) {
        stepCount = Math.max(stepCount, Math.floor(+msg.n) || 0);
      }
      return true;
    }
    // Si el iframe ya se cerró al llegar su mensaje, source viene vacío: vale solo para eventos de un iframe que estaba conectado.
    if (
      !active ||
      (event.source
        ? event.source.parent !== window
        : msg.t !== 'push' ||
          !kidFrames.some(function (child) {
            return child.o === event.origin;
          }))
    ) {
      return true;
    }
    if (msg.t === 'hi') {
      removeKid(event.source);
      kidFrames.push({ w: event.source, o: event.origin });
      postTo(event.source, event.origin, { t: 'sid', sid: sessionId, n: stepCount });
    } else if (msg.t === 'n') {
      stepCount = Math.max(stepCount, Math.floor(+msg.n) || 0);
    } else if (
      msg.t === 'push' &&
      isObject(msg.obj) &&
      typeof msg.obj.event === 'string' &&
      typeof msg.ev === 'string' &&
      /^[a-z0-9]{1,16}$/.test(msg.fp)
    ) {
      pushEvent({
        fp: msg.fp,
        obj: msg.obj,
        ev: msg.ev,
        data: isObject(msg.data) ? msg.data : {},
        since: isFinite(msg.since) && msg.since !== null ? +msg.since : Date.now() - 3000
      });
    } // el iframe ya esperó
    return true;
  }
  function removeKid(frameWindow) {
    var before = kidFrames.length;
    kidFrames = kidFrames.filter(function (child) {
      return child.w !== frameWindow;
    });
    return kidFrames.length < before;
  }
  // Un iframe conectado que carga otra página puede haber cambiado de dominio: se olvida y, si sigue siendo Argoz, contesta y vuelve a conectar.
  document.addEventListener(
    'load',
    function (event) {
      try {
        var frame = event.target && event.target.contentWindow;
        if (frame && removeKid(frame)) {
          postTo(frame, '*', { t: 'who' });
        }
      } catch (x) {}
    },
    true
  );
  // Mensajes recientes, en memoria. Hasta conocer los orígenes permitidos se guardan todos, con un máximo por origen para que uno no borre a otro.
  function keepMessage(origin, data) {
    if (ready) {
      if (!isAllowedOrigin(origin)) {
        return;
      }
      recentMessages = recentMessages.filter(function (entry) {
        return isAllowedOrigin(entry.o);
      });
    }
    var same = recentMessages.filter(function (entry) {
      return entry.o === origin;
    });
    if (same.length >= 20) {
      recentMessages.splice(recentMessages.indexOf(same[0]), 1);
    }
    recentMessages.push({ o: origin, d: data });
    if (recentMessages.length > 200) {
      recentMessages.shift();
    }
  }
  window.addEventListener('message', function (event) {
    try {
      if (event.source === window || handleBridge(event)) {
        return;
      }
      var host = '';
      try {
        host = new URL(event.origin).host;
      } catch (x) {}
      var data = event.data,
        textShape = null;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch (x) {
          textShape = isEventWord(data) && /[a-z][A-Z]|[_:.-]/.test(data) ? data : 'texto';
        }
      }
      if (data && typeof data === 'object') {
        keepMessage(event.origin, data);
      }
      externalSignals.push({ k: 'mensaje', h: host, s: textShape || messageShape(data, 0), t: Date.now() });
      if (externalSignals.length > 30) {
        externalSignals.shift();
      }
    } catch (x) {}
  });
  (function () {
    var open = window.open;
    if (!open) {
      return;
    }
    window.open = function (url) {
      try {
        var host = new URL(url, location.href).host;
        if (host && host !== location.host) {
          externalSignals.push({ k: 'ventana', h: host, t: Date.now(), fp: lastFp });
        }
      } catch (e) {}
      return open.apply(this, arguments);
    };
  })();
  var lastFp = null; // huella de la última acción (para asociarle lo que pasa al volver de una ventana emergente)
  window.addEventListener('focus', function () {
    var popup = externalSignals
      .filter(function (ext) {
        return ext.k === 'ventana' && !ext.back && Date.now() - ext.t < 600000;
      })
      .pop();
    if (!popup) {
      return;
    }
    popup.back = 1;
    externalSignals.push({ k: 'vuelve de ventana', h: popup.h, t: Date.now() });
    if (popup.fp) {
      watchOutcome(function (result) {
        result.ext = (result.ext || []).concat([{ k: 'vuelve de ventana', h: popup.h }]);
        track(popup.fp, null, result, 1);
      });
    }
  });
  function watchOutcome(done) {
    var startPath = location.pathname,
      startedAt = Date.now(),
      added = [],
      seenTexts = {};
    function collect(x) {
      if (
        !x ||
        x.nodeType !== 1 ||
        added.length >= 6 ||
        x === panelNode ||
        (panelNode && panelNode.contains(x)) ||
        Date.now() >= nextActionAfter(startedAt)
      ) {
        return;
      }
      var text = scrub((x.innerText || '').replace(/\s+/g, ' ').trim()).slice(0, 80);
      if (text && !seenTexts[text]) {
        seenTexts[text] = 1;
        added.push({ role: x.getAttribute('role') || x.tagName.toLowerCase(), text: text });
      }
    }
    var observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        if (mutation.type === 'childList') {
          [].forEach.call(mutation.addedNodes, function (node) {
            collect(node.nodeType === 3 ? mutation.target : node);
          });
        } else if (mutation.type === 'characterData') {
          collect(mutation.target.parentElement);
        } else if (
          mutation.target.getClientRects().length &&
          (mutation.target.innerText || '').length < 200
        ) {
          collect(mutation.target);
        }
      });
    }); // solo nodos pequeños: un cambio de clase en <body> no es un mensaje
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'aria-hidden']
    });
    setTimeout(function () {
      observer.disconnect();
      var external = externalSignals
        .filter(function (ext) {
          return ext.t >= startedAt && ext.t < nextActionAfter(startedAt);
        })
        .map(function (ext) {
          return { k: ext.k, h: ext.h, s: ext.s };
        });
      done({
        url: location.pathname !== startPath ? routeOf(location.pathname) : null,
        added: added,
        net: recentRequests
          .filter(function (request) {
            return request.t >= startedAt && request.t < nextActionAfter(startedAt);
          })
          .map(function (request) {
            return { m: request.m, p: request.p, s: request.s };
          }),
        ext: external.length ? external : undefined
      });
    }, 2500);
  }
  // ---- recetas ----
  // Número desde texto en cualquier formato: "89,90 €"→89.9 · "$99.990"→99990 · "1.299.990"→1299990 · "1,299.50"→1299.5 · "1.299,50"→1299.5
  // Si el texto trae varios ("3 x $10.000", "2 por 1: $9.990") no se juntan: vale el que va pegado a una moneda; si no, el primero con
  // separadores; si no, el primero. "2x1" no es un número.
  var CURRENCY = null,
    isoCurrencies = {};
  try {
    CURRENCY = new RegExp('\\p{Sc}', 'u');
    Intl.supportedValuesOf('currency').forEach(function (code) {
      isoCurrencies[code] = 1;
    });
  } catch (e) {
    CURRENCY = CURRENCY || /[$€£¥]/;
  }
  function isCurrency(token) {
    return !!token && (CURRENCY.test(token) || /^[A-Z]\/\.?$/.test(token) || isoCurrencies[token] === 1);
  }
  function parseNumber(value) {
    if (typeof value === 'number') {
      return value;
    }
    var str = String(value).replace(/[\u00a0\u202f\u2009]/g, ' '),
      numberRe = /\d{1,3}([.,'’ ])\d{3}(?:\1\d{3})*(?:[.,]\d+)?(?!\d)|\d+(?:[.,]\d+)*|[.,]\d+/g,
      tokens = [],
      match;
    if (/^\s*\d+\s*[x×]\s*\d+\s*$/i.test(str)) {
      return NaN;
    }
    while ((match = numberRe.exec(str))) {
      var before = str.slice(0, match.index),
        after = str.slice(match.index + match[0].length),
        pre = (before.match(/([A-Z]\/\.?|[A-Z]{3}|[^\s\w-])\s*[-−]?\s*$/) || [])[1],
        post = (after.match(/^\s*([A-Z]{3}(?![A-Za-z])|[^\s\w])(?!\s*\d)/) || [])[1],
        tokenPrev = tokens[tokens.length - 1],
        gap = tokenPrev && str.slice(tokenPrev.e, match.index),
        mid = gap && (gap.match(/^\s*([A-Z]{3}|[^\s\w])\s*$/) || [])[1];
      pre = isCurrency(pre);
      // Moneda entre dos números ("45 € 2 uds"): es del primero, salvo que ya tenga la suya, vaya pegada al segundo ("20 $100") o sea "cantidad $ precio".
      if (
        pre &&
        isCurrency(mid) &&
        !tokenPrev.pre &&
        !(/^\s.*\S$/.test(gap) || (/^\s.*\s$/.test(gap) && !/\D/.test(tokenPrev.s) && /\D/.test(match[0])))
      ) {
        tokenPrev.c = true;
        pre = false;
      }
      tokens.push({
        s: match[0],
        e: match.index + match[0].length,
        pre: pre,
        c: pre || isCurrency(post),
        neg:
          (/(^|[^\wÀ-ÿ.,)])[-−](?:[^\s\w-]|[A-Z]\/\.?|[A-Z]{3})?\s*$/.test(before) &&
            !/[-−]\s+$/.test(before)) ||
          /^\s*[-−]\s*(?:[^\s\w]|[A-Z]\/\.?|[A-Z]{3})?\s*$/.test(before)
      });
    }
    if (!tokens.length) {
      return NaN;
    }
    var chosen =
        tokens.filter(function (token) {
          return token.c;
        })[0] ||
        tokens.filter(function (token) {
          return /\D/.test(token.s);
        })[0] ||
        tokens[0],
      digits = chosen.s.replace(/['’ ]/g, ''),
      lastDot = digits.lastIndexOf('.'),
      lastComma = digits.lastIndexOf(',');
    if (/^0?[.,]\d+$/.test(digits)) {
      digits = digits.replace(',', '.');
    } // 0.125: nunca son miles
    else if (lastDot >= 0 && lastComma >= 0) {
      digits = lastDot > lastComma ? digits.replace(/,/g, '') : digits.replace(/\./g, '').replace(',', '.');
    } // ambos: el último es el decimal
    else if (lastComma >= 0) {
      digits =
        /,\d{3}$/.test(digits) || (digits.match(/,/g) || []).length > 1
          ? digits.replace(/,/g, '')
          : digits.replace(',', '.');
    } // solo comas
    else if (lastDot >= 0 && (/\.\d{3}$/.test(digits) || (digits.match(/\./g) || []).length > 1)) {
      digits = digits.replace(/\./g, '');
    } // solo puntos de miles
    return (chosen.neg ? -1 : 1) * parseFloat(digits);
  }
  function walkPath(obj, path) {
    for (var index = 0, parts = path.split('.'); obj != null && index < parts.length; index++) {
      obj = Array.isArray(obj) ? obj[0][parts[index]] : obj[parts[index]];
    }
    return obj;
  }
  // clickedEl = elemento clicado durante el disparo. near:true busca el selector subiendo desde clickedEl (su tarjeta, fila o bloque)
  // en vez de en toda la página, así cada botón de una lista lee sus propios datos.
  var clickedEl = null,
    signalText = null,
    ROW_FROM = 0; // signalText: valor de una señal sin elemento (p. ej. "75%" de un scroll). ROW_FROM: en scroll infinito, primera fila de la tanda nueva
  function queryNear(selector) {
    if (!clickedEl) {
      return queryOne(selector);
    }
    for (var node = clickedEl; node && node.nodeType === 1; node = node.parentElement) {
      try {
        var found = node.matches(selector) ? node : node.querySelector(selector);
        if (found) {
          return found;
        }
      } catch (e) {
        return null;
      }
    }
    return null;
  }
  // Atributo de un elemento. En campos, "value" es el valor ACTUAL (lo que eligió el visitante: cantidad, talla, opción),
  // no el inicial del HTML; y solo de campos sin texto libre (nunca un correo o un nombre escrito).
  function attrOf(node, attr) {
    if (attr === 'value' && /^(INPUT|SELECT|TEXTAREA)$/.test(node.tagName)) {
      if (node.tagName === 'SELECT' || /^(number|range|hidden|radio|checkbox)$/.test(node.type)) {
        return node.value;
      }
      return null;
    }
    return node.getAttribute(attr) || node[attr];
  }
  // sub_section: zona del clic por estructura (agnóstico): landmarks y roles, o pistas en id/clases (nav, menu, header, footer…);
  // si no hay ninguna, el título del bloque. Valores fijos para que no haya variaciones.
  var pageZones = [
    ['modal', 'dialog,[role=dialog],[aria-modal=true]', /(modal|dialog|popup|drawer|lightbox|notification)/],
    ['menu', 'nav,[role=navigation],[role=menu],[role=menubar]', /(^|[-_ ])(nav|navbar|menu)([-_ ]|$)/],
    ['cabecera', 'header,[role=banner]', /(^|[-_ ])(header|topbar|masthead)([-_ ]|$)/],
    ['pie', 'footer,[role=contentinfo]', /(^|[-_ ])(footer|site-footer)([-_ ]|$)/],
    ['lateral', 'aside,[role=complementary]', /(^|[-_ ])(sidebar|aside)([-_ ]|$)/],
    ['formulario', 'form', null]
  ];
  function zoneOf(el) {
    if (!el || el.nodeType !== 1) {
      return 'contenido';
    }
    try {
      for (var i = 0; i < pageZones.length; i++) {
        if (el.closest(pageZones[i][1])) {
          return pageZones[i][0];
        }
      }
      for (var node = el, j = 0; node && node !== document.body && j < 10; node = node.parentElement, j++) {
        var hints = (
          (node.id || '') +
          ' ' +
          (typeof node.className === 'string' ? node.className : '')
        ).toLowerCase();
        for (var zi = 0; zi < pageZones.length; zi++) {
          if (pageZones[zi][2] && pageZones[zi][2].test(hints)) {
            return pageZones[zi][0];
          }
        }
      }
      var title = headingOf(el);
      return title ? title.toLowerCase().slice(0, 40) : 'contenido';
    } catch (err) {
      return 'contenido';
    }
  }
  function readSource(src) {
    try {
      switch (src.source) {
        case 'item':
          return pickText(src);
        case 'section':
          var sectionFp = hash('route|' + routeOf(location.pathname)),
            sections = (recipeSet.config && recipeSet.config.sections) || {};
          return sections[sectionFp] || (routeOf(location.pathname) === '/' ? 'home' : 'otra'); // tipo de página (catálogo)
        case 'zone':
          return zoneOf(clickedEl);
        case 'page':
          return pickText(src, document.body);
        case 'memory':
          var MEM = loadMemory();
          if (src.param === 'cart_items') {
            return MEM.cart.length ? MEM.cart : undefined;
          }
          return latestParam(MEM, src.param, src.event); // valor más reciente de un paso anterior (cualquier evento)
        case 'rows':
          var savedEl = clickedEl;
          clickedEl = null;
          try {
            return findRows(src.match)
              .slice(ROW_FROM)
              .map(function (row) {
                currentRow = row;
                var item = {};
                try {
                  for (var param in src.of) {
                    var value = tidy(param, resolve(src.of[param], param));
                    if (value != null) {
                      item[param] = value;
                    }
                  }
                } finally {
                  currentRow = null;
                }
                return item;
              })
              .filter(function (item) {
                return Object.keys(item).length;
              });
          } finally {
            clickedEl = savedEl;
          } /* en un listado, clickedEl es el contenedor: sus filas no son "el elemento clicado" */
        case 'element':
          if (!clickedEl) {
            return signalText || undefined;
          }
          if (src.attr) {
            return attrOf(clickedEl, src.attr);
          }
          if (clickedEl.tagName === 'SELECT') {
            return (clickedEl.options[clickedEl.selectedIndex] || {}).text;
          }
          if (clickedEl.tagName === 'INPUT' && /^(radio|checkbox)$/.test(clickedEl.type)) {
            return fieldLabel(clickedEl);
          }
          if (clickedEl.tagName === 'INPUT' && clickedEl.type === 'range') {
            return clickedEl.value;
          }
          return visibleText(clickedEl); // en filtros: la opción elegida, nunca texto escrito
        case 'const':
          return src.value;
        case 'dom':
          var query = src.near ? queryNear : queryOne,
            node = query(src.selector);
          if (!node) {
            (src.fallbacks || []).some(function (fallback) {
              return (node = query(fallback));
            });
          }
          return node && (src.attr ? attrOf(node, src.attr) : node.textContent.trim());
        case 'meta':
          var meta = queryOne('meta[property="' + src.name + '"],meta[name="' + src.name + '"]');
          return meta && meta.content;
        case 'global':
          return walkPath(window, src.path);
        case 'url_param':
          var urlParam = new URLSearchParams(location.search).get(src.name);
          if (urlParam == null && location.hash.indexOf('=') > 0) {
            urlParam = new URLSearchParams(location.hash.slice(1)).get(src.name.replace(/^#/, ''));
          }
          return urlParam;
        case 'path':
          var segments = location.pathname.split('/').filter(Boolean);
          if (src.pattern) {
            var matched;
            try {
              matched = location.pathname.match(new RegExp(src.pattern, 'i'));
            } catch (e) {}
            return matched ? (matched[1] != null ? matched[1] : matched[0]) : undefined;
          }
          return segments[src.index < 0 ? segments.length + src.index : src.index || 0]; // segmento de la ruta: /checkout/order-received/5025/
        case 'url':
          var hit;
          try {
            hit = (location.pathname + location.search + location.hash).match(new RegExp(src.pattern, 'i'));
          } catch (e) {}
          return hit ? (hit[1] != null ? hit[1] : hit[0]) : undefined;
        case 'storage':
          var stored = (src.store === 'session' ? sessionStorage : localStorage).getItem(src.key);
          return src.path ? walkPath(JSON.parse(stored), src.path) : stored;
        case 'cookie':
          var cookie = document.cookie.split('; ').filter(function (pair) {
            return pair.indexOf(src.name + '=') === 0;
          })[0];
          return cookie && decodeURIComponent(cookie.slice(src.name.length + 1));
        case 'message':
          if (!src.path || sensitiveName.test(src.path)) {
            return;
          }
          for (var pos = recentMessages.length - 1; pos >= 0; pos--) {
            if (
              isAllowedOrigin(recentMessages[pos].o) &&
              (!src.origin || src.origin === recentMessages[pos].o)
            ) {
              var messageValue = walkPath(recentMessages[pos].d, src.path);
              if (messageValue != null) {
                return messageValue;
              }
            }
          }
          return;
        case 'jsonld':
          var scripts = document.querySelectorAll('script[type="application/ld+json"]');
          for (var i = 0; i < scripts.length; i++) {
            var found = walkPath(JSON.parse(scripts[i].textContent), src.path);
            if (found != null) {
              return found;
            }
          }
          return;
        case 'array':
          return src.of.map(function (sub) {
            var item = {};
            for (var name in sub) {
              var x = tidy(name, resolve(sub[name], name));
              if (x != null) {
                item[name] = x;
              }
            }
            return item;
          });
      }
    } catch (e) {}
  }
  // Cadena de respaldos: si la fuente principal no da valor, se prueban las de "or" en orden (página → URL → ruta → almacenamiento…).
  function resolve(source, param) {
    var value = resolveOne(source, param);
    if (value == null && source && source.or) {
      for (var i = 0; i < source.or.length && value == null; i++) {
        value = resolve(source.or[i], param);
      }
    }
    return value;
  }
  // Tipos y cordura por nombre de parámetro: los numéricos salen como número; un nombre sin letras ni dígitos ("$", "×") se descarta.
  var numericParams =
      /^(value|price|quantity|discount|tax|shipping|index|percent|depth|.*_(value|price|amount|count|qty|percent))$/,
    nameParams = /^(item_name|item_id|item_brand|item_category\d?|item_variant|.*_(name|title|id))$/;
  function tidy(param, raw) {
    if (raw == null) {
      return raw;
    }
    if (numericParams.test(param) && typeof raw === 'string') {
      var number = parseNumber(raw);
      return isFinite(number) ? number : null;
    }
    if (nameParams.test(param) && typeof raw === 'string' && !/[A-Za-zÀ-ÿ0-9]/.test(raw)) {
      return null;
    }
    return raw;
  }
  function resolveOne(source, name) {
    var value = readSource(source);
    if (value == null || value === '') {
      return null;
    }
    if (
      source.source === 'array' ||
      source.source === 'rows' ||
      (source.source === 'memory' && typeof value === 'number')
    ) {
      return value;
    }
    if (typeof value === 'object') {
      return cleanDeep(value, name, 0);
    }
    if (source.extract === 'number' || source.type === 'number') {
      value = parseNumber(value);
      return isFinite(value) ? value : null;
    }
    return cleanValue(name, value);
  }
  // Obligatorios GA4 por evento de ecommerce (igual que src/catalog.js).
  var requiredParams = {
    purchase: ['transaction_id', 'currency', 'value', 'items'],
    refund: ['transaction_id', 'currency', 'value', 'items'],
    add_to_cart: ['currency', 'value', 'items'],
    remove_from_cart: ['currency', 'value', 'items'],
    add_to_wishlist: ['currency', 'value', 'items'],
    remove_from_wishlist: ['currency', 'value', 'items'],
    view_item: ['currency', 'value', 'items'],
    view_cart: ['currency', 'value', 'items'],
    begin_checkout: ['currency', 'value', 'items'],
    add_shipping_info: ['currency', 'value', 'items'],
    add_payment_info: ['currency', 'value', 'items'],
    view_item_list: ['items'],
    select_item: ['items']
  };
  function fillTemplate(pattern, values) {
    if (typeof pattern === 'string') {
      return pattern in values ? values[pattern] : pattern;
    }
    var out = {};
    for (var key in pattern) {
      out[key] = fillTemplate(pattern[key], values);
    }
    return out;
  }
  // via: en páginas, si se llegó tras una acción (o desde otro sitio) y no por recarga/visita directa.
  // later: en páginas, qué hacer si falta un obligatorio (el contenido puede pintarse después) en vez de darlo ya por no resuelto.
  // ctx: contexto actual del elemento o la página, para el aviso de una receta que ya no lee un dato obligatorio.
  function fire(fp, r, el, via, later, ctx) {
    if (!active) {
      return;
    }
    adoptSiteEvents();
    var since = Date.now() - 3000;
    if (ctx && ctx.tag === 'route') {
      since = Math.min(since, pageStartedAt);
    } // evento de página: cuenta todo lo enviado desde que empezó
    clickedEl = el || null;
    var data = {},
      count = 0,
      config = recipeSet.config || {};
    for (var name in r.params) {
      var read = tidy(name, resolve(r.params[name], name));
      if (read == null || (Array.isArray(read) && !read.length)) {
        continue;
      }
      if (name.length <= 40 && count++ < 25) {
        data[name] = read;
      }
    }
    var kind = requiredParams[r.event] ? 'ecommerce' : r.kind; // un evento del esquema de ecommerce siempre sale con el envoltorio de ecommerce
    // Eventos de producto (GA4): value = suma de precio × cantidad de los items. En carrito/checkout/compra manda el total de la página
    // (puede incluir envío, impuestos o descuentos), así que ahí no se toca.
    if (
      /^(add_to_cart|remove_from_cart|view_item|select_item|add_to_wishlist|remove_from_wishlist)$/.test(
        r.event
      ) &&
      data.items &&
      data.items.length
    ) {
      var itemsValue = sumItems(
        data.items.map(function (item) {
          return { price: item.price, quantity: item.quantity || 1 };
        })
      );
      if (itemsValue != null) {
        data.value = itemsValue;
      }
    }
    if (data.items && data.items.length) {
      data.items = data.items.filter(function (item) {
        return item && (item.item_id != null || item.item_name != null);
      });
    } // GA4: cada item con item_id o item_name
    if (laterSteps.test(r.event) && deferredPushes.length) {
      deferredPushes.slice().forEach(function (deferred) {
        deferred();
      });
    } // el paso anterior, aún en espera, completa este
    if (requiredParams[r.event]) {
      var filled = fillFromMemory(r.event, data),
        missing = requiredParams[r.event].filter(function (param) {
          return data[param] == null;
        });
      if (missing.length) {
        if (later) {
          return later();
        }
        if (!r.preview) {
          unresolvedCounts[fp] = (unresolvedCounts[fp] || 0) + 1;
          hasChanges = 1;
          if (hasConsent() || !laterSteps.test(r.event)) {
            reportMissing(fp, missing, ctx);
          }
        }
        panel(r.preview ? 'simulación' : 'push', { no_emitido: r.out || r.event, faltan: missing }, 1);
        return log('no emitido, faltan:', missing);
      }
    } else if (config.source) {
      data.source = config.source;
    }
    var eventName = r.out || r.event;
    if (eventName.length > 40) {
      if (!r.preview) {
        unresolvedCounts[fp] = (unresolvedCounts[fp] || 0) + 1;
        hasChanges = 1;
      }
      panel('push', { no_emitido: eventName, motivo: 'nombre de más de 40 caracteres (límite de GA4)' }, 1);
      return;
    }
    var truncate = function (target) {
      for (var x in target) {
        if (typeof target[x] === 'string' && target[x].length > 100) {
          target[x] = target[x].slice(0, 100);
          log('recortado a 100 caracteres (GA4):', x);
        }
      }
    };
    truncate(data);
    if (data.items) {
      data.items = data.items.slice(0, 200);
      data.items.forEach(truncate);
    }
    var template = (config.template || {})[kind] || (config.template || {}).custom || { event: '{{event}}' },
      values = { '{{event}}': r.out || r.event, '{{params}}': data, '{{ecommerce}}': data },
      obj = fillTemplate(template, values);
    var confirmation = r.confirm,
      note = confirmation
        ? confirmation.from
          ? 'Solo cuenta tras una acción.'
          : 'Se enviará cuando el sitio confirme.'
        : '';
    if (filled && filled.length) {
      note = (note ? note + ' · ' : '') + 'Completado con pasos anteriores: ' + filled.join(', ');
    }
    if (r.preview) {
      log('simulación (propuesto, sin enviar)', obj, note);
      return panel('simulación', obj, 0, note);
    } // solo debug: no toca el dataLayer
    if (confirmation && confirmation.from && !via) {
      log('no emitido: recarga o visita directa', obj);
      return panel(
        'push',
        { no_emitido: obj.event_name || obj.event, motivo: 'recarga o visita directa' },
        1
      );
    }
    if (confirmation && confirmation.p) {
      WAITING.push({
        since: since,
        fp: fp,
        obj: obj,
        ev: r.event,
        data: data,
        re: function () {
          var savedEl = clickedEl,
            added = 0;
          clickedEl = el || null;
          try {
            for (var name in r.params) {
              if (data[name] == null) {
                var fresh = tidy(name, resolve(r.params[name], name));
                if (fresh != null && !(Array.isArray(fresh) && !fresh.length)) {
                  data[name] = fresh;
                  added = 1;
                }
              }
            }
          } catch (e) {}
          clickedEl = savedEl;
          if (added) {
            log('leídos al confirmar:', data);
          }
          return added
            ? fillTemplate(template, {
                '{{event}}': r.out || r.event,
                '{{params}}': data,
                '{{ecommerce}}': data
              })
            : obj;
        },
        c: confirmation,
        t: Date.now(),
        base: confirmation.ok ? countMatches(confirmation.ok) : 0
      });
      log('esperando confirmación', confirmation);
      return panel('espera', obj, 0, note);
    }
    emit(fp, obj, r.event, data, since);
  }
  // ---- seguimiento y envío por lotes (un paquete por sesión) ----
  // onlyResult=1: solo añade el resultado a una acción ya registrada (no cuenta un paso nuevo)
  function track(fp, ctx, result, onlyResult) {
    if (!onlyResult) {
      stepCount++;
      try {
        sessionStorage.setItem('az_n', stepCount);
      } catch (e) {}
      if (BRIDGE) {
        postTo(window.parent, BRIDGE, { t: 'n', n: stepCount });
      }
      kidFrames.forEach(function (child) {
        postTo(child.w, child.o, { t: 'n', n: stepCount });
      });
      sessionSteps.push({ fp: fp, n: stepCount });
      if (sessionSteps.length > 100) {
        sessionSteps.shift();
      }
    }
    hasChanges = 1;
    if (SATURATED[fp]) {
      return;
    }
    var key = fp + (result ? hash(JSON.stringify(result)) : '');
    if (seenKeys[key]) {
      return;
    }
    seenKeys[key] = 1;
    pendingItems[fp] = {
      fp: fp,
      ctx: ctx || (pendingItems[fp] && pendingItems[fp].ctx),
      outcome: result || (pendingItems[fp] && pendingItems[fp].outcome)
    };
  }
  var internalVisit = (function () {
      try {
        var match = location.search.match(/argoz_internal=(\d)/);
        if (match) {
          if (match[1] === '1') {
            localStorage.setItem('az_int', '1');
          } else {
            localStorage.removeItem('az_int');
          }
        }
        return localStorage.getItem('az_int') === '1';
      } catch (e) {
        return false;
      }
    })(),
    isBot = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|prerender/i.test(navigator.userAgent || '');
  // Paquetes por enviar. El navegador admite 64 KB en vuelo al salir de la página: se divide, y lo que no salió (sin cupo, sin red, error
  // del servidor) espera en esta pestaña y se envía en el siguiente intento o en la página siguiente.
  var queueKey = 'az_q_' + siteId,
    sendQueue = [],
    inFlight = null,
    maxPacketBytes = 60000,
    RAW_KEYS = /^(site|sid|fp|sel|near|formId)$/; // RAW_KEYS: identificadores y selectores, no se enmascaran
  function loadQueue() {
    try {
      var stored = JSON.parse(sessionStorage.getItem(queueKey) || '[]');
      sendQueue = Array.isArray(stored) ? stored : [];
    } catch (e) {}
  }
  loadQueue();
  // El paquete en vuelo (inFlight) también se guarda: si la página se cierra a medias se repite, que es mejor que perderlo.
  function saveQueue() {
    sendQueue = sendQueue.slice(-10);
    try {
      var all = inFlight ? [inFlight].concat(sendQueue) : sendQueue;
      if (all.length) {
        sessionStorage.setItem(queueKey, JSON.stringify(all));
      } else {
        sessionStorage.removeItem(queueKey);
      }
    } catch (e) {}
  }
  function pack(packet) {
    return JSON.stringify(packet, function (key, value) {
      return RAW_KEYS.test(key) ? value : mask(value);
    });
  }
  function drain(leaving) {
    while (sendQueue.length) {
      var beaconSent = false;
      try {
        beaconSent =
          !!navigator.sendBeacon &&
          navigator.sendBeacon(apiOrigin + '/collect', new Blob([sendQueue[0]], { type: 'text/plain' }));
      } catch (e) {}
      if (!beaconSent) {
        break;
      }
      sendQueue.shift();
    }
    if (sendQueue.length && !inFlight) {
      var body = (inFlight = sendQueue.shift()),
        putBack = function () {
          inFlight = null;
          sendQueue.unshift(body);
          saveQueue();
        };
      try {
        nativeFetch
          .call(window, apiOrigin + '/collect', {
            method: 'POST',
            keepalive: !!leaving || document.visibilityState === 'hidden',
            headers: { 'content-type': 'text/plain' },
            body: body
          })
          .then(function (response) {
            if (response.status >= 500 || response.status === 429) {
              return putBack();
            }
            inFlight = null;
            saveQueue();
            if (sendQueue.length) {
              drain();
            }
          }, putBack);
      } catch (e) {
        putBack();
      }
    }
    saveQueue();
  }
  function flush(leaving) {
    if (!active || (!hasChanges && !sendQueue.length)) {
      return;
    }
    if (internalVisit || isBot) {
      hasChanges = 0;
      pendingItems = {};
      fireCounts = {};
      coveredCounts = {};
      unresolvedCounts = {};
      sessionSteps = [];
      valueSamples = {};
      presenceReports = [];
      SITE_NEW_EVENTS = [];
      return;
    }
    if (hasChanges) {
      var items = Object.keys(pendingItems).map(function (fp) {
          return pendingItems[fp];
        }),
        packet = {
          site: siteId,
          sid: sessionId,
          items: [],
          fires: fireCounts,
          unresolved: unresolvedCounts,
          steps: sessionSteps
        };
      if (!sentOnce && pageInventory) {
        packet.inv = pageInventory;
      }
      if (Object.keys(valueSamples).length) {
        packet.vals = valueSamples;
      }
      if (SITE_NEW_EVENTS.length) {
        packet.dl = SITE_NEW_EVENTS;
      }
      if (presenceReports.length) {
        packet.pres = presenceReports;
      }
      if (Object.keys(coveredCounts).length) {
        packet.covered = coveredCounts;
      }
      var size = new Blob([pack(packet)]).size;
      items.forEach(function (item) {
        var bytes = new Blob([pack(item)]).size + 1;
        if (packet.items.length && size + bytes > maxPacketBytes) {
          sendQueue.push(pack(packet));
          packet = { site: siteId, sid: sessionId, items: [], fires: {}, unresolved: {}, steps: [] };
          size = 200;
        }
        packet.items.push(item);
        size += bytes;
      });
      sendQueue.push(pack(packet));
      pendingItems = {};
      fireCounts = {};
      coveredCounts = {};
      unresolvedCounts = {};
      sessionSteps = [];
      valueSamples = {};
      presenceReports = [];
      SITE_NEW_EVENTS = [];
      hasChanges = 0;
      sentOnce = 1;
      log('enviado', items.length, 'huellas');
    }
    drain(leaving === true);
  }
  // Receta que ya no lee un dato obligatorio: se avisa una vez por sesión con el contexto actual, para que la IA proponga otra.
  function reportMissing(fp, missing, ctx) {
    try {
      if (internalVisit || isBot) {
        return;
      }
      var sentList = [];
      try {
        sentList = JSON.parse(sessionStorage.getItem('az_rep') || '[]');
      } catch (e) {}
      if (!Array.isArray(sentList)) {
        sentList = [];
      }
      if (reported[fp] || sentList.indexOf(fp) >= 0) {
        return;
      }
      reported[fp] = 1;
      sentList.push(fp);
      try {
        sessionStorage.setItem('az_rep', JSON.stringify(sentList));
      } catch (e) {}
      var info = { site: siteId, sid: sessionId, fp: fp, missing: missing };
      if (ctx) {
        ctx.rows = rowsContext();
        ctx.view = pageView();
        ctx.currency = declaredCurrency();
        ctx.stores = storageShape();
        info.ctx = ctx;
      }
      var text = pack(info);
      if (new Blob([text]).size > maxPacketBytes) {
        delete info.ctx;
        text = pack(info);
      }
      var beaconSent = false;
      try {
        beaconSent =
          !!navigator.sendBeacon &&
          navigator.sendBeacon(apiOrigin + '/report', new Blob([text], { type: 'text/plain' }));
      } catch (e) {}
      if (!beaconSent) {
        nativeFetch
          .call(window, apiOrigin + '/report', {
            method: 'POST',
            keepalive: true,
            headers: { 'content-type': 'text/plain' },
            body: text
          })
          .catch(function () {});
      }
    } catch (e) {
      log('error al avisar', e && e.message);
    }
  }
  var reported = {};
  window.argozFlush = flush;
  // depuración: ver la huella de un elemento
  if (debugOn) {
    window.argozFp = function (el) {
      return fingerprintFor(el, describe(el));
    };
  }
  // depuración: probar una receta
  if (debugOn) {
    window.argozResolve = function (spec, el) {
      clickedEl = el || null;
      try {
        return resolve(spec);
      } finally {
        clickedEl = null;
      }
    };
  }
  document.addEventListener('visibilitychange', function () {
    document.visibilityState === 'hidden' && flush();
  });
  window.addEventListener('pagehide', function () {
    giveUp();
    flush(true);
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) {
      inFlight = null;
      loadQueue();
    }
  }); // al volver atrás, lo que otra página ya envió no se repite
  if (sendQueue.length) {
    setTimeout(flush, 0);
  }
  if (debugOn) {
    setInterval(flush, 4000);
  }
  // Huella: los dígitos del texto no cuentan ("Carrito (2)" = "Carrito (3)", "Añadir – $24.990" = "Añadir – $19.990").
  // Botones de valor repetidos sin enlace (días, horas, tallas, pestañas, compartir): todo el grupo es UNA huella y
  // el botón concreto se lee con {source:'element'}. Los enlaces no se agrupan (su destino ya los distingue).
  function twinGroup(el, ctx) {
    try {
      if (ctx.href || ctx.tag === 'form' || !el.parentElement) {
        return null;
      }
      var parent = el.parentElement,
        siblings = [].filter.call(parent.children, function (sibling) {
          return sibling !== el && isTwin(sibling, el);
        });
      if (siblings.length < 2) {
        return null;
      }
      return {
        key: 'grp|' + ctx.tag + '|' + ctx.role + '|' + ctx.type + '|' + selectorOf(parent),
        count: siblings.length + 1,
        options: siblings.slice(0, 6).map(function (sibling) {
          return scrub(visibleText(sibling));
        })
      };
    } catch (e) {
      return null;
    }
  }
  // Huella de un clic. 1) botones gemelos en el mismo contenedor → una huella para el grupo; 2) elemento dentro de un bloque que se
  // repite (tarjetas de un listado) → huella por estructura (posición dentro de la tarjeta + lista), sin texto ni enlace, para que
  // todo el listado sea un solo evento; 3) si no, rasgos del elemento (texto con números normalizados, destino, campos).
  function componentKey(el, ctx) {
    if (ctx.tag === 'form') {
      return null;
    }
    var item = itemOf(el);
    if (!item || item.twins < 1 || !item.el.parentElement) {
      return null;
    }
    var path = [];
    for (var target = el, i = 0; target && target !== item.el && i < 8; target = parentOf(target), i++) {
      var tag = target.tagName,
        nth = 1;
      for (var other = target.previousElementSibling; other; other = other.previousElementSibling) {
        if (other.tagName === tag) {
          nth++;
        }
      }
      path.unshift(tag.toLowerCase() + nth);
    }
    // (el bucle anterior) posición entre hermanos del mismo tipo: distingue el enlace del producto del botón de carrito
    return {
      key:
        'cmp|' +
        ctx.tag +
        '|' +
        (ctx.role || '') +
        '|' +
        (ctx.type || '') +
        '|' +
        path.join('>') +
        '|' +
        selectorOf(item.el.parentElement),
      count: item.twins + 1
    };
  }
  function fingerprintFor(el, ctx) {
    var grp = twinGroup(el, ctx),
      component = grp ? null : componentKey(el, ctx);
    return {
      g: grp,
      cmp: component,
      fp: grp
        ? hash(grp.key)
        : component
          ? hash(component.key)
          : hash(
              [ctx.tag, ctx.role, ctx.type, (ctx.text || '').replace(/\d+/g, '#'), ctx.href, ctx.fields].join(
                '|'
              )
            )
    };
  }
  function fpOf(el) {
    return fingerprintFor(el, describe(el)).fp;
  } // usada por "Ver en el sitio" y por la comprobación de presencia
  function handleAction(el) {
    if (!active || isIgnoredPath()) {
      return;
    }
    var ctx = describe(el),
      fpInfo = fingerprintFor(el, ctx),
      grp = fpInfo.g,
      fp = fpInfo.fp;
    if (grp) {
      ctx.group = { count: grp.count, options: grp.options };
    }
    if (fpInfo.cmp) {
      ctx.cmp = { count: fpInfo.cmp.count };
    }
    actionTimes.push(Date.now());
    if (actionTimes.length > 50) {
      actionTimes.shift();
    }
    if (!SATURATED[fp] && !seenKeys[fp]) {
      ctx.rows = rowsContext();
      ctx.view = pageView();
      ctx.currency = declaredCurrency();
      ctx.stores = storageShape();
    } // contexto caro solo la primera vez en la sesión
    var RW = itemOf(el),
      numbersBefore = RW && RW.twins ? rowNumbers(RW.el) : null,
      total = RW && RW.twins ? RW.twins + 1 : 0;
    lastFp = fp;
    if (recipeSet.recipes[fp]) {
      fire(fp, recipeSet.recipes[fp], el, null, null, ctx);
    }
    lastAction = { x: ctx.text || ctx.href || ctx.formId || ctx.fields || ctx.tag, t: Date.now() };
    try {
      sessionStorage.setItem('az_prev', JSON.stringify({ fp: fp, t: lastAction.t, x: lastAction.x }));
    } catch (e) {}
    track(fp, ctx, null); // se registra ya: si la acción navega, la página se descarga antes de ver el resultado
    watchOutcome(function (result) {
      try {
        sessionStorage.removeItem('az_prev');
      } catch (e) {}
      if (numbersBefore) {
        var removed = !RW.el.isConnected,
          numbersAfter = removed ? null : rowNumbers(RW.el),
          rowsAfter = removed || !RW.el.parentElement ? total - 1 : RW.el.parentElement.children.length;
        if (removed || numbersAfter.join() !== numbersBefore.join()) {
          result.row = {
            removed: removed,
            before: numbersBefore,
            after: numbersAfter,
            rows_before: total,
            rows_after: rowsAfter
          };
        }
      }
      track(fp, null, result, 1);
    });
  }
  // Números visibles de una fila (cantidades, precios) y valores de sus campos numéricos: para ver si la acción cambió la fila.
  function rowNumbers(el) {
    var out = visibleTexts(el, null, 20)
      .filter(function (text) {
        return /\d/.test(text.t);
      })
      .map(function (text) {
        return scrub(text.t).slice(0, 20);
      });
    [].forEach.call(el.querySelectorAll('input[type=number],select'), function (input) {
      if (/^\d+$/.test(input.value)) {
        out.push('campo:' + input.value);
      }
    });
    return out.slice(0, 8);
  }
  // Clics: controles conocidos y, si no hay ninguno, cualquier cosa que se comporte como clicable (cursor de mano, onclick,
  // tabindex): imágenes de galería, tarjetas, pestañas hechas con div… Funciona con cualquier stack.
  var clickTargets =
    'a,button,summary,[role=button],[role=tab],[role=link],[role=menuitem],[role=option],[role=switch],input[type=submit],input[type=button]';
  function parentOf(target) {
    return (
      target.parentElement ||
      (target.getRootNode && target.getRootNode() !== document && target.getRootNode().host) ||
      null
    );
  } // padre, cruzando Shadow DOM
  function clickable(target) {
    var el = target.closest && target.closest(clickTargets);
    if (el) {
      return el;
    }
    for (var ancestor = target, j = 0; ancestor && j < 8; ancestor = parentOf(ancestor), j++) {
      if (ancestor.nodeType === 1 && ancestor.matches && ancestor.matches(clickTargets)) {
        return ancestor;
      }
    }
    for (
      var cur = target, i = 0;
      cur && cur.nodeType === 1 && cur !== document.body && i < 4;
      cur = parentOf(cur), i++
    ) {
      try {
        if (
          cur.hasAttribute('onclick') ||
          (cur.tabIndex >= 0 && cur.tagName !== 'INPUT') ||
          /^(pointer|zoom-in|zoom-out)$/.test(getComputedStyle(cur).cursor)
        ) {
          return cur;
        }
      } catch (e) {}
    }
    return null;
  }
  // Un fallo de Argoz nunca llega a la consola ni a la página.
  function safe(handler) {
    return function (event) {
      try {
        handler(event);
      } catch (x) {
        log('error', x && x.message);
      }
    };
  }
  var onSubmit = safe(function (event) {
    handleAction(event.target);
  });
  document.addEventListener(
    'click',
    safe(function (event) {
      scanDataLayer();
      setTimeout(scanDataLayer, 0);
      var target = (event.composedPath && event.composedPath()[0]) || event.target;
      if (
        panelNode &&
        (panelNode.contains(target) || (event.composedPath && event.composedPath().indexOf(panelNode) >= 0))
      ) {
        return;
      }
      var root = target.getRootNode && target.getRootNode();
      if (root && root.host && !root.__az) {
        root.__az = 1;
        root.addEventListener('submit', onSubmit, { capture: true, passive: true });
      } // "submit" no sale de un Shadow DOM: se escucha dentro
      var el = clickable(target);
      if (el && !(el.type === 'submit' && el.form)) {
        handleAction(el);
      }
    }),
    { capture: true, passive: true }
  );
  document.addEventListener('submit', onSubmit, { capture: true, passive: true });

  // ---- señales sin clic (scroll, video, iframes, filtros, vistas de listas) ----
  // Cada una es una "huella" más: la IA decide si vale algo y cómo llamarla. text distingue la variante (75%, complete, host…).
  function pageKind() {
    var type = jsonLdTypes().filter(function (type) {
        return !/^(WebSite|WebPage|Organization|Corporation|LocalBusiness|BreadcrumbList|SiteNavigationElement|SearchAction|ImageObject|Person)$/.test(
          type
        );
      })[0],
      ogType = queryOne('meta[property="og:type"]');
    return type || (ogType && ogType.content !== 'website' && ogType.content) || 'page';
  }
  function signal(tag, el, text, key, extra) {
    if (!active || isIgnoredPath()) {
      return;
    }
    try {
      var fp = hash(tag + '|' + key);
      if (recipeSet.recipes[fp]) {
        signalText = String(text || '');
        try {
          fire(fp, recipeSet.recipes[fp], el, true);
        } finally {
          signalText = null;
        }
      }
      if (SATURATED[fp] || seenKeys[fp]) {
        return track(fp, null, null);
      }
      var ctx = {
        tag: tag,
        role: '',
        type: '',
        text: scrub(String(text || '')).slice(0, 60),
        path: routeOf(location.pathname),
        title: scrub(document.title).slice(0, 60),
        heading: el ? headingOf(el) : '',
        types: jsonLdTypes(),
        view: pageView(),
        currency: declaredCurrency()
      };
      for (var prop in extra) {
        ctx[prop] = extra[prop];
      }
      if (el && el.nodeType === 1) {
        ctx.item = itemContext(el);
        ctx.data = [].filter
          .call(el.attributes, function (attr) {
            return /^data-/.test(attr.name);
          })
          .map(function (attr) {
            return attr.name;
          })
          .slice(0, 8);
      }
      track(fp, ctx, null);
    } catch (e) {
      log('error en señal', tag, e && e.message);
    }
  }
  // Filtros y opciones: desplegables, casillas y opciones (nunca campos de texto). Solo la etiqueta del campo y la opción elegida.
  function fieldLabel(el) {
    var label = (el.id && queryOne('label[for="' + CSS.escape(el.id) + '"]')) || el.closest('label');
    return (
      visibleText(label || el.closest('fieldset') || el) || el.getAttribute('aria-label') || el.name || ''
    );
  }
  document.addEventListener(
    'change',
    safe(function (event) {
      var el = event.target;
      if (!el || !/^(SELECT|INPUT)$/.test(el.tagName)) {
        return;
      }
      if (el.tagName === 'INPUT' && !/^(radio|checkbox|range)$/.test(el.type)) {
        return;
      }
      var label =
        el.tagName === 'SELECT'
          ? el.getAttribute('aria-label') || el.name || fieldLabel(el)
          : el.type === 'radio'
            ? el.name || fieldLabel(el)
            : fieldLabel(el);
      signal('change', el, label, el.tagName + '|' + el.type + '|' + (el.name || label), {
        choice: scrub(
          el.tagName === 'SELECT' ? (el.options[el.selectedIndex] || {}).text || '' : fieldLabel(el)
        ).slice(0, 60)
      });
    }),
    { capture: true, passive: true }
  );
  // Scroll por umbrales, por tipo de página (artículo, producto, página…), no por URL.
  var scrollSeen = {};
  function onScrolled() {
    var scrollable =
      Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - innerHeight;
    if (scrollable < 200) {
      return;
    }
    var percent = (scrollY / scrollable) * 100;
    log('scroll', Math.round(percent) + '%', active, isIgnoredPath());
    [25, 50, 75, 90].forEach(function (mark) {
      if (percent >= mark && !scrollSeen[mark]) {
        scrollSeen[mark] = 1;
        signal('scroll', null, mark + '%', mark + '|' + pageKind(), { depth: mark });
      }
    });
  }
  var scrollTimer = 0;
  addEventListener(
    'scroll',
    function () {
      if (scrollTimer) {
        return;
      }
      scrollTimer = setTimeout(function () {
        scrollTimer = 0;
        onScrolled();
      }, 300);
    },
    { passive: true }
  );
  // Video HTML5 (los eventos de medios no burbujean, pero se capturan en document).
  function mediaLabel(player) {
    var src = player.currentSrc || player.src || '';
    return (
      player.getAttribute('title') ||
      player.getAttribute('aria-label') ||
      headingOf(player) ||
      src.split('/').pop().split('?')[0]
    );
  }
  document.addEventListener(
    'play',
    function (event) {
      var media = event.target;
      if (!media || (media.tagName !== 'VIDEO' && media.tagName !== 'AUDIO')) {
        return;
      }
      if (!media.__az) {
        media.__az = {};
        signal('video', media, 'start', 'start', {
          media: mediaLabel(media),
          duration: Math.round(media.duration || 0)
        });
      }
    },
    true
  );
  document.addEventListener(
    'timeupdate',
    function (event) {
      var media = event.target;
      if (!media || !media.__az || !media.duration) {
        return;
      }
      var percent = (media.currentTime / media.duration) * 100;
      [25, 50, 75].forEach(function (step) {
        if (percent >= step && !media.__az[step]) {
          media.__az[step] = 1;
          signal('video', media, 'progress ' + step + '%', 'progress|' + step, {
            media: mediaLabel(media),
            percent: step
          });
        }
      });
    },
    true
  );
  document.addEventListener(
    'ended',
    function (event) {
      var media = event.target;
      if (!media || !media.__az) {
        return;
      }
      signal('video', media, 'complete', 'complete', { media: mediaLabel(media) });
    },
    true
  );
  // Iframes (YouTube, Vimeo, mapas, pasarelas): su interior es invisible, pero se nota cuando el usuario entra a interactuar.
  addEventListener('blur', function () {
    setTimeout(function () {
      var frame = document.activeElement;
      if (!frame || frame.tagName !== 'IFRAME') {
        return;
      }
      var host = '';
      try {
        host = new URL(frame.src, location.href).host;
      } catch (e) {}
      if (frame.__az) {
        return;
      }
      frame.__az = 1;
      signal('frame', frame, frame.title || host, host === location.host ? 'own|' + frame.title : host, {
        host: host === location.host ? '(mismo dominio)' : host
      });
    }, 0);
  });
  // Vista de listas: cuando un listado repetido (productos, propiedades, artículos) entra en pantalla.
  var listIntersection = null,
    listMutation = null; // observadores del listado de la página actual
  function watchLists(page, attempt) {
    try {
      if (page !== currentPage || !('IntersectionObserver' in window)) {
        return;
      }
      var rows = findRows();
      if (rows.length < 3) {
        if (attempt < 3) {
          setTimeout(function () {
            watchLists(page, attempt + 1);
          }, 1000);
        }
        return;
      }
      var box = rows[0].parentElement;
      var observer = (listIntersection = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              observer.disconnect();
              signal('list', box, rows.length + ' elementos', 'list|' + pageKind(), {
                count: rows.length,
                rows: rowsContext()
              });
              watchListGrowth(box, rows.length);
            }
          });
        },
        { threshold: 0.3 }
      ));
      observer.observe(box);
    } catch (e) {}
  }
  // Cuando la lista crece (scroll infinito, "cargar más"): se envía solo la tanda nueva.
  function watchListGrowth(box, initialCount) {
    try {
      var reportedCount = initialCount,
        observer = (listMutation = new MutationObserver(function () {
          var rows = findRows(),
            count = rows.length;
          if (count >= reportedCount + 3 && rows[0] && rows[0].parentElement === box) {
            var from = reportedCount;
            reportedCount = count;
            ROW_FROM = from;
            try {
              signal('list', box, count + ' elementos', 'list|' + pageKind(), { count: count });
            } finally {
              ROW_FROM = 0;
            }
          }
        }));
      observer.observe(box, { childList: true });
    } catch (e) {}
  }
  // rutas (SPA y carga inicial). Contexto en bruto para que la IA decida si la página tiene valor (producto, confirmación, etc.)
  // Página actual: ruta, parámetros propios (no los de campaña) y #/ruta. Si no cambia, no es otra vista (replaceState del framework, anclas).
  var currentPage = null,
    pageStartedAt = 0,
    ready = 0,
    openPage = null,
    trackingKeys = /^(argoz_|utm_|gclid|fbclid|gbraid|wbraid|msclkid|_gl)/;
  function pageKey() {
    var params = [];
    new URLSearchParams(location.search).forEach(function (value, name) {
      if (!trackingKeys.test(name)) {
        params.push(name + '=' + value);
      }
    });
    return location.pathname + '?' + params.join('&') + (/^#(\/|!)/.test(location.hash) ? location.hash : '');
  }
  // pageStartedAt: cuándo empezó la página actual (0 en la carga inicial). Se anota en cada cambio de ruta, aunque Argoz aún no haya empezado.
  var lastPageKey = pageKey();
  // openPage: evento de página al que aún le falta un dato. Si se abandona la página, queda como no resuelto.
  function giveUp() {
    if (openPage) {
      unresolvedCounts[openPage] = (unresolvedCounts[openPage] || 0) + 1;
      openPage = null;
      hasChanges = 1;
    }
  }
  function firePage(fp, recipe, via, page, ctx) {
    var attempt = 0;
    (function go() {
      openPage = null;
      fire(
        fp,
        recipe,
        null,
        via,
        attempt < 3
          ? function () {
              if (!recipe.preview) {
                openPage = fp;
              }
              setTimeout(function () {
                if (page === currentPage) {
                  go();
                }
              }, [500, 1500, 3000][attempt++]);
            }
          : null,
        ctx
      );
    })();
  }
  function onRoute() {
    scanDataLayer();
    var key = pageKey();
    if (key !== lastPageKey) {
      lastPageKey = key;
      pageStartedAt = Date.now();
    }
    setTimeout(function () {
      if (!active || !ready || isIgnoredPath()) {
        return;
      }
      var page = pageKey();
      if (page === currentPage) {
        return;
      }
      giveUp();
      currentPage = page;
      if (listIntersection) {
        listIntersection.disconnect();
      }
      if (listMutation) {
        listMutation.disconnect();
      }
      var h1 = queryOne('h1'),
        ogType = queryOne('meta[property="og:type"]'),
        ctx = {
          tag: 'route',
          role: '',
          type: '',
          text: '',
          path: routeOf(location.pathname),
          title: scrub(document.title).slice(0, 60),
          heading: h1 ? scrub(h1.textContent.trim()).slice(0, 60) : '',
          types: jsonLdTypes(),
          og: (ogType && ogType.content) || '',
          from: lastAction && Date.now() - lastAction.t < 1800000 ? lastAction.x : '',
          query: queryNames(),
          view: pageView(),
          rows: rowsContext(),
          currency: declaredCurrency(),
          stores: storageShape()
        },
        fp = hash('route|' + ctx.path),
        via = !!ctx.from || (firstLoad && navigationType === 'navigate' && !!document.referrer); // carga inicial: vale venir de otro sitio (p. ej. pasarela); recarga/atrás/directa: no
      lastAction = null;
      firstLoad = 0;
      scrollSeen = {};
      if (recipeSet.recipes[fp]) {
        firePage(fp, recipeSet.recipes[fp], via, page, ctx);
      }
      track(fp, ctx, null);
      setTimeout(function () {
        watchLists(page, 0);
      }, 800);
      checkPresence();
    }, 300);
  }
  var firstLoad = 1,
    stepPath = null,
    stepHeading = null,
    stepTurns = 0;
  function watchSteps() {
    try {
      if (!active || isIgnoredPath()) {
        return;
      }
      var path = location.pathname,
        headingEl = queryOne('h1') || queryOne('main h2'),
        text = headingEl ? scrub(headingEl.textContent.replace(/\s+/g, ' ').trim().slice(0, 60)) : '';
      if (path !== stepPath || !stepHeading) {
        stepPath = path;
        stepHeading = text;
        stepTurns = 0;
        return;
      }
      if (!text || text === stepHeading || stepTurns >= 20) {
        return;
      }
      stepHeading = text;
      stepTurns++;
      var ctx = {
          tag: 'route',
          role: '',
          type: '',
          text: '',
          path: routeOf(path),
          step: text,
          title: scrub(document.title).slice(0, 60),
          heading: text,
          types: jsonLdTypes(),
          og: '',
          from: lastAction && Date.now() - lastAction.t < 1800000 ? lastAction.x : '',
          query: queryNames(),
          view: pageView(),
          rows: rowsContext(),
          currency: declaredCurrency(),
          stores: storageShape()
        },
        fp = hash('route|' + ctx.path + '|paso|' + text.replace(/\d+/g, '#'));
      if (recipeSet.recipes[fp]) {
        fire(fp, recipeSet.recipes[fp], null, true);
      }
      track(fp, ctx, null);
    } catch (e) {}
  }
  setInterval(watchSteps, 1000);
  ['pushState', 'replaceState'].forEach(function (method) {
    var native = history[method];
    history[method] = function () {
      var result = native.apply(this, arguments);
      onRoute();
      return result;
    };
  });
  window.addEventListener('popstate', onRoute);
  window.addEventListener('hashchange', onRoute);
  // continuación entre páginas
  try {
    var previous = JSON.parse(sessionStorage.getItem('az_prev') || 'null');
    sessionStorage.removeItem('az_prev');
    if (previous && Date.now() - previous.t < 1800000) {
      lastAction = { x: previous.x || '', t: previous.t };
      var landedHeading = queryOne('h1,h2');
      track(
        previous.fp,
        null,
        {
          landed: {
            path: routeOf(location.pathname),
            title: scrub(document.title).slice(0, 60),
            h: landedHeading ? scrub(landedHeading.textContent.trim()).slice(0, 60) : '',
            query: queryNames()
          }
        },
        1
      );
    }
  } catch (e) {}
  // Solo se acepta una respuesta con la forma esperada; si no, siguen las recetas que ya había.
  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }
  function applyRecipes(res) {
    if (!isObject(res) || !isObject(res.recipes)) {
      return false;
    }
    for (var fp in res.recipes) {
      if (!isObject(res.recipes[fp]) || !isObject(res.recipes[fp].params)) {
        delete res.recipes[fp];
      }
    }
    res.saturated = Array.isArray(res.saturated) ? res.saturated : [];
    res.config = isObject(res.config) ? res.config : {};
    ['ignore', 'templates', 'clear_after', 'allowed_frame_origins'].forEach(function (key) {
      if (!Array.isArray(res.config[key])) {
        delete res.config[key];
      }
    });
    recipeSet = res;
    SATURATED = {};
    res.saturated.forEach(function (fp) {
      SATURATED[fp] = 1;
    });
    log('recetas', Object.keys(res.recipes).length);
    return true;
  }
  try {
    if (applyRecipes(JSON.parse(localStorage.getItem('argoz_r_' + siteId) || 'null'))) {
      ready = 1;
      hello();
    }
  } catch (e) {}
  pageInventory = inventory();
  fetch(apiOrigin + '/recipes?site=' + encodeURIComponent(siteId) + (debugOn ? '&preview=1' : ''))
    .then(function (response) {
      if (!response.ok) {
        throw 0;
      }
      return response.json();
    })
    .then(function (response) {
      if (applyRecipes(response) && !debugOn) {
        try {
          localStorage.setItem('argoz_r_' + siteId, JSON.stringify(response));
        } catch (e) {}
      }
    })
    .catch(function () {})
    .then(function () {
      ready = 1;
      hello();
      onRoute();
    });
  // "Ver en el sitio" (dashboard): ?argoz_find=<huella> resalta en la página el elemento con esa huella (solo lectura).
  // argoz_path: ruta esperada → si el sitio redirigió (login, paso previo) se avisa. argoz_sec: tipo de página → aviso específico.
  // argoz_cap: permiso firmado por el dashboard (1 h) → botón "Capturar esta ubicación" (captura desde el navegador de quien revisa).
  (function () {
    var query = new URLSearchParams(location.search),
      wantedFp = query.get('argoz_find');
    if (!wantedFp || !/^[0-9a-z]+$/.test(wantedFp)) {
      return;
    }
    var path = query.get('argoz_path'),
      section = query.get('argoz_sec'),
      captureToken = query.get('argoz_cap'),
      tries = 0,
      boxes = [];
    function trimSlash(path) {
      return (path || '').replace(/\/+$/, '') || '/';
    }
    function drawBox(el, first) {
      var rect = el.getBoundingClientRect(),
        frame = document.createElement('div');
      frame.style.cssText =
        'position:absolute;z-index:2147483646;pointer-events:none;border:3px solid #ff3d00;border-radius:6px;left:' +
        (rect.left + scrollX - 5) +
        'px;top:' +
        (rect.top + scrollY - 5) +
        'px;width:' +
        (rect.width + 10) +
        'px;height:' +
        (rect.height + 10) +
        'px';
      if (first) {
        var tag = document.createElement('div');
        tag.textContent = 'Argoz';
        tag.style.cssText =
          'position:absolute;top:-24px;left:-3px;background:#ff3d00;color:#fff;font:600 11px/1 system-ui,sans-serif;padding:5px 7px;border-radius:4px';
        frame.appendChild(tag);
      }
      document.body.appendChild(frame);
      boxes.push(frame);
    }
    function notice(msg, btn) {
      var barEl = document.createElement('div');
      barEl.style.cssText =
        'position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);background:#171717;color:#fff;font:13px/1.4 system-ui,sans-serif;padding:10px 14px;border-radius:8px;max-width:92vw;display:flex;gap:12px;align-items:center';
      var textEl = document.createElement('span');
      textEl.textContent = msg;
      barEl.appendChild(textEl);
      if (btn) {
        var button = document.createElement('button');
        button.textContent = btn[0];
        button.style.cssText =
          'background:#fff;color:#171717;border:0;border-radius:6px;padding:6px 10px;font:600 12px system-ui,sans-serif;cursor:pointer';
        button.onclick = function () {
          btn[1](barEl);
        };
        barEl.appendChild(button);
      }
      document.body.appendChild(barEl);
      if (!btn) {
        setTimeout(function () {
          barEl.remove();
        }, 9000);
      }
      return barEl;
    }
    function explainMissing() {
      if (
        path &&
        trimSlash(routeOf(location.pathname)) !== trimSlash(path) &&
        trimSlash(location.pathname) !== trimSlash(path)
      ) {
        return 'Argoz: el sitio te llevó a otra página. Puede que necesite iniciar sesión o un paso previo.';
      }
      return (
        {
          confirmacion: 'Argoz: esta página solo existe tras completar la acción (por ejemplo, un pago).',
          carrito: 'Argoz: esta página necesita productos en el carrito.',
          checkout: 'Argoz: esta página necesita productos en el carrito o pasos previos.',
          cuenta: 'Argoz: esta página necesita iniciar sesión.'
        }[section] ||
        'Argoz: este elemento no está visible ahora. Puede aparecer tras una acción, por ejemplo al abrir un menú.'
      );
    }
    // Captura desde este navegador (solo si el dashboard dio permiso). El navegador pide permiso para compartir la pestaña.
    function capture(el, ui) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        ui.firstChild.textContent = 'Argoz: este navegador no permite capturar.';
        return;
      }
      ui.style.visibility = 'hidden';
      navigator.mediaDevices
        .getDisplayMedia({
          video: { displaySurface: 'browser' },
          preferCurrentTab: true,
          selfBrowserSurface: 'include',
          audio: false
        })
        .then(function (stream) {
          var video = document.createElement('video');
          video.srcObject = stream;
          video.muted = true;
          return video
            .play()
            .then(function () {
              return new Promise(function (done) {
                setTimeout(done, 350);
              });
            })
            .then(function () {
              var rect = el.getBoundingClientRect(),
                scale = video.videoWidth / innerWidth,
                margin = 48,
                x = Math.max(0, rect.left - margin),
                y = Math.max(0, rect.top - margin),
                w = Math.min(innerWidth - x, rect.width + 2 * margin),
                h = Math.min(innerHeight - y, rect.height + 2 * margin);
              var canvas = document.createElement('canvas'),
                zoom = Math.min(1, 900 / (w * scale));
              canvas.width = w * scale * zoom;
              canvas.height = h * scale * zoom;
              canvas
                .getContext('2d')
                .drawImage(
                  video,
                  x * scale,
                  y * scale,
                  w * scale,
                  h * scale,
                  0,
                  0,
                  canvas.width,
                  canvas.height
                );
              stream.getTracks().forEach(function (mediaTrack) {
                mediaTrack.stop();
              });
              ui.style.visibility = '';
              var img = canvas.toDataURL('image/jpeg', 0.8);
              if (
                !confirm(
                  'Argoz guardará una imagen recortada alrededor del elemento marcado. Revisa que no muestre datos personales. ¿Guardar?'
                )
              ) {
                ui.firstChild.textContent = 'Captura cancelada.';
                return;
              }
              return fetch(apiOrigin + '/capture', {
                method: 'POST',
                headers: { 'content-type': 'text/plain' },
                body: JSON.stringify({ site: siteId, fp: wantedFp, t: captureToken, img: img })
              }).then(function (response) {
                ui.firstChild.textContent = response.ok
                  ? 'Argoz: captura guardada.'
                  : 'Argoz: no se pudo guardar (permiso vencido: vuelve a abrir desde el dashboard).';
                ui.lastChild.remove();
              });
            });
        })
        .catch(function () {
          ui.style.visibility = '';
          ui.firstChild.textContent = 'Argoz: captura cancelada.';
        });
    }
    function search() {
      var found = [],
        checked = [],
        nodes = document.querySelectorAll('body *');
      for (var i = 0; i < nodes.length && i < 6000; i++) {
        var el = clickable(nodes[i]);
        if (!el || checked.indexOf(el) > -1) {
          continue;
        }
        checked.push(el);
        try {
          if (fpOf(el) === wantedFp) {
            found.push(el);
          }
        } catch (e) {}
      }
      for (var j = 0; j < document.forms.length; j++) {
        try {
          if (fpOf(document.forms[j]) === wantedFp) {
            found.push(document.forms[j]);
          }
        } catch (e) {}
      }
      if (found.length) {
        found[0].scrollIntoView({ block: 'center' });
        setTimeout(function () {
          found.forEach(function (el, index) {
            drawBox(el, !index);
          });
          if (captureToken) {
            notice('Argoz: elemento marcado.', [
              'Capturar esta ubicación',
              function (barEl) {
                capture(found[0], barEl);
              }
            ]);
          }
        }, 250);
        return;
      }
      if (++tries < 4) {
        setTimeout(search, 1200);
      } else {
        notice(explainMissing());
      }
    }
    setTimeout(search, 700);
  })();
})();
