import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { readBody } from '../src/platform/body.ts';

// Recolección de basura a demanda, para saber qué trozos del cuerpo siguen en memoria.
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');

const MB = 1024 * 1024;
// Petición sin content-length cuyo cuerpo llega en trozos de 1 MB. `seen(i)` se llama antes de entregar el trozo i.
function request(chunks, seen = () => {}) {
  let i = 0;
  const body = new ReadableStream(
    {
      async pull(c) {
        if (i === chunks) return c.close();
        await seen(i);
        c.enqueue(new Uint8Array(MB).fill(120));
        i++;
      }
    },
    { highWaterMark: 0 }
  );
  return new Request('https://argoz.test/collect', { method: 'POST', body, duplex: 'half' });
}

test('un cuerpo dentro del límite se devuelve entero', async () => {
  assert.equal((await readBody(request(2), 3 * MB)).length, 2 * MB);
});

test('un cuerpo que pasa el tope se rechaza después de leerlo entero', async () => {
  let delivered = 0;
  await assert.rejects(
    readBody(
      request(8, () => {
        delivered++;
      }),
      MB
    ),
    /demasiado grande/
  );
  assert.equal(delivered, 8);
});

test('un cuerpo de 40 MB sin content-length no se queda en memoria mientras llega', async () => {
  const refs = [];
  let alive = 0;
  const req = request(40, async i => {
    // Al entregar el trozo 30 ya pasaron 30 MB: se cuenta cuántos de los primeros 25 trozos siguen vivos.
    if (i === 30) {
      await new Promise(r => setTimeout(r));
      gc();
      alive = refs.slice(0, 25).filter(r => r.deref()).length;
    }
  });
  // Cada trozo que sale del flujo se anota con una referencia débil: no impide que se libere.
  const reader = req.body.getReader();
  const watched = new ReadableStream(
    {
      async pull(c) {
        const { done, value } = await reader.read();
        if (done) return c.close();
        refs.push(new WeakRef(value));
        c.enqueue(value);
      }
    },
    { highWaterMark: 0 }
  );
  const tracked = new Request(req.url, { method: 'POST', body: watched, duplex: 'half' });
  await assert.rejects(readBody(tracked, MB), /demasiado grande/);
  assert.equal(refs.length, 40);
  assert.ok(alive <= 3, `siguen en memoria ${alive} de los primeros 25 trozos`);
});
