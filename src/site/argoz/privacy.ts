// Datos personales: nada de lo que sale del navegador los lleva.
import { type Json, isNumber, isObj, isText } from '../../shared/guards.ts';
import { idKeys, numericParams, sensitiveName } from './names.ts';

// Datos personales: correo; nombre tras un saludo; dirección; RUT/documento; teléfono (≥9 dígitos, que no sea fecha ni número con
// puntos de miles como 1.299.990).
type Rule = [pattern: RegExp, mark: string | ((match: string) => string)];
// Con texto o con función, la misma sustitución.
const replaceWith = (text: string, [pattern, mark]: Rule): string =>
  isText(mark) ? text.replace(pattern, mark) : text.replace(pattern, mark);
const piiRules: Rule[] = [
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
    (match: string) => {
      const trimmed = match.trim();
      return match.replace(/\D/g, '').length < 9 ||
        /^\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}$/.test(trimmed) ||
        /^\d{1,3}(\.\d{3})+$/.test(trimmed)
        ? match
        : '[phone]';
    }
  ]
];
export function scrub(value: string): string {
  return piiRules.reduce(replaceWith, value).slice(0, 100);
}
// scrub forma parte de la huella (textos), así que no se cambia. Lo que sale del navegador pasa además por aquí: correos en una URL o
// cortados al final, y documentos con su etiqueta ("DNI: 45678912").
const PII_OUT: Rule[] = piiRules.concat([
  [/[\w.+-]+%40[\w.%-]+/gi, '[email]'],
  [/[\w.+-]+@[\w.-]*$/, '[email]'],
  [
    /\b(dni|rut|c[eé]dula|nif|nie|ruc|cpf|cnpj|curp|cuit|cuil|pasaporte|passport)(\s*(?:n[°ºo.]*)?\s*[:#]?\s*)[A-Z]{0,4}\d[\w.-]{4,}/gi,
    '$1$2[id]'
  ],
  [/\b(run|documento)(\s*(?:n[°ºo.]+\s*:?|[:#])\s*)[A-Z]{0,4}\d[\w.-]{4,}/gi, '$1$2[id]']
]);
// palabras comunes: solo con separador
export function mask(value: string): string {
  return PII_OUT.reduce(replaceWith, value);
}
let telCache: { at: number; t: string; l: string[] } | null = null;
// textos de teléfono de la página: se reutilizan un momento (una lista lee muchos ids seguidos)
function looksLikePhone(value: string): boolean {
  const digitRuns = value.replace(/[-\/]/g, '').match(/\d{9,15}/g);
  if (!digitRuns) {
    return false;
  }
  if (!telCache || Date.now() - telCache.at > 500) {
    telCache = {
      at: Date.now(),
      t: document.body.innerText,
      l: Array.from(document.querySelectorAll('a[href^="tel:"],a[href*="wa.me/"]'))
        .map(link => String(link.getAttribute('href')).replace(/\D/g, ''))
        .filter(digits => digits.length >= 8)
    };
  }
  const { t, l } = telCache;
  return digitRuns.some(
    run =>
      l.some(digits => digits.slice(-run.length) === run || run.slice(-digits.length) === digits) ||
      new RegExp(
        '(?:\\+\\d{0,3}[\\s().-]*|(?:^|[^a-zà-ÿ])(?:tel[eé]fono|tel|phone|fono|celular|m[oó]vil|whatsapp)[\\s:.#°º+-]*)' +
          run.split('').join('[\\s().-]*') +
          '(?!\\d)',
        'i'
      ).test(t + '\n' + value)
  );
}
// Un id es una sola pieza, con o sin rótulo delante ("Pedido 123"): con letras, o solo cifras en uno o dos grupos (2024-000123).
// Tres grupos cortos (987-654-321) se escriben así en los teléfonos.
function cleanId(value: unknown): unknown {
  const text = String(value).trim(),
    piece = (text.match(/^(?:[^\d@+()]*[\s:#.])?([\w#\/-]+)$/) || [])[1] || (/\s/.test(text) ? '' : text),
    digitCount = piece.replace(/\D/g, '').length;
  if (
    !/[+()@]/.test(text) &&
    piece &&
    (/[A-Za-z]/.test(piece) || digitCount > 15 || (/^[\d#\/-]+$/.test(piece) && piece.split(/[-\/]/).filter(Boolean).length < 3))
  ) {
    const masked = PII_OUT.filter(rule => rule !== piiRules[piiRules.length - 1]).reduce(replaceWith, text);
    return masked !== text || looksLikePhone(text) ? null : isText(value) ? text.slice(0, 100) : value;
  }
  return mask(text) === text ? text.slice(0, 100) : null;
}
// Valor que va a un parámetro (param = su nombre). Los numéricos se convierten después (tidy): ahí un precio largo no es un teléfono.
export function cleanValue(param: string, value: unknown): unknown {
  if (typeof value === 'function') {
    return null;
  }
  if (idKeys.test(param)) {
    return cleanId(value);
  }
  if (isText(value)) {
    return numericParams.test(param) ? value : mask(value).slice(0, 100);
  }
  return isNumber(value) && value % 1 === 0 && !numericParams.test(param) && mask(String(value)) !== String(value)
    ? mask(String(value))
    : value;
}
// Objetos y listas leídos del sitio (variable global, almacenamiento, JSON-LD): se limpian por dentro y sin claves sensibles.
export function cleanDeep(value: unknown, param: string, depth: number): unknown {
  if (value == null) {
    return value;
  }
  if (typeof value !== 'object') {
    return isText(value) && numericParams.test(param)
      ? param !== 'value' && /^[\d.,\s]+$/.test(value)
        ? value
        : mask(value).slice(0, 100)
      : cleanValue(param, value);
  }
  if (depth > 5 || ('nodeType' in value && value.nodeType) || value === window) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 200).map(entry => cleanDeep(entry, param, depth + 1));
  }
  const out: Json = {};
  let count = 0;
  if (!isObj(value)) {
    return null;
  }
  for (const key in value) {
    if (count++ > 60) {
      break;
    }
    if (!sensitiveName.test(key) && typeof value[key] !== 'function') {
      out[mask(key)] = cleanDeep(value[key], key, depth + 1);
    }
  }
  return out;
}
