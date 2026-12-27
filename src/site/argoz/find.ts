// "Ver en el sitio".
import { type El } from './dom.ts';
import { eachFingerprint } from './fingerprint.ts';
import { debugOn, panelNode, siteId } from './install.ts';
import { routeOf } from './routes.ts';
import { post } from './send.ts';

function make(tag: string, css: string, text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.style.cssText = css;
  node.textContent = text;
  return node;
}
export function installFind(): void {
  // "Ver en el sitio" (dashboard): ?argoz_find=<huella> resalta en la página el elemento con esa huella (solo lectura).
  // argoz_path: ruta esperada → si el sitio redirigió (login, paso previo) se avisa. argoz_sec: tipo de página → aviso específico.
  // argoz_cap: permiso firmado por el dashboard (1 h) → botón "Capturar esta ubicación" (captura desde el navegador de quien revisa).
  const query = new URLSearchParams(location.search),
    wantedFp = query.get('argoz_find');
  if (!wantedFp || !/^[0-9a-z]+$/.test(wantedFp)) {
    return;
  }
  const path = query.get('argoz_path'),
    section = query.get('argoz_sec'),
    captureToken = query.get('argoz_cap');
  let tries = 0;
  function trimSlash(path: string): string {
    return (path || '').replace(/\/+$/, '') || '/';
  }
  function drawBox(el: El, first: boolean): void {
    const rect = el.getBoundingClientRect(),
      frame = make(
        'div',
        'position:absolute;z-index:2147483646;pointer-events:none;border:3px solid #ff3d00;border-radius:6px;left:' +
          (rect.left + scrollX - 5) +
          'px;top:' +
          (rect.top + scrollY - 5) +
          'px;width:' +
          (rect.width + 10) +
          'px;height:' +
          (rect.height + 10) +
          'px'
      );
    if (first) {
      frame.appendChild(
        make(
          'div',
          'position:absolute;top:-24px;left:-3px;background:#ff3d00;color:#fff;font:600 11px/1 system-ui,sans-serif;padding:5px 7px;border-radius:4px',
          'Argoz'
        )
      );
    }
    document.body.appendChild(frame);
  }
  function notice(msg: string, target?: El): void {
    const barEl = make(
        'div',
        'position:fixed;z-index:2147483647;left:50%;' +
          (debugOn ? 'top' : 'bottom') + // arriba si abajo está el panel de depuración
          ':24px;transform:translateX(-50%);background:#171717;color:#fff;font:13px/1.4 system-ui,sans-serif;padding:10px 14px;border-radius:8px;max-width:92vw;display:flex;gap:12px;align-items:center'
      ),
      textEl = make('span', '', msg);
    barEl.appendChild(textEl);
    if (target) {
      const button = make(
        'button',
        'background:#fff;color:#171717;border:0;border-radius:6px;padding:6px 10px;font:600 12px system-ui,sans-serif;cursor:pointer',
        'Capturar esta ubicación'
      );
      button.onclick = () => capture(target, barEl, textEl, button);
      barEl.appendChild(button);
    }
    document.body.appendChild(barEl);
    if (!target) {
      setTimeout(() => {
        barEl.remove();
      }, 9000);
    }
  }
  function explainMissing(): string {
    if (path && [location.pathname, routeOf(location.pathname)].map(trimSlash).indexOf(trimSlash(path)) < 0) {
      return 'Argoz: el sitio le llevó a otra página. Puede que necesite iniciar sesión o un paso previo.';
    }
    const messages: Record<string, string | undefined> = {
      confirmacion: 'Argoz: esta página solo existe tras completar la acción (por ejemplo, un pago).',
      carrito: 'Argoz: esta página necesita productos en el carrito.',
      checkout: 'Argoz: esta página necesita productos en el carrito o pasos previos.',
      cuenta: 'Argoz: esta página necesita iniciar sesión.'
    };
    return (
      messages[section || ''] || 'Argoz: este elemento no está visible ahora. Puede aparecer tras una acción, por ejemplo al abrir un menú.'
    );
  }
  // Captura desde este navegador (solo si el dashboard dio permiso). El navegador pide permiso para compartir la pestaña.
  function capture(el: El, ui: HTMLElement, label: HTMLElement, button: HTMLElement): void {
    // Ni la barra ni el panel de depuración deben salir en la imagen.
    function showUi(on: boolean): void {
      for (const node of [ui, panelNode]) {
        if (node) {
          node.style.visibility = on ? '' : 'hidden';
        }
      }
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      label.textContent = 'Argoz: este navegador no permite capturar.';
      return;
    }
    showUi(false);
    // El navegador ofrece primero esta pestaña.
    const options: DisplayMediaStreamOptions & { preferCurrentTab: boolean; selfBrowserSurface: string } = {
      video: { displaySurface: 'browser' },
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      audio: false
    };
    navigator.mediaDevices
      .getDisplayMedia(options)
      .then(stream => {
        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        return video
          .play()
          .then(
            () =>
              new Promise<void>(done => {
                setTimeout(done, 350);
              })
          )
          .then(() => {
            const rect = el.getBoundingClientRect(),
              scale = video.videoWidth / innerWidth,
              margin = 48,
              x = Math.max(0, rect.left - margin),
              y = Math.max(0, rect.top - margin),
              w = Math.min(innerWidth - x, rect.width + 2 * margin),
              h = Math.min(innerHeight - y, rect.height + 2 * margin);
            const canvas = document.createElement('canvas'),
              zoom = Math.min(1, 900 / (w * scale));
            canvas.width = w * scale * zoom;
            canvas.height = h * scale * zoom;
            const brush = canvas.getContext('2d');
            if (brush) {
              brush.drawImage(video, x * scale, y * scale, w * scale, h * scale, 0, 0, canvas.width, canvas.height);
            }
            stream.getTracks().forEach(mediaTrack => {
              mediaTrack.stop();
            });
            showUi(true);
            const img = canvas.toDataURL('image/jpeg', 0.8);
            if (
              !confirm(
                'Argoz guardará una imagen recortada alrededor del elemento marcado. Revise que no muestre datos personales. ¿Guardar?'
              )
            ) {
              label.textContent = 'Captura cancelada.';
              return;
            }
            return post('/capture', JSON.stringify({ site: siteId, fp: wantedFp, t: captureToken, img }), false).then(response => {
              label.textContent = response.ok
                ? 'Argoz: captura guardada.'
                : 'Argoz: no se pudo guardar (permiso vencido: vuelva a abrir desde el dashboard).';
              button.remove();
            });
          });
      })
      .catch(() => {
        showUi(true);
        label.textContent = 'Argoz: captura cancelada.';
      });
  }
  function search(): void {
    const found: El[] = [];
    eachFingerprint(6000, (fp, el) => {
      if (fp === wantedFp) {
        found.push(el);
      }
    });
    const [target] = found;
    if (target) {
      target.scrollIntoView({ block: 'center' });
      setTimeout(() => {
        found.forEach((el, index) => {
          drawBox(el, !index);
        });
        if (captureToken) {
          notice('Argoz: elemento marcado.', target);
        }
      }, 250);
      return;
    }
    if (++tries < 4) {
      setTimeout(search, 1200);
    } else {
      notice(explainMissing());
    }
  }
  setTimeout(search, 700);
}
