// La base se crea y se actualiza sola: no hace falta ejecutar comandos de D1 al instalar ni al actualizar.
// schema.sql crea lo que falte (create … if not exists); COLS agrega columnas nuevas a bases creadas con versiones anteriores.
import SQL from '../../schema.sql';

const VERSION = 5; // súbelo al cambiar schema.sql o COLS
const COLS: Record<string, Record<string, string>> = {
  elements: {
    outcomes: 'text',
    section: 'text',
    vals: 'text',
    last_present: 'integer',
    misses: 'integer default 0',
    present_ever: 'integer default 0'
  },
  recipes: { confirm: 'text', review: 'text', approved_how: 'text' },
  sites: { client_id: 'text' },
  stats: { covered: 'integer default 0' },
  changes: { user_id: 'text' }
};
let ready: Promise<void> | null = null;

async function update(db: D1Database): Promise<void> {
  try {
    const r = await db.prepare("select v from ai_state where k='schema'").first();
    if (r && Number(r.v) >= VERSION) return;
  } catch {
    /* base vacía */
  }
  const stmts = SQL.replace(/--[^\n]*/g, '')
    .split(';')
    .map(s => s.trim())
    .filter(Boolean);
  await db.batch(stmts.map(s => db.prepare(s)));
  for (const [t, cols] of Object.entries(COLS)) {
    const have = new Set((await db.prepare(`pragma table_info(${t})`).all()).results.map(c => c.name));
    for (const [c, type] of Object.entries(cols)) if (!have.has(c)) await db.prepare(`alter table ${t} add column ${c} ${type}`).run();
  }
  await db.prepare("insert into ai_state(k,v) values('schema',?) on conflict(k) do update set v=excluded.v").bind(String(VERSION)).run();
}
export function ensureSchema(db: D1Database): Promise<void> {
  return (ready ||= update(db).catch((e: unknown) => {
    ready = null;
    throw e;
  }));
}
