// Reglas por página: { pattern: "/checkout*", priority, watch, ignore }. `*` = comodín. Las rutas llegan normalizadas (/producto/:id).
export const match = (pattern, path) => new RegExp('^' + String(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(path);
export const flag = (rules, path, f) => (rules || []).some(r => r[f] && match(r.pattern, path));
export const anyPath = (rules, paths, f) => (paths || []).some(p => flag(rules, p, f));
