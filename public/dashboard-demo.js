// Modo demo del dashboard (?demo=1): responde a todas las llamadas /api/* con datos de ejemplo (public/demo-data.json),
// en memoria y sin backend ni token. Sirve para trabajar el diseño del frontend sin tocar datos reales: nada se guarda.
// Los datos se generan con `npm run demo:snapshot` a partir de los sitios de prueba (sin correos ni tokens).
window.ArgozDemo = (function () {
  let D = null;
  const load = async () => D || (D = seedActive(await (await fetch('/demo-data.json', { cache: 'no-store' })).json()));
  // Para ver la pestaña Activos: la mitad de los eventos completos y sin duda se muestran ya aprobados.
  function seedActive(data) {
    const ev = (data.catalog && data.catalog.effective && data.catalog.effective.events) || {};
    for (const s of Object.values(data.sites)) {
      s.config = { test_origins: ['https://staging.example-shop.dev'], ...s.config }; // el segundo dominio de la demo es el de pruebas
      let n = 0;
      for (const e of s.elements) {
        const req = (ev[e.event] || {}).req || [],
          ok =
            e.status === 'proposed' &&
            e.event &&
            !e.review &&
            !e.sensitive &&
            req.every(
              f =>
                (e.params || {})[f] ||
                (/^(view_cart|begin_checkout|add_shipping_info|add_payment_info|purchase)$/.test(e.event) && f !== 'transaction_id')
            );
        if (ok && n++ % 2 === 1) {
          e.status = 'approved';
          e.approved_how = 'manual';
        }
      }
    }
    return data;
  }
  const res = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const S = id =>
    D.sites[id] || (D.sites[id] = { elements: [], config: {}, catalog: D.catalog, pages: { rules: [], paths: [] }, flows: [], alerts: [] });
  const outName = (cfg, e) => (cfg.names && cfg.names[e]) || (cfg.prefix || '') + e + (cfg.suffix || '');

  async function fetchDemo(u, o = {}) {
    await load();
    const url = new URL(u, location.href),
      p = url.pathname,
      m = (o.method || 'GET').toUpperCase();
    const id = url.searchParams.get('site') || Object.keys(D.sites)[0],
      s = S(id);
    let b = {};
    try {
      b = o.body ? JSON.parse(o.body) : {};
    } catch (e) {
      b = {};
    }
    const el = fp => s.elements.find(x => x.fp === fp);

    if (p === '/api/sites') return res(Object.entries(D.sites).map(([k, v]) => ({ id: k, elements: v.elements.length })));
    if (p === '/api/chatgpt/status') return res(D.chatgpt);
    if (p === '/api/chatgpt/model' && m === 'POST') {
      D.chatgpt.model = b.model;
      return res(D.chatgpt);
    }
    if (p === '/api/ai' || p === '/api/ai_models') {
      const names = {
        anthropic: 'Claude (Anthropic)',
        openai: 'OpenAI',
        gemini: 'Gemini (Google)',
        openrouter: 'OpenRouter',
        mistral: 'Mistral',
        deepseek: 'DeepSeek',
        groq: 'Groq',
        xai: 'Grok (xAI)',
        custom: 'Otro compatible con OpenAI'
      };
      const models = [{ id: 'modelo-de-ejemplo', name: 'Modelo de ejemplo' }];
      if (p === '/api/ai_models') return res(models);
      const a = (D.ai = D.ai || { provider: null, model: null, first: 'chatgpt' });
      if (m === 'POST') return res({ text: 'Solicitar presupuesto', event: 'generate_lead' });
      if (m === 'PUT')
        Object.assign(
          a,
          b.provider === null
            ? { provider: null, model: null, first: 'chatgpt' }
            : { ...b, key: undefined, ...(b.provider ? { model: models[0].id } : {}) }
        );
      return res({
        ...a,
        name: names[a.provider] || null,
        host: a.provider ? 'ia.ejemplo.com' : null,
        active: a.model && a.first === 'key' ? 'key' : 'chatgpt',
        lost: false,
        providers: Object.entries(names).map(([id, name]) => ({ id, name })),
        models: b.provider ? models : undefined
      });
    }
    if (p.startsWith('/api/chatgpt/')) return res({ error: 'Modo demo: la conexión con ChatGPT no está disponible.' }, 400);
    if (p === '/api/elements') return res(s.elements.map(x => ({ ...x, out: x.event && outName(s.config, x.event) })));
    if (p === '/api/health') {
      const n = {};
      s.elements.forEach(x => (n[x.status] = (n[x.status] || 0) + 1));
      return res({
        install: { last: Date.now() - 2 * 6e4, origin: 'https://www.ejemplo.com' },
        origins: [
          { origin: 'https://www.ejemplo.com', last: Date.now() - 2 * 6e4 },
          { origin: 'https://staging.example-shop.dev', last: Date.now() - 864e5 }
        ],
        site_events: [
          { n: 'purchase', k: ['currency', 'items', 'transaction_id', 'value'] },
          { n: 'view_item', k: ['item_id'] }
        ],
        /* purchase: Duplicado · view_item: Similar */ elements: Object.entries(n).map(([status, k]) => ({ status, n: k })),
        error: null,
        ai: 'chatgpt (demo)'
      });
    }
    if (p === '/api/config') {
      if (m === 'PUT') {
        s.config = { ...s.config, ...b };
        return res({ ok: 1 });
      }
      return res(s.config);
    }
    if (p === '/api/catalog') {
      if (m === 'PUT') {
        if (!b || typeof b !== 'object') return res({ error: 'JSON inválido' }, 400);
        s.catalog = { ...s.catalog, custom: b };
        return res({ ok: 1 });
      }
      return res(s.catalog || D.catalog);
    }
    if (p === '/api/webhook') {
      if (m === 'PUT') s.hook = b.url ? new URL(b.url).hostname : null;
      return res({ host: s.hook || null, error: null });
    }
    if (p === '/api/pages') {
      if (m === 'PUT') {
        s.pages.rules = b.rules || [];
        return res({ ok: 1 });
      }
      return res(s.pages);
    }
    if (p === '/api/health_events') {
      // salud inventada pero estable para ver los estados en la demo
      const out = {};
      let k = 0;
      for (const x of s.elements)
        if (x.status === 'approved' || x.status === 'healed') {
          k++;
          out[x.fp] =
            k === 2
              ? { state: 'problemas', reason: '6 de 9 intentos no se enviaron: falta un dato obligatorio' }
              : k === 4
                ? { state: 'caido', reason: 'El elemento ya no aparece en la página desde hace 3 días' }
                : { state: 'ok', reason: 'Se envía correctamente' };
        }
      return res(out);
    }
    if (p === '/api/captures') return res(s.caps || []);
    if (p === '/api/captoken') return res({ t: 'demo' });
    if (p === '/api/capture') return new Response('', { status: 404 });
    if (p === '/api/changes') {
      const t0 = Date.now();
      return res(
        s.elements
          .filter(x => x.event && x.status !== 'pending')
          .slice(0, 12)
          .map((x, k) => ({
            t: t0 - k * 5.3e6,
            fp: x.fp,
            event: x.event,
            action:
              x.status === 'approved' ? (k % 3 ? 'aprobado' : 'variante activada') : x.status === 'proposed' ? 'propuesto' : 'descartado',
            detail: k % 3 ? null : 'mismos parámetros que el evento activo'
          }))
      );
    }
    if (p === '/api/activity') {
      // actividad inventada pero estable (depende de la huella) para los eventos activos
      const days = [6, 5, 4, 3, 2, 1, 0].map(k => new Date(Date.now() - k * 864e5).toISOString().slice(0, 10)),
        by = {};
      for (const x of s.elements)
        if (x.status === 'approved' || x.status === 'healed') {
          let h = 0;
          for (const c of x.fp) h = (h * 31 + c.charCodeAt(0)) >>> 0;
          by[x.fp] = { fires: days.map((_, k) => ((h >>> k) % 9) + (x.count || 1) * 2), unresolved: h % 5 === 0 ? 2 : 0 };
        }
      return res({ days, by });
    }
    if (p === '/api/flows') return res(s.flows);
    if (p === '/api/alerts') return res(s.alerts);
    if (p === '/api/status' && m === 'POST') {
      const x = el(b.fp);
      if (!x) return res({ error: 'huella inválida' }, 400);
      x.status = b.status === 'pending' ? 'proposed' : b.status;
      if (b.status === 'approved') {
        x.approved_how = 'manual';
        x.review = null;
      } // en la demo no hay IA: restaurar lo deja pendiente
      return res({ ok: 1 });
    }
    if (p === '/api/approve_all' && m === 'POST') {
      s.elements.forEach(x => {
        if (x.status === 'proposed' && !x.review && !x.sensitive) {
          x.status = 'approved';
          x.approved_how = x.approved_how || 'bulk';
        }
      });
      return res({ ok: 1 });
    }
    if (p === '/api/review' && m === 'POST') {
      const x = el(b.fp);
      if (!x) return res({ error: 'huella inválida' }, 400);
      if (b.use === 'alternative' && x.review) {
        x.event = x.review.event;
        x.params = x.review.params || {};
      }
      x.review = null;
      return res({ ok: 1 });
    }
    if (p === '/api/rename' && m === 'POST') {
      s.config.names = s.config.names || {};
      if (!b.out) delete s.config.names[b.event];
      else s.config.names[b.event] = String(b.out).trim();
      return res({ ok: 1 });
    }
    if (p === '/api/classify' && m === 'POST') return res({ classified: 0 });
    return res({ error: 'Modo demo: ruta no simulada ' + p }, 404);
  }
  return { fetch: fetchDemo };
})();
