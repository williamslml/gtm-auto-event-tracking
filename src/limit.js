// Límites de las rutas públicas, para que una avalancha desde fuera no agote la base ni deje sin entrar a su dueño.
// Son opcionales: sin LIMIT ni DAILY_ROWS en la configuración, no hay límite.

// Peso máximo por minuto de una misma conexión (LIMIT, en wrangler.toml). Es aproximado y Cloudflare lo cuenta por ubicación.
// En IPv6 cada persona recibe un bloque entero de direcciones: se cuenta el bloque.
export async function allowed(env, req, what, weight = 1) {
  if (!env.LIMIT) return true;
  const ip = req.headers.get('cf-connecting-ip') || '',
    from = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
  try {
    return (await env.LIMIT.limit({ key: what + '|' + from, delta: weight })).success;
  } catch (e) {
    return true; // un fallo del contador no deja sin servicio a nadie
  }
}

// Filas que las señales pueden escribir al día (DAILY_ROWS). El plan gratis de Cloudflare admite 100.000 en toda la cuenta y, al
// agotarlas, tampoco se puede entrar: se reserva una parte para el acceso y la IA.
const today = () => 'rows:' + new Date().toISOString().slice(0, 10);
export async function full(env) {
  if (!(+env.DAILY_ROWS > 0)) return false;
  return +((await env.DB.prepare('select v from ai_state where k=?').bind(today()).first())?.v || 0) >= +env.DAILY_ROWS;
}
// Escribe solo si queda sitio hoy. Aparta antes lo que calcula que ocupará, para que muchos envíos a la vez no pasen todos, y al
// acabar lo ajusta a lo escrito de verdad. `save` devuelve cuántas filas escribió.
const EACH = 5; // filas por sentencia, contando índices
export async function reserve(env, statements, save) {
  if (!(+env.DAILY_ROWS > 0)) return save();
  const k = today(),
    held = statements * EACH;
  const ok = await env.DB.prepare(
    `insert into ai_state(k,v) values(?,?) on conflict(k) do update set v=cast(v as integer)+excluded.v
      where cast(v as integer)<? returning v`
  )
    .bind(k, held, +env.DAILY_ROWS)
    .first();
  if (!ok) throw new Error('límite diario de señales alcanzado (DAILY_ROWS)');
  const rows = await save();
  await env.DB.prepare('update ai_state set v=max(0,cast(v as integer)+?) where k=?')
    .bind(rows + 2 - held, k)
    .run();
}
