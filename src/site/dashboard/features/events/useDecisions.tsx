// Aprobar, descartar, desactivar o restaurar. La decisión se guarda en el sitio del que salió y, si mientras tanto se eligió otro evento,
// se respeta.
import type { Decision } from '../../api/site.ts';
import { Confirm } from '../../components/Dialog.tsx';
import { plural } from '../../components/format.ts';
import { toast } from '../../components/toast.ts';
import { usePanel, type Filter } from '../../hooks/panel.ts';
import { useSite } from '../../hooks/site.ts';
import { groupItems, groupKey, isReady, listTab, type Group } from './groups.ts';

type GroupAction = 'approve' | 'reject' | 'off' | 'restore';
const RESULT: Record<GroupAction, [Decision, string]> = {
  approve: ['approved', 'Evento aprobado'],
  reject: ['rejected', 'Evento descartado'],
  off: ['rejected', 'Evento desactivado'],
  restore: ['pending', 'Evento restaurado · se volverá a analizar']
};
const MESSAGE: Record<Decision, string> = {
  approved: 'Evento aprobado',
  rejected: 'Evento descartado',
  ignored: 'Evento descartado',
  pending: 'Evento restaurado · se volverá a analizar'
};

export function useDecisions() {
  const { run, ui, setUi, canEdit, openDialog } = usePanel(),
    site = useSite();
  const { items, catalog, api, refresh } = site;

  // next: el evento que se muestra al terminar.
  const save = (work: () => Promise<void>, message: string, next: string | null): Promise<void> => {
    const was = ui;
    return run(async () => {
      await work();
      toast(message);
      setUi(now => (now.picked === was.picked && now.visit === was.visit ? { picked: next } : {}));
      await refresh();
    }, refresh);
  };
  // bulk: aprobado sin revisarlo uno por uno; no sirve de ejemplo a otros sitios.
  const decide = (fps: string[], status: Decision, message: string, next: string | null, bulk?: boolean): Promise<void> =>
    save(
      async () => {
        for (const fp of fps) await api.decide(fp, status, bulk);
      },
      message,
      next
    );
  // Tras aprobar o descartar se pasa solo al siguiente de la lista.
  const nextOf = (key: string, tab: Filter): string | null => {
    const list = listTab(groupItems(items), tab),
      at = list.findIndex(g => g.key === key);
    return (list[at + 1] || list[at - 1])?.key ?? null;
  };

  return {
    // Sobre todo el evento: aprobar las ubicaciones listas, descartar las pendientes, desactivarlo o restaurarlo.
    group(g: Group, action: GroupAction, tab: Filter): void {
      if (!canEdit) return; // los atajos de teclado también llegan aquí
      const list = { approve: g.proposed.filter(i => isReady(i, catalog)), reject: g.proposed, off: g.on, restore: g.off }[action],
        [status, message] = RESULT[action];
      void decide(
        list.map(i => i.fp),
        status,
        message,
        action !== 'approve' || tab === 'review' ? nextOf(g.key, tab) : ui.picked
      );
    },
    // Sobre una sola ubicación.
    one(g: Group, fp: string, status: Decision, tab: Filter): void {
      const last = tab === 'review' && g.proposed.length <= 1 && (status === 'approved' || status === 'rejected');
      void decide([fp], status, MESSAGE[status], last ? nextOf(g.key, tab) : ui.picked);
    },
    // Resuelve una duda y aprueba el evento.
    choose(g: Group, fp: string, use: 'current' | 'alternative', tab: Filter): void {
      void save(
        async () => {
          await api.resolve(fp, use);
          await api.decide(fp, 'approved');
        },
        MESSAGE.approved,
        nextOf(g.key, tab)
      );
    },
    all(): void {
      const proposed = items.filter(i => i.status === 'proposed'),
        ready = proposed.filter(i => !i.sensitive && isReady(i, catalog)),
        rest = proposed.length - ready.length,
        events = new Set(ready.map(groupKey)).size;
      if (!ready.length) return toast('No hay eventos listos para aprobar', true);
      const left = rest
        ? ` ${plural(rest, 'ubicación queda pendiente', 'ubicaciones quedan pendientes')} (duda, dato sensible o incompleto).`
        : '';
      openDialog(close => (
        <Confirm
          title={`Aprobar ${plural(events, 'evento', 'eventos')}`}
          ok="Aprobar"
          onClose={close}
          onOk={() =>
            void decide(
              ready.map(i => i.fp),
              'approved',
              plural(events, 'evento aprobado', 'eventos aprobados'),
              ui.picked,
              true
            )
          }
        >
          <p>{`Se enviarán a GTM.${left}`}</p>
        </Confirm>
      ));
    }
  };
}
export type Decisions = ReturnType<typeof useDecisions>;
