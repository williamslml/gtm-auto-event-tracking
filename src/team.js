// Clientes, proyectos y personas: quién ve qué. Todo lo de aquí es solo del propietario (/api/team/…).
// Un proyecto es un sitio. Pertenece a un cliente o está sin asignar, y entonces solo lo ve el propietario.
import { J, SITE } from './http.js';
import { getSite } from './sites.js';
import { dropHooks } from './alerts.js';
import { ASSIGNED, HOUR, deny, dispatch, hash, log, once, random } from './auth.js';

export const ROLES = ['editor', 'viewer'];
const INVITE = 72 * HOUR;
const all = async (env, sql, ...b) =>
  (
    await env.DB.prepare(sql)
      .bind(...b)
      .all()
  ).results;
const name = x => {
  const n = String(x || '').trim();
  return n && n.length <= 60 ? n : deny(400, 'Escribe un nombre de hasta 60 caracteres');
};
const client = async (env, id) =>
  (await env.DB.prepare('select id,name from clients where id=?').bind(String(id)).first()) || deny(404, 'Ese cliente ya no existe');
// Nadie cambia al propietario desde aquí.
const person = async (env, id) =>
  (await env.DB.prepare("select id,name,role from users where id=? and role<>'owner' and disabled_at is null").bind(String(id)).first()) ||
  deny(404, 'Esa persona ya no tiene acceso');
// Lo asignado: 'c:<cliente>' da todos sus proyectos, también los futuros; 's:<sitio>' da solo ese.
async function scopes(env, list) {
  if (!Array.isArray(list) || list.length > 100) deny(400, 'Elige qué puede ver');
  const valid = new Set(
    (await all(env, "select 'c:'||id s from clients union all select 's:'||id from sites where client_id is not null")).map(r => r.s)
  );
  const out = [...new Set(list)];
  if (!out.every(s => valid.has(s))) deny(400, 'Ese cliente o proyecto ya no existe');
  return out;
}
// Lo que deja de valer cuando los sitios de una consulta cambian de cliente: quién veía solo ese sitio, las invitaciones que lo
// incluían y su dirección de avisos.
const detach = (env, sites, ...b) => [
  env.DB.prepare(`delete from access where scope in (select 's:'||id from (${sites}))`).bind(...b),
  env.DB.prepare(
    `delete from invites where exists(select 1 from json_each(invites.scopes) j where j.value in (select 's:'||id from (${sites})))`
  ).bind(...b),
  dropHooks(env, `select id from (${sites})`, ...b)
];
const role = r => (ROLES.includes(r) ? r : deny(400, 'Elige si puede editar o solo mirar'));
async function link(env, url, me, { user, name, role, scopes }, action) {
  const key = random(32);
  await once(
    env,
    [
      log(env, me, action, name),
      env.DB.prepare('delete from invites where user_id=?').bind(user), // el enlace anterior de esa persona deja de valer
      env.DB.prepare('insert into invites(h,user_id,name,role,scopes,expires_at) values(?,?,?,?,?,?)').bind(
        await hash(key),
        user,
        name,
        role,
        JSON.stringify(scopes),
        Date.now() + INVITE
      )
    ],
    'Vuelve a intentarlo.'
  );
  return J({ link: `${url.origin}/dashboard#invitacion=${key}`, hours: INVITE / HOUR });
}

// Sitios cuyo aviso guardó una persona.
const HOOKS = "select substr(k,8) from ai_state where k like 'hookby:%' and v=?";

