// Cuerpo de una ruta pública, con tope. Si es demasiado grande se descarta sin guardarlo en memoria, pero se lee entero:
// cortar a medias tira la conexión.
// max: límite del content-length (bytes) y del texto (caracteres). bytes: tope de lo que se guarda mientras llega.
// Un carácter ocupa como mucho 3 bytes, así que lo que cabe en max caracteres nunca pasa de 3 × max bytes.
export async function readBody(req: Request, max: number, bytes = max * 3): Promise<string> {
  const big = new Error('paquete demasiado grande');
  if (Number(req.headers.get('content-length')) > max) {
    await req.body?.pipeTo(new WritableStream());
    throw big;
  }
  // Sin content-length se cuenta mientras llega: al pasar el tope se suelta lo guardado y el resto solo se cuenta.
  const parts: Uint8Array[] = [];
  let size = 0;
  if (req.body)
    for await (const part of chunks(req.body)) {
      size += part.byteLength;
      if (size > bytes) parts.length = 0;
      else parts.push(part);
    }
  if (size > bytes) throw big;
  const text = await new Blob(parts).text();
  if (text.length > max) throw big;
  return text;
}
// Los trozos de un cuerpo, según llegan.
export async function* chunks(body: ReadableStream): AsyncGenerator<Uint8Array> {
  for await (const part of body) if (part instanceof Uint8Array) yield part;
}
