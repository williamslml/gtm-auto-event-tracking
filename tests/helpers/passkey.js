// Un dispositivo con llave de acceso, simulado: crea la llave y firma los retos como lo haría un navegador con huella o PIN.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const b64u = b => Buffer.from(b).toString('base64url');
const sha = b => createHash('sha256').update(b).digest();
// CBOR mínimo: enteros, textos, bytes y mapas, que es lo que lleva una llave.
const head = (type, n) =>
  n < 24 ? Buffer.from([(type << 5) | n]) : n < 256 ? Buffer.from([(type << 5) | 24, n]) : Buffer.from([(type << 5) | 25, n >> 8, n & 255]);
const cbor = x => {
  if (typeof x === 'number') return x < 0 ? head(1, -1 - x) : head(0, x);
  if (typeof x === 'string') return Buffer.concat([head(3, Buffer.byteLength(x)), Buffer.from(x)]);
  if (Buffer.isBuffer(x)) return Buffer.concat([head(2, x.length), x]);
  return Buffer.concat([head(5, x.size), ...[...x].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
};

export function authenticator() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }),
    id = randomBytes(16);
  let counter = 0;
  const client = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  // verified: la persona puso su huella o PIN. Sin eso, solo tocó el dispositivo.
  const data = (rpId, verified, extra = Buffer.alloc(0)) => {
    const n = Buffer.alloc(4);
    n.writeUInt32BE(++counter);
    return Buffer.concat([sha(rpId), Buffer.from([1 | (verified ? 4 : 0) | (extra.length ? 64 : 0)]), n, extra]);
  };
  const reply = (response, more) => ({ id: b64u(id), rawId: b64u(id), type: 'public-key', clientExtensionResults: {}, response, ...more });
  return {
    id: b64u(id),
    create(options, { origin = 'http://localhost', rpId = options.rp.id, verified = true, ...more } = {}) {
      const cose = cbor(
        new Map([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(jwk.x, 'base64url')],
          [-3, Buffer.from(jwk.y, 'base64url')]
        ])
      );
      const authData = data(rpId, verified, Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, cose]));
      return reply(
        {
          clientDataJSON: b64u(client('webauthn.create', options.challenge, origin)),
          attestationObject: b64u(
            cbor(
              new Map([
                ['fmt', 'none'],
                ['attStmt', new Map()],
                ['authData', authData]
              ])
            )
          ),
          transports: ['internal']
        },
        more
      );
    },
    get(options, { origin = 'http://localhost', rpId = options.rpId, verified = true, key = privateKey } = {}) {
      const authData = data(rpId, verified),
        json = client('webauthn.get', options.challenge, origin);
      return reply({
        clientDataJSON: b64u(json),
        authenticatorData: b64u(authData),
        signature: b64u(sign('sha256', Buffer.concat([authData, sha(json)]), key))
      });
    }
  };
}

// Un navegador contra el Worker `w`: recuerda su cookie y envía la cabecera que pone cualquier navegador en su propia página.
export function visitor(w, { base = 'http://localhost', from = 'same-origin' } = {}) {
  const v = {
    cookie: '',
    async call(path, body, { method = body === undefined ? 'GET' : 'POST', headers = {} } = {}) {
      const r = await w.mf.dispatchFetch(base + '/api/' + path, {
        method,
        headers: { ...(from ? { 'sec-fetch-site': from } : {}), ...(v.cookie ? { cookie: v.cookie } : {}), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
      });
      const set = r.headers.get('set-cookie');
      if (set) v.cookie = set.split(';')[0];
      return { status: r.status, body: await r.json().catch(() => null), set };
    },
    // Las dos mitades de cada operación: pedir el reto y responderlo con el dispositivo.
    async register(kind, device, body = {}, options = {}) {
      const start = await v.call(`auth/${kind}/start`, body);
      if (start.status !== 200) return start;
      return v.call(`auth/${kind}/finish`, {
        flow: start.body.flow,
        response: device.create(start.body.options, { origin: base, ...options })
      });
    },
    async login(device, options = {}) {
      const start = await v.call('auth/login/start', {});
      if (start.status !== 200) return start;
      return v.call('auth/login/finish', { flow: start.body.flow, response: device.get(start.body.options, { origin: base, ...options }) });
    }
  };
  return v;
}
