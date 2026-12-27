// El aviso que confirma lo que se acaba de hacer: con punto verde si salió bien y rojo si no. Un solo hueco, anunciado (role=status),
// que ya está en dashboard.html: un aviso que aparece junto con su contenedor no lo leen todos los lectores de pantalla.
let timer = 0;
export function toast(text: string, bad = false): void {
  const box = document.getElementById('toast');
  if (!box) return;
  const dot = document.createElement('span');
  dot.className = 'dot ' + (bad ? 'red' : 'green');
  box.replaceChildren(dot, text);
  box.classList.add('on');
  clearTimeout(timer);
  timer = window.setTimeout(() => box.classList.remove('on'), bad ? 5000 : 2400); // un fallo se lee con más calma
}
