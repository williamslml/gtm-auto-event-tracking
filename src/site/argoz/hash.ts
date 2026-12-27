// Las huellas guardadas dependen de esta función: no se cambia.
export function hash(text: string): string {
  let acc = 5381;
  for (let i = 0; i < text.length; i++) {
    acc = ((acc * 33) ^ text.charCodeAt(i)) >>> 0;
  }
  return acc.toString(36);
}
