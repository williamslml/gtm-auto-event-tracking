// El acceso propio: dispositivos, códigos de recuperación y salir. Las llaves se crean y se comprueban en features/access/passkey.ts.
import { arr, isNumber, isObj, isText, optNumber, texts } from '../../../shared/guards.ts';
import { done, type Client, type Read } from './client.ts';

export interface Devices {
  devices: { id: string; name: string; used: number }[];
  codes: number; // cuántos códigos de recuperación quedan
}
const readDevices: Read<Devices> = x =>
  isObj(x) && isNumber(x.codes)
    ? {
        devices: arr(x.devices).flatMap(d =>
          isObj(d) && isText(d.id) ? [{ id: d.id, name: isText(d.name) ? d.name : '', used: optNumber(d.used_at) || 0 }] : []
        ),
        codes: x.codes
      }
    : null;
export const readCodes: Read<string[]> = x => (isObj(x) && Array.isArray(x.codes) ? texts(x.codes) : null);

export const authApi = (client: Client) => ({
  devices: (signal?: AbortSignal): Promise<Devices> => client.call('/api/auth/devices', readDevices, { signal }),
  remove: (id: string) => client.call('/api/auth/device/remove', done, { method: 'POST', body: { id } }),
  freshCodes: (): Promise<string[]> => client.call('/api/auth/codes', readCodes, { method: 'POST' }),
  leave: (all: boolean) => client.call('/api/auth/logout', done, { method: 'POST', body: { all } })
});
