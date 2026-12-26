// Similitud entre elementos: palabras de cada uno y cuánto se parecen dos conjuntos.

// Índice de Jaccard: lo que comparten dos conjuntos entre todo lo que tienen.
export const jaccard = (a, b) => {
  let i = 0;
  a.forEach(x => b.has(x) && i++);
  return i / (a.size + b.size - i || 1);
};

// Huella de plantilla para páginas: tipos de contenido (JSON-LD que no sea de todo el sitio, u og:type distinto de website)
// indican una página de detalle; entonces el último segmento (el slug) no cuenta y /producto/a ≈ /producto/b.
const SITEWIDE = new Set([
  'WebSite',
  'WebPage',
  'Organization',
  'Corporation',
  'LocalBusiness',
  'BreadcrumbList',
  'SiteNavigationElement',
  'SearchAction',
  'ImageObject',
  'Person',
  'ReadAction',
  'EntryPoint'
]);
const routeTok = c => {
  const s = (c.path || '/').split('/').filter(Boolean),
    ty = c.types || [];
  const detail = s.length > 1 && (ty.some(t => !SITEWIDE.has(t)) || (c.og && c.og !== 'website'));
  const segments = (detail ? s.slice(0, -1) : s).map((x, i) => i + ':' + x);
  return new Set(['route', 'n:' + s.length, ...segments, ...ty.map(t => 't:' + t), c.og ? 'og:' + c.og : ''].filter(Boolean));
};

// Palabras de un elemento: las de su plantilla si es una página; si no, etiqueta, rol, tipo, texto, destino y campos.
export const tok = c =>
  c.tag === 'route'
    ? routeTok(c)
    : new Set(
        [c.tag, c.role, c.type, ...(c.text || '').toLowerCase().split(/\W+/), c.href || '', ...(c.fields || '').split(',')].filter(Boolean)
      );

// Heredar una receta exige que sea lo mismo con más o menos palabras. Si cada lado tiene algo que el otro no (Activar/Desactivar, otro
// destino, /exito y /error) o los formularios piden campos distintos (acceso/registro), es otra cosa y la decide la IA.
export const heir = (a, t, ctx) =>
  ctx.tag === 'form'
    ? a.t.size === t.size && [...t].every(x => a.t.has(x))
    : [...t].every(x => a.t.has(x)) || [...a.t].every(x => t.has(x));
