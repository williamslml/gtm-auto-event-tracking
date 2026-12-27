// Números y nombres: el valor de cada parámetro, con su tipo.
import { isNumber, isText } from '../../shared/guards.ts';
import { nameParams, numericParams } from './names.ts';

// ---- recetas ----
// Número desde texto en cualquier formato: "89,90 €"→89.9 · "$99.990"→99990 · "1.299.990"→1299990 · "1,299.50"→1299.5 · "1.299,50"→1299.5
// Si el texto trae varios ("3 x $10.000", "2 por 1: $9.990") no se juntan: vale el que va pegado a una moneda; si no, el primero con
// separadores; si no, el primero. "2x1" no es un número.
const isoCurrencies: Record<string, number> = {};
let CURRENCY: RegExp | null = null;
try {
  CURRENCY = new RegExp('\\p{Sc}', 'u');
  Intl.supportedValuesOf('currency').forEach(code => {
    isoCurrencies[code] = 1;
  });
} catch (e) {}
const currencySign = CURRENCY || /[$€£¥]/;
function isCurrency(token?: string): boolean {
  return !!token && (currencySign.test(token) || /^[A-Z]\/\.?$/.test(token) || isoCurrencies[token] === 1);
}
interface Token {
  s: string;
  e: number; // dónde acaba
  pre: boolean; // la moneda va delante
  c: boolean; // lleva moneda
  neg: boolean;
}
export function parseNumber(value: unknown): number {
  if (isNumber(value)) {
    return value;
  }
  const str = String(value).replace(/[\u00a0\u202f\u2009]/g, ' '),
    numberRe = /\d{1,3}([.,'’ ])\d{3}(?:\1\d{3})*(?:[.,]\d+)?(?!\d)|\d+(?:[.,]\d+)*|[.,]\d+/g,
    tokens: Token[] = [];
  let match;
  if (/^\s*\d+\s*[x×]\s*\d+\s*$/i.test(str)) {
    return NaN;
  }
  while ((match = numberRe.exec(str))) {
    const before = str.slice(0, match.index),
      after = str.slice(match.index + match[0].length),
      sign = (before.match(/([A-Z]\/\.?|[A-Z]{3}|[^\s\w-])\s*[-−]?\s*$/) || [])[1],
      post = (after.match(/^\s*([A-Z]{3}(?![A-Za-z])|[^\s\w])(?!\s*\d)/) || [])[1],
      tokenPrev = tokens[tokens.length - 1],
      gap = tokenPrev ? str.slice(tokenPrev.e, match.index) : '',
      mid = (gap.match(/^\s*([A-Z]{3}|[^\s\w])\s*$/) || [])[1];
    let pre = isCurrency(sign);
    // Moneda entre dos números ("45 € 2 uds"): es del primero, salvo que ya tenga la suya, vaya pegada al segundo ("20 $100") o sea "cantidad $ precio".
    if (
      pre &&
      tokenPrev &&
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
      pre,
      c: pre || isCurrency(post),
      neg:
        (/(^|[^\wÀ-ÿ.,)])[-−](?:[^\s\w-]|[A-Z]\/\.?|[A-Z]{3})?\s*$/.test(before) && !/[-−]\s+$/.test(before)) ||
        /^\s*[-−]\s*(?:[^\s\w]|[A-Z]\/\.?|[A-Z]{3})?\s*$/.test(before)
    });
  }
  const chosen = tokens.filter(token => token.c)[0] || tokens.filter(token => /\D/.test(token.s))[0] || tokens[0];
  if (!chosen) {
    return NaN;
  }
  let digits = chosen.s.replace(/['’ ]/g, ''),
    lastDot = digits.lastIndexOf('.'),
    lastComma = digits.lastIndexOf(',');
  if (/^0?[.,]\d+$/.test(digits)) {
    digits = digits.replace(',', '.');
  } // 0.125: nunca son miles
  else if (lastDot >= 0 && lastComma >= 0) {
    digits = lastDot > lastComma ? digits.replace(/,/g, '') : digits.replace(/\./g, '').replace(',', '.');
  } // ambos: el último es el decimal
  else if (lastComma >= 0) {
    digits = /,\d{3}$/.test(digits) || (digits.match(/,/g) || []).length > 1 ? digits.replace(/,/g, '') : digits.replace(',', '.');
  } // solo comas
  else if (lastDot >= 0 && (/\.\d{3}$/.test(digits) || (digits.match(/\./g) || []).length > 1)) {
    digits = digits.replace(/\./g, '');
  } // solo puntos de miles
  return (chosen.neg ? -1 : 1) * parseFloat(digits);
}
export function tidy(param: string, raw: unknown): unknown {
  if (raw == null) {
    return raw;
  }
  if (numericParams.test(param) && isText(raw)) {
    const number = parseNumber(raw);
    return isFinite(number) ? number : null;
  }
  if (nameParams.test(param) && isText(raw) && !/[A-Za-zÀ-ÿ0-9]/.test(raw)) {
    return null;
  }
  return raw;
}
