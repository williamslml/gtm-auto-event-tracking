// Reglas por página: { pattern: "/checkout*", priority, watch, ignore }. `*` = comodín. Las rutas llegan normalizadas (/producto/:id).
export const match = (pattern, path) =>
  new RegExp(
    '^' +
      String(pattern)
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*') +
      '$'
  ).test(path);
export const flag = (rules, path, f) => (rules || []).some(r => r[f] && match(r.pattern, path));
export const anyPath = (rules, paths, f) => (paths || []).some(p => flag(rules, p, f));
// Lectura tolerante: un JSON dañado en una fila no debe detener al resto.
export const readJson = (s, d = null) => {
  try {
    return JSON.parse(s) ?? d;
  } catch (e) {
    return d;
  }
};
// Rastro de un fallo que no se muestra a nadie (se ve con `npx wrangler tail`). Nunca incluye datos recibidos.
export const trace = (at, site, e) => console.error(JSON.stringify({ at, site, error: String(e?.message || e).slice(0, 200) }));
