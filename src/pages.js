// Reglas por página: { pattern: "/checkout*", priority, watch, ignore }. `*` = comodín. Las rutas llegan normalizadas (/producto/:id).
// Sin expresiones regulares: con varios comodines y una ruta larga podían tardar minutos.
export const match = (pattern, path) => {
  const parts = String(pattern).split('*'),
    first = parts.shift(),
    text = String(path);
  if (!parts.length) return text === first;
  const last = parts.pop(),
    end = text.length - last.length;
  let at = first.length;
  if (!text.startsWith(first) || !text.endsWith(last)) return false;
  for (const part of parts) {
    const i = text.indexOf(part, at);
    if (i < 0) return false;
    at = i + part.length;
  }
  return at <= end;
};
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
