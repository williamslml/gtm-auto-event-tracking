// Fechas y cantidades, dichas para una persona.
export const ago = (t: number): string => {
  const m = Math.round((Date.now() - t) / 6e4);
  return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`;
};
export const shortDate = (t: number): string =>
  new Date(t).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
