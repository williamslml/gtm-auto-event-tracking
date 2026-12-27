create table if not exists sites(id text primary key, name text, config text,
  client_id text);   -- cliente al que pertenece; sin él, solo lo ve el propietario
create table if not exists elements(
  site text, fp text, kind text, ctx text, outcome text, count integer default 1, paths text,
  recipe_id integer, alias_of text, status text default 'pending', first_seen integer, last_seen integer,
  outcomes text,   -- JSON: hasta 4 resultados distintos vistos (p. ej. éxito y error)
  section text,    -- páginas: tipo de página (catálogo: home, listado, producto…) para el parámetro section
  vals text,       -- JSON: valores distintos vistos por parámetro (máx. 20 c/u) para documentar valores posibles
  last_present integer, misses integer default 0, present_ever integer default 0,   -- salud: ¿sigue el elemento en su página?
  primary key(site, fp));
create table if not exists recipes(
  id integer primary key autoincrement, site text, event text, kind text default 'custom', params text,
  confidence real, reason text, sensitive integer default 0, created_by text, updated_at integer,
  confirm text,    -- JSON: cuándo se envía una conversión ({m,p}: tras esa petición con 2xx · {from:true}: solo si se llegó tras una acción)
  review text,     -- JSON: propuesta alternativa cuando dos pasadas de la IA no coinciden (requiere revisión manual)
  approved_how text);   -- manual | bulk | auto: solo las aprobadas a mano sirven de ejemplo para otros sitios
create table if not exists stats(site text, fp text, day text, fires integer default 0, unresolved integer default 0, covered integer default 0, primary key(site, fp, day));
create table if not exists steps(site text, sid text, fp text, i integer, t integer);
create table if not exists changes(site text, t integer, fp text, event text, action text, detail text,
  user_id text);   -- historial del plan de medición; user_id: quién lo hizo (vacío: Argoz)
create index if not exists idx_changes on changes(site, t);
create table if not exists heal_log(id integer primary key autoincrement, site text, old_fp text, new_fp text, score real, at integer);
create table if not exists ai_state(k text primary key, v text);
-- Los user_id «not null» frenan un cambio cuya autorización se retiró a la vez (LIVE, en src/access/live.ts).
-- Acceso al dashboard (src/access). De las claves solo se guarda su resumen: nada de aquí permite entrar.
create table if not exists clients(id text primary key, name text, created_at integer);
create table if not exists users(id text primary key, name text, role text not null, created_at integer, disabled_at integer);
create table if not exists credentials(id text primary key, user_id text not null, public_key text, counter integer, transports text, name text, created_at integer, used_at integer);
create index if not exists idx_credentials on credentials(user_id);
create table if not exists sessions(h text primary key, user_id text not null, created_at integer, auth_at integer, seen_at integer, expires_at integer);
create index if not exists idx_sessions on sessions(user_id);
create table if not exists recovery(h text primary key, user_id text not null);
create table if not exists used(h text primary key, expires_at integer);   -- lo que solo vale una vez: enlaces, retos y códigos ya usados
create table if not exists access(user_id text not null, scope text not null, primary key(user_id, scope));   -- lo asignado: 'c:<cliente>' o 's:<sitio>'
create table if not exists invites(h text primary key, user_id text not null, name text, role text, scopes text, expires_at integer);
create table if not exists audit(t integer, user_id text not null, action text, detail text);
create index if not exists idx_el on elements(site, status);
create index if not exists idx_steps on steps(site, sid, i);
