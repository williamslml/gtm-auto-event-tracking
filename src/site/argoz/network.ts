// Peticiones del sitio: método, ruta y estado; nunca contenido.
import { confirmWaiting } from './confirm.ts';
import { isObject } from './datalayer.ts';
import { apiOrigin } from './install.ts';
import { recentRequests } from './outcome.ts';
import { mask } from './privacy.ts';
import { normalizePath } from './routes.ts';

// ---- ojos: red (método, ruta y estado; nunca contenido) ----
// recordRequest: cada petición vista (método, ruta, estado; nunca contenido). Llega por el interceptor de fetch/XHR o, si la app guardó su propio
// fetch o usa otra vía, por PerformanceObserver (método '?'). Se deduplica por URL para no contarla dos veces.
declare global {
  interface XMLHttpRequest {
    _a?: [method: string, url: unknown];
  }
}
const requestSeenAt: Record<string, number | undefined> = {};
function recordRequest(method: string, url: unknown, status: number, fromObserver?: boolean): void {
  try {
    const parsed = new URL(String(url), location.href);
    if (parsed.origin === apiOrigin && /^\/(collect|recipes|report)/.test(parsed.pathname)) {
      return;
    }
    if (fromObserver) {
      const seenAt = requestSeenAt[parsed.href];
      if (seenAt && Date.now() - seenAt < 5000) {
        return;
      }
    } else {
      requestSeenAt[parsed.href] = Date.now();
    }
    const path = parsed.host === location.host ? normalizePath(parsed.pathname) : mask(parsed.host);
    recentRequests.push({ m: String(method).toUpperCase(), p: path, s: status, t: Date.now() });
    if (recentRequests.length > 30) {
      recentRequests.shift();
    }
    confirmWaiting(String(method).toUpperCase(), path, status);
  } catch (e) {}
}
export function installNetworkObserver(): void {
  try {
    new PerformanceObserver(list => {
      list.getEntries().forEach(entry => {
        if (
          entry instanceof PerformanceResourceTiming &&
          /^(fetch|xmlhttprequest|beacon|other)$/.test(entry.initiatorType) &&
          entry.responseStatus
        ) {
          setTimeout(() => {
            recordRequest('?', entry.name, entry.responseStatus, true);
          }, 60);
        }
      });
    }).observe({ type: 'resource', buffered: false });
  } catch (e) {}
}
export let nativeFetch: typeof window.fetch;
export function installNetwork(): void {
  nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
      const [input, options] = args,
        request = isObject(input) && 'method' in input ? input : null,
        method = (options && options.method) || (request && String(request.method || '')) || 'GET',
        url = (request && request.url) || input;
      return nativeFetch.apply(this, args).then(
        response => {
          recordRequest(method, url, response.status);
          return response;
        },
        error => {
          recordRequest(method, url, 0);
          throw error;
        }
      );
    };
  }
  const nativeXhrOpen = XMLHttpRequest.prototype.open,
    nativeXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]): unknown {
    this._a = [String(args[0]), args[1]];
    const result: unknown = Reflect.apply(nativeXhrOpen, this, args);
    return result;
  };
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener(
      'loadend',
      () => {
        if (this._a) {
          recordRequest(this._a[0], this._a[1], this.status);
        }
      },
      { once: true }
    );
    return nativeXhrSend.apply(this, args);
  };
}
