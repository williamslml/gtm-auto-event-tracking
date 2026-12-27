// Vista Equipo: clientes, proyectos, personas e invitaciones. dashboard.js la carga solo para el propietario.
// Usa las ayudas de dashboard.js y, de access.js, las que piden y confirman la llave.
let TEAM = null,
  LOG = [];
const ROLE = { owner: 'Propietario', editor: 'Puede editar', viewer: 'Solo mira' };
const teamPost = (path, body) => authPost('../team/' + path, body);

// Formulario en una ventana. `run` recibe lo escrito; si falla, el motivo se muestra ahí mismo y no se pierde nada.
function sheet(title, html, okLabel, run) {
  const back = document.activeElement,
    m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<form class="box sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${html}
    <p class="sheet-msg" role="alert"></p><div class="row"><button type="button" class="btn" data-x>${okLabel ? 'Cancelar' : 'Cerrar'}</button>${okLabel ? `<button class="btn primary">${esc(okLabel)}</button>` : ''}</div></form>`;
  const close = () => {
      m.remove();
      document.removeEventListener('keydown', esck);
      if (back && back.isConnected) back.focus();
    },
    esck = e => e.key === 'Escape' && close(),
    f = m.firstElementChild;
  // Con llaves: si devolviera false, el navegador cancelaría el envío del formulario.
  m.onclick = e => {
    if (e.target === m || e.target.hasAttribute('data-x')) close();
  };
  f.onsubmit = async e => {
    e.preventDefault();
    const b = f.querySelector('.btn.primary'),
      msg = f.querySelector('.sheet-msg');
    b.disabled = true;
    msg.textContent = '';
    try {
      const data = new FormData(f);
      await confirmed(() => run(data));
      close();
    } catch (x) {
      msg.textContent = x.message;
    }
    b.disabled = false;
  };
  document.addEventListener('keydown', esck);
  document.body.appendChild(m);
  (f.querySelector('input,select') || f.querySelector('button')).focus();
}
async function teamLoad() {
  const get = p => fetch('/api/team' + p).then(r => (r.ok ? r.json() : Promise.reject(new Error('No se pudo cargar el equipo.'))));
  [TEAM, LOG] = await Promise.all([get(''), get('/log')]);
}
// Vuelve a cargar tras un cambio, también el selector de sitios.
async function teamDone(msg) {
  toast(msg);
  await loadSites();
  render();
}
const clientName = id => (TEAM.clients.find(c => c.id === id) || {}).name;
const siteName = s => s.name || s.id;
const scopeText = p =>
  p.role === 'owner'
    ? 'Ve todo'
    : p.scopes
        .map(s => {
          const id = s.slice(2);
          if (s[0] === 'c') return clientName(id);
          const x = TEAM.sites.find(y => y.id === id);
          return x && `${siteName(x)} (${clientName(x.client)})`;
        })
        .filter(Boolean)
        .join(' · ') || 'Sin nada asignado';

async function rTeam() {
  if (!$('teamPage')) $('content').innerHTML = '<div class="page" id="teamPage"><span class="muted">Cargando…</span></div>';
  try {
    await teamLoad();
  } catch (e) {
    if ($('teamPage')) $('teamPage').innerHTML = callout('problem', 'No se pudo cargar', e.message);
    return;
  }
  const el = $('teamPage');
  if (!el) return; // se cambió de vista mientras cargaba
  const row = (title, sub, acts) =>
    `<div class="loc"><div class="loc-m"><div class="loc-t">${title}</div><div class="loc-s">${sub}</div></div><div class="loc-a">${acts}</div></div>`;
  const btn = (label, call, id, cls = '') =>
    `<button class="btn sm ghost ${cls}" data-id="${esc(id)}" onclick="${call}(this.dataset.id)">${label}</button>`;
  const project = s =>
    row(
      `<b>${esc(siteName(s))}</b>`,
      `<span class="mono">${esc(s.id)}</span> · ${s.elements} ${s.elements === 1 ? 'elemento' : 'elementos'}`,
      btn('Abrir', 'openProject', s.id) + btn('Editar', 'editProject', s.id)
    );
  const group = c => {
    const list = TEAM.sites.filter(s => s.client === c.id);
    return `<div class="team-c"><h4>${esc(c.name)}</h4><span class="grow"></span>${btn('Renombrar', 'editClient', c.id)}${btn('Quitar', 'dropClient', c.id, 'danger')}</div>
      ${list.length ? `<div class="locs">${list.map(project).join('')}</div>` : '<p class="muted">Aún no tiene proyectos.</p>'}`;
  };
  const loose = TEAM.sites.filter(s => !s.client);
  el.innerHTML = `<div class="head"><h2>Equipo</h2></div>
    <div class="card"><div class="card-h"><h3>Clientes y proyectos${tip('Un proyecto es un sitio, con su propio dashboard. Quien invites solo verá los clientes o proyectos que elijas, y la IA nunca usa lo de un cliente para otro.')}</h3><span class="grow"></span><button class="btn" onclick="editProject()">Nuevo proyecto</button><button class="btn primary" onclick="editClient()">Nuevo cliente</button></div><div class="card-b">
      ${loose.length ? `<div class="team-c"><h4>Sin asignar</h4>${tip('Solo los ves tú, hasta que les pongas un cliente. Aquí aparecen los sitios nuevos que empiezan a enviar datos.')}</div><div class="locs">${loose.map(project).join('')}</div>` : ''}
      ${TEAM.clients.map(group).join('') || (loose.length ? '' : '<p class="muted">Crea tu primer cliente para empezar.</p>')}
    </div></div>
    <div class="card"><div class="card-h"><h3>Personas</h3><span class="grow"></span><button class="btn primary" onclick="editPerson()">Invitar</button></div><div class="card-b">
      <div class="locs">${TEAM.people
        .map(p =>
          row(
            `<b>${esc(p.name)}</b><span class="badge">${ROLE[p.role]}</span>`,
            esc(scopeText(p)) + (p.last ? ` · Entró ${ago(p.last)}` : ''),
            p.role === 'owner'
              ? ''
              : btn('Editar', 'editPerson', p.id) + btn('Enlace nuevo', 'relink', p.id) + btn('Quitar', 'dropPerson', p.id, 'danger')
          )
        )
        .join('')}</div>
      ${
        TEAM.invites.length
          ? `<h4 class="team-c">Invitaciones pendientes</h4><div class="locs">${TEAM.invites
              .map(i =>
                row(
                  `<b>${esc(i.name)}</b><span class="badge">${i.again ? 'Enlace nuevo' : ROLE[i.role]}</span>`,
                  'Vale hasta el ' +
                    new Date(i.expires_at).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
                  btn('Retirar', 'dropInvite', i.id, 'danger')
                )
              )
              .join('')}</div>`
          : ''
      }
    </div></div>
    <div class="card"><div class="card-h"><h3>Actividad de acceso${tip('Quién entró y qué cambió en clientes, personas y dispositivos. Se guarda un año.')}</h3></div><div class="card-b"><div class="chg">${LOG.slice(
      0,
      20
    )
      .map(
        a =>
          `<div><span class="muted">${new Date(a.t).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><span>${esc(a.name || '')} · ${esc(a.action)}${a.detail ? ` <span class="muted">· ${esc(a.detail)}</span>` : ''}</span></div>`
      )
      .join('')}</div></div></div>`;
}

function openProject(id) {
  view = 'events';
  setSite(id);
}
const field = (label, name, value = '', extra = '') =>
  `<label>${label}<input class="input" name="${name}" value="${esc(value)}" maxlength="60" autocomplete="off" required ${extra}></label>`;
function editClient(id) {
  sheet(id ? 'Renombrar cliente' : 'Nuevo cliente', field('Nombre del cliente', 'name', id && clientName(id)), 'Guardar', async d => {
    await teamPost('client', { id, name: d.get('name') });
    await teamDone('Cliente guardado');
  });
}
function dropClient(id) {
  sheet(
    'Quitar cliente',
    `<p>Quien tenga acceso a <b>${esc(clientName(id))}</b> dejará de ver sus proyectos. Los proyectos y sus datos no se borran: quedan sin asignar.</p>`,
    'Quitar',
    async () => {
      await teamPost('client/remove', { id });
      await teamDone('Cliente quitado');
    }
  );
}
function editProject(id) {
  const s = TEAM.sites.find(x => x.id === id) || {};
  sheet(
    id ? 'Editar proyecto' : 'Nuevo proyecto',
    `${id ? '' : field('Identificador del sitio', 'site', '', 'pattern="[A-Za-z0-9_\\-]{1,64}" title="Letras, números, guiones o guiones bajos, sin espacios" placeholder="tienda-lima"')}
      ${field('Nombre', 'name', id && siteName(s))}
      <label>Cliente<select class="input" name="client"><option value="">Sin asignar</option>${TEAM.clients.map(c => `<option value="${esc(c.id)}" ${c.id === s.client ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      ${id ? '<p>Al cambiarlo de cliente, quien tenía acceso solo a este proyecto deja de verlo, y se borran sus invitaciones pendientes y su dirección de avisos.</p>' : '<p>El identificador va en el script del sitio y no se puede cambiar después.</p>'}`,
    'Guardar',
    async d => {
      await teamPost('site', { site: id || d.get('site'), name: d.get('name'), client: d.get('client') || null });
      await teamDone('Proyecto guardado');
    }
  );
}
// Invitar a alguien o cambiar lo que puede ver.
function editPerson(id) {
  const p = TEAM.people.find(x => x.id === id) || { role: 'viewer', scopes: [] };
  if (!TEAM.clients.length) return toast('Crea antes un cliente', 1);
  const check = (scope, label, cls = '') =>
    `<label class="team-s ${cls}"><input type="checkbox" name="scope" value="${esc(scope)}" ${p.scopes.includes(scope) ? 'checked' : ''}>${label}</label>`;
  sheet(
    id ? 'Permisos de ' + p.name : 'Invitar a una persona',
    `${id ? '' : field('Nombre', 'name')}
      <label>Qué puede hacer<select class="input" name="role"><option value="viewer" ${p.role === 'viewer' ? 'selected' : ''}>Solo mirar</option><option value="editor" ${p.role === 'editor' ? 'selected' : ''}>Editar: revisar, aprobar y configurar</option></select></label>
      <fieldset><legend>Qué puede ver</legend>${TEAM.clients
        .map(
          c =>
            check('c:' + c.id, `<span><b>${esc(c.name)}</b> · todos sus proyectos, también los futuros</span>`) +
            TEAM.sites
              .filter(s => s.client === c.id)
              .map(s => check('s:' + s.id, `<span>Solo ${esc(siteName(s))}</span>`, 'sub'))
              .join('')
        )
        .join('')}</fieldset>`,
    id ? 'Guardar' : 'Crear invitación',
    async d => {
      const body = { id, name: d.get('name'), role: d.get('role'), scopes: d.getAll('scope') };
      if (id) await teamPost('person', body);
      const r = id ? null : await teamPost('invite', body);
      await teamDone(id ? 'Permisos guardados' : 'Invitación creada');
      if (r) showLink(body.name, r);
    }
  );
}
function relink(id) {
  const p = TEAM.people.find(x => x.id === id);
  sheet(
    'Enlace nuevo para ' + p.name,
    '<p>Para quien perdió sus dispositivos y sus códigos. Cuando lo use, los anteriores dejarán de servir.</p>',
    'Crear enlace',
    async () => {
      const r = await teamPost('person/link', { id });
      await teamDone('Enlace creado');
      showLink(p.name, r);
    }
  );
}
// El enlace solo se ve aquí: la base guarda su resumen.
function showLink(name, { link, hours }) {
  sheet(
    'Envía este enlace a ' + name,
    `<p>Por WhatsApp o correo. Vale ${hours} horas y una sola vez, y no se volverá a mostrar. Quien lo abra primero entra: envíalo solo a esa persona.</p>
      <div class="code"><code id="inviteLink">${esc(link)}</code><button type="button" class="btn sm" onclick="copyInvite()">Copiar</button></div>`
  );
}
async function copyInvite() {
  await navigator.clipboard.writeText($('inviteLink').textContent);
  toast('Enlace copiado');
}
function dropInvite(id) {
  confirmed(() => teamPost('invite/remove', { id })).then(
    () => teamDone('Invitación retirada'),
    e => toast(e.message, 1)
  );
}
function dropPerson(id) {
  const p = TEAM.people.find(x => x.id === id);
  sheet(
    'Quitar acceso',
    `<p><b>${esc(p.name)}</b> dejará de entrar ahora mismo. Lo que hizo sigue en el historial. Si configuró avisos en Slack u otro servicio, dejarán de enviarse: revísalos en Ajustes.</p>`,
    'Quitar acceso',
    async () => {
      await teamPost('person/remove', { id });
      await teamDone('Acceso retirado');
    }
  );
}