const READS = {
  '': async ({ env }) => {
    const [clients, sites, people, invites, access] = await Promise.all([
      all(env, 'select id,name from clients order by name collate nocase'),
      all(
        env,
        'select s.id,s.name,s.client_id client,count(e.fp) elements from sites s left join elements e on e.site=s.id group by s.id order by s.id'
      ),
      all(
        env,
        'select u.id,u.name,u.role,(select max(used_at) from credentials c where c.user_id=u.id) last from users u where u.disabled_at is null order by u.created_at'
      ),
      all(
        env,
        'select i.h id,i.name,i.role,i.expires_at,u.id is not null again from invites i left join users u on u.id=i.user_id where i.expires_at>? order by i.expires_at',
        Date.now()
      ),
      all(env, 'select user_id,scope from access')
    ]);
    return J({
      clients,
      sites,
      people: people.map(p => ({ ...p, scopes: access.filter(a => a.user_id === p.id).map(a => a.scope) })),
      invites: invites.map(i => ({ ...i, again: !!i.again }))
    });
  },
  'log': async ({ env }) =>
    J(await all(env, 'select a.t,u.name,a.action,a.detail from audit a left join users u on u.id=a.user_id order by a.t desc limit 50'))
};
const WRITES = {
  'client': async ({ env, me, body }) => {
    const n = name(body.name),
      old = body.id ? await client(env, body.id) : null,
      id = old ? old.id : random(9);
    await once(
      env,
      [
        log(env, me, old ? 'cliente renombrado' : 'cliente creado', n),
        old
          ? env.DB.prepare('update clients set name=? where id=?').bind(n, id)
          : env.DB.prepare('insert into clients(id,name,created_at) values(?,?,?)').bind(id, n, Date.now())
      ],
      'Vuelve a intentarlo.'
    );
    return J({ id });
  },
  // Quitar un cliente no borra sus proyectos: quedan sin asignar, solo a la vista del propietario.
  'client/remove': async ({ env, me, body }) => {
    const c = await client(env, body.id);
    await once(
      env,
      [
        log(env, me, 'cliente quitado', c.name),
        ...detach(env, 'select id from sites where client_id=?', c.id),
        env.DB.prepare('delete from access where scope=?').bind('c:' + c.id),
        env.DB.prepare('delete from invites where exists(select 1 from json_each(invites.scopes) j where j.value=?)').bind('c:' + c.id),
        env.DB.prepare('update sites set client_id=null where client_id=?').bind(c.id),
        env.DB.prepare('delete from clients where id=?').bind(c.id)
      ],
      'Vuelve a intentarlo.'
    );
    return J({ ok: 1 });
  },
  // Crea el proyecto si no existe, y dice de qué cliente es y cómo se llama.
  'site': async ({ env, me, body }) => {
    if (!SITE.test(body.site || '')) deny(400, 'Usa letras, números, guiones o guiones bajos, sin espacios');
    const c = body.client ? await client(env, body.client) : null,
      n = name(body.name || body.site),
      s = await getSite(env, body.site);
    await once(
      env,
      [
        log(env, me, 'proyecto asignado', `${n} → ${c ? c.name : 'sin asignar'}`),
        ...detach(env, 'select id from sites where id=? and client_id is not null and client_id is not ?', s.id, c ? c.id : null),
        env.DB.prepare('update sites set name=?, client_id=? where id=?').bind(n, c ? c.id : null, s.id)
      ],
      'Vuelve a intentarlo.'
    );
    return J({ ok: 1 });
  },
  'invite': async ({ env, url, me, body }) => {
    const to = { user: random(16), name: name(body.name), role: role(body.role), scopes: await scopes(env, body.scopes) };
    if (!to.scopes.length) deny(400, 'Elige al menos un cliente o proyecto');
    return link(env, url, me, to, 'invitación creada');
  },
  'invite/remove': async ({ env, me, body }) => {
    await once(
      env,
      [log(env, me, 'invitación retirada'), env.DB.prepare('delete from invites where h=?').bind(String(body.id))],
      'Vuelve a intentarlo.'
    );
    return J({ ok: 1 });
  },
  'person': async ({ env, me, body }) => {
    const p = await person(env, body.id),
      r = role(body.role),
      list = await scopes(env, body.scopes);
    await once(
      env,
      [
        log(env, me, 'permisos cambiados', p.name),
        env.DB.prepare('update users set role=? where id=?').bind(r, p.id),
        env.DB.prepare('delete from access where user_id=?').bind(p.id),
        ...list.map(s => env.DB.prepare('insert into access(user_id,scope) values(?,?)').bind(p.id, s)),
        // Los avisos que configuró en sitios que ya no puede cambiar.
        r === 'editor'
          ? dropHooks(env, `${HOOKS} except select s.id from sites s where ${ASSIGNED}`, p.id, p.id)
          : dropHooks(env, HOOKS, p.id)
      ],
      'Vuelve a intentarlo.'
    );
    return J({ ok: 1 });
  },
  // Para quien perdió sus dispositivos y sus códigos. Los anteriores dejan de servir cuando usa el enlace.
  'person/link': async ({ env, url, me, body }) => {
    const p = await person(env, body.id);
    return link(env, url, me, { user: p.id, name: p.name, role: p.role, scopes: [] }, 'enlace nuevo de acceso');
  },
  // Se conserva su nombre para el historial; todo lo que le permitía entrar se borra.
  'person/remove': async ({ env, me, body }) => {
    const p = await person(env, body.id);
    await once(
      env,
      [
        log(env, me, 'acceso retirado', p.name),
        env.DB.prepare('update users set disabled_at=? where id=?').bind(Date.now(), p.id),
        dropHooks(env, HOOKS, p.id),
        ...['credentials', 'sessions', 'recovery', 'access', 'invites'].map(t =>
          env.DB.prepare(`delete from ${t} where user_id=?`).bind(p.id)
        )
      ],
      'Vuelve a intentarlo.'
    );
    return J({ ok: 1 });
  }
};
export const TEAM = { reads: Object.keys(READS), writes: Object.keys(WRITES) };

export const team = (req, env, url) =>
  dispatch(req, env, url, {
    name: url.pathname.slice('/api/team'.length).replace(/^\//, ''),
    reads: READS,
    closed: WRITES,
    // Lo que amplía lo que alguien ve pide haber entrado hace poco.
    fresh: ['site', 'invite', 'person', 'person/link'],
    owner: true
  });
