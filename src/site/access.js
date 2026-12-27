// Pantallas de acceso: activar la instalación, entrar, recuperar la cuenta y administrar los dispositivos.
// dashboard.js lo carga solo cuando hace falta; usa sus ayudas ($, esc, modal, toast) y public/webauthn.js.
const enterPanel = html => ($('content').innerHTML = `<div class="empty" id="access">${html}<p id="accessMsg" role="alert"></p></div>`);
const say = text => ($('accessMsg') ? ($('accessMsg').textContent = text) : text && toast(text, 1));

async function authPost(path, body = {}) {
  const r = await fetch('/api/auth/' + path, { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
  const data = r ? await r.json().catch(() => ({})) : {};
  if (r && r.ok) return data;
  throw Object.assign(new Error(data.error || 'No se pudo conectar con Argoz. Vuelve a intentarlo en un momento.'), { again: data.again });
}
// Pide el reto, espera la huella, el rostro o el PIN y envía la respuesta.
async function passkey(kind, body) {
  const { options, flow } = await authPost(kind + '/start', body);
  const W = SimpleWebAuthnBrowser;
  let response;
  try {
    response = await (kind === 'login' ? W.startAuthentication : W.startRegistration)({ optionsJSON: options });
  } catch (e) {
    throw new Error(
      e.name === 'InvalidStateError' || e.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'
        ? 'Ese dispositivo ya estaba añadido.'
        : e.name === 'NotAllowedError'
          ? 'No se confirmó a tiempo. Vuelve a intentarlo.'
          : 'Este dispositivo o navegador no pudo crear la llave. Activa el bloqueo con huella, rostro o PIN, o prueba con otro.'
    );
  }
  return authPost(kind + '/finish', { flow, response });
}
// Ejecuta un paso con el botón bloqueado y muestra el motivo si falla.
async function step(e, f) {
  e.preventDefault();
  const b = e.submitter || e.currentTarget;
  b.disabled = true;
  say('');
  try {
    await f();
  } catch (x) {
    say(x.message);
  }
  b.disabled = false;
}

function showAccess(st, link) {
  if (!window.PublicKeyCredential)
    return enterPanel('<b>Este navegador no permite entrar</b><p>Usa una versión actual de Chrome, Edge, Safari o Firefox, con https.</p>');
  if (!st.owner)
    return enterPanel(`<b>Bienvenido a Argoz</b><p>Vas a quedar como propietario de esta instalación. Entrarás con tu huella, tu rostro o el PIN de este equipo, sin contraseñas.</p>
      <form onsubmit="step(event,()=>claim($('accessKey')?$('accessKey').value.trim():null))">
        <label for="accessName">Tu nombre</label><input class="input" id="accessName" maxlength="60" autocomplete="name" required>
        ${link ? '' : '<label for="accessKey">Clave de la instalación</label><input class="input" id="accessKey" type="password" autocomplete="off" required><small>La que se puso al instalar Argoz (ADMIN_TOKEN). Si te dieron un enlace, ábrelo y no hará falta.</small>'}
        <button class="btn primary">Crear mi acceso</button></form>`);
  if (link)
    return enterPanel(`<b>Recupera tu acceso</b><p>Registra este dispositivo como propietario. Los dispositivos anteriores dejarán de servir y se cerrarán todas tus sesiones.</p>
      <form onsubmit="step(event,()=>claim())"><button class="btn primary">Registrar este dispositivo</button></form>`);
  showLogin();
}
// Primer dispositivo de una persona invitada.
function showInvite(link) {
  if (!window.PublicKeyCredential) return showAccess({ owner: true });
  enterPanel(`<b>Te invitaron a Argoz</b><p>Entrarás con tu huella, tu rostro o el PIN de este equipo, sin contraseñas.</p>
    <form onsubmit="step(event,()=>claim(inviteLink,'invite'))"><button class="btn primary">Crear mi acceso</button></form>`);
}
function showLogin() {
  enterPanel(`<b>Entra en Argoz</b><p>Usa la huella, el rostro o el PIN del dispositivo que registraste.</p>
    <form onsubmit="step(event,async()=>{await passkey('login');location.reload()})"><button class="btn primary">Entrar</button></form>
    <button class="btn ghost" onclick="showRecover()">Usar un código de recuperación</button>`);
}
function showRecover() {
  enterPanel(`<b>Código de recuperación</b><p>Registrará este dispositivo y cerrará tus otras sesiones. Cada código sirve una vez.</p>
    <form onsubmit="step(event,async()=>{await passkey('recover',{code:$('accessCode').value});location.reload()})">
      <label for="accessCode">Código</label><input class="input mono" id="accessCode" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX" required>
      <button class="btn primary">Registrar este dispositivo</button></form>
    <button class="btn ghost" onclick="showLogin()">Volver</button>`);
}
async function claim(key, kind = 'claim') {
  const { codes } = await passkey(kind, { key: key || accessLink, name: $('accessName') ? $('accessName').value : '' });
  enterPanel(`<b>Guarda tus códigos de recuperación</b><p>Si pierdes este dispositivo, cada código te deja entrar una vez. No se volverán a mostrar.</p>
    ${codeList(codes)}
    <label class="access-ok"><input type="checkbox" onchange="$('accessGo').disabled=!this.checked"> Los guardé en un lugar seguro</label>
    <button class="btn primary" id="accessGo" disabled onclick="location.reload()">Entrar en Argoz</button>`);
}
const codeList = codes =>
  `<pre class="access-codes" id="accessCodes">${codes.map(esc).join('\n')}</pre><button class="btn" onclick="copyCodes()">Copiar códigos</button>`;
async function copyCodes() {
  await navigator.clipboard.writeText($('accessCodes').textContent);
  toast('Códigos copiados');
}

// ---- Ajustes → Acceso ----
async function drawDevices() {
  const r = await fetch('/api/auth/devices').catch(() => null);
  const box = $('accessCard');
  if (!box) return;
  if (!r || !r.ok) return (box.innerHTML = '<span class="muted">No se pudo cargar.</span>');
  const d = await r.json();
  box.innerHTML = `${d.devices.length < 2 ? callout('info', 'Añade otro dispositivo', 'Si pierdes el único que tienes, solo podrás entrar con un código de recuperación.') : ''}
    <div class="locs">${d.devices
      .map(
        x =>
          `<div class="loc"><div class="loc-m"><div class="loc-t">${esc(x.name)}</div><div class="loc-s">Usado ${ago(x.used_at)}</div></div>${d.devices.length > 1 ? `<button class="btn sm ghost danger" data-id="${esc(x.id)}" onclick="removeDevice(this.dataset.id)">Quitar</button>` : ''}</div>`
      )
      .join('')}</div>
    <p class="muted">Te quedan ${d.codes} códigos de recuperación.</p>
    <div class="set-row"><button class="btn" onclick="change(addDevice)">Añadir dispositivo</button><button class="btn" onclick="change(freshCodes)">Crear códigos nuevos</button><span class="grow"></span><button class="btn ghost danger" onclick="leave(true)">Cerrar todas las sesiones</button><button class="btn" onclick="leave()">Salir</button></div>`;
}
// Cambiar el propio acceso exige haber entrado hace poco: si no, se confirma con la llave y se repite.
const confirmed = f =>
  f().catch(async e => {
    if (!e.again) throw e;
    await passkey('login');
    return f();
  });
async function change(f) {
  try {
    await confirmed(f);
  } catch (e) {
    toast(e.message, 1);
  }
}
async function addDevice() {
  await passkey('device');
  toast('Dispositivo añadido');
  drawDevices();
}
function removeDevice(id) {
  modal('Quitar dispositivo', 'Dejará de poder entrar y se cerrarán tus otras sesiones.', 'Quitar', () =>
    change(async () => {
      await authPost('device/remove', { id });
      toast('Dispositivo quitado');
      drawDevices();
    })
  );
}
async function freshCodes() {
  const { codes } = await authPost('codes');
  modal('Códigos nuevos', `Los anteriores ya no sirven. Estos no se volverán a mostrar.${codeList(codes)}`, 'Los guardé', drawDevices);
}
async function leave(all) {
  try {
    await authPost('logout', { all: !!all });
    location.reload();
  } catch (e) {
    toast(e.message, 1);
  }
}
