// Diez códigos de 80 bits para entrar si se pierden los dispositivos. Solo se guarda su resumen y se muestran una vez.
import type { Env } from '../platform/env.ts';
import { LIVE, type Proof } from './live.ts';
import { hash } from './session.ts';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const codeHash = (code: unknown): Promise<string> =>
  hash(
    String(code || '')
      .toUpperCase()
      .replace(/[^0-9A-Z]/g, '')
  );
export async function newCodes(env: Env, userId: string, by: Proof, id: string): Promise<{ codes: string[]; save: D1PreparedStatement[] }> {
  const codes = Array.from({ length: 10 }, () =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b, i) => (i && i % 4 === 0 ? '-' : '') + ALPHABET[b & 31]).join('')
  );
  const hashes = await Promise.all(codes.map(codeHash));
  return {
    codes,
    save: [
      env.DB.prepare('delete from recovery where user_id=?').bind(userId),
      ...hashes.map(h => env.DB.prepare(`insert into recovery(h,user_id) values(?,${LIVE[by]})`).bind(h, id))
    ]
  };
}
