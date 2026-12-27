// Los formularios del equipo, cada uno en su ventana.
import { useState, type ReactNode } from 'react';
import { isText, messageOf } from '../../../../shared/guards.ts';
import type { InviteLink, Person, Project, Team, TeamApi, TeamClient } from '../../api/team.ts';
import { Dialog } from '../../components/Dialog.tsx';
import { toast } from '../../components/toast.ts';
import { CopyLine, Options } from '../../components/ui.tsx';
import { usePanel } from '../../hooks/panel.ts';
import { confirmed } from '../access/passkey.ts';

const textOf = (form: FormData, name: string): string => {
  const value = form.get(name);
  return isText(value) ? value : '';
};

// Una ventana con casillas. run recibe lo escrito; si falla, el motivo se muestra ahí mismo y no se pierde nada.
interface SheetProps {
  title: string;
  ok?: string; // sin él, la ventana solo se cierra
  run?: (form: FormData) => Promise<void>;
  once?: boolean; // lo que enseña no se vuelve a mostrar
  onClose: () => void;
  children: ReactNode;
}
function Sheet({ title, ok, run, once, onClose, children }: SheetProps) {
  const { client } = usePanel(),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const submit = async (form: FormData): Promise<void> => {
    if (!run || busy) return;
    setBusy(true);
    setProblem('');
    try {
      await confirmed(client, () => run(form));
      onClose();
    } catch (e) {
      setProblem(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} once={once} onClose={onClose} onSubmit={form => void submit(new FormData(form))}>
      {children}
      <p className="sheet-msg" role="alert">
        {problem}
      </p>
      <div className="row">
        <button type="button" className="btn" data-x onClick={onClose}>
          {ok ? 'Cancelar' : 'Cerrar'}
        </button>
        {ok && (
          <button className="btn primary" aria-disabled={busy}>
            {ok}
          </button>
        )}
      </div>
    </Dialog>
  );
}
interface FieldProps {
  label: string;
  name: string;
  value?: string;
  pattern?: string;
  title?: string;
  placeholder?: string;
}
const Field = ({ label, value = '', ...input }: FieldProps) => (
  <label>
    {label}
    <input className="input" maxLength={60} autoComplete="off" required defaultValue={value} {...input} />
  </label>
);

export function useTeamSheets(team: Team, api: TeamApi, reload: () => void) {
  const { openDialog, reloadSites } = usePanel();
  const saved = async (message: string): Promise<void> => {
    toast(message);
    await reloadSites(); // también cambia el selector de sitios
    reload();
  };
  // El enlace solo se ve aquí: la base guarda su resumen.
  const showLink = (name: string, { link, hours }: InviteLink): void =>
    openDialog(close => (
      <Sheet title={'Envíe este enlace a ' + name} once onClose={close}>
        <p>
          {`Por WhatsApp o correo. Vale ${hours} horas y una sola vez, y no se volverá a mostrar. Quien lo abra primero entra: envíelo solo a esa persona.`}
        </p>
        <CopyLine id="inviteLink" text={link} copied="Enlace copiado" />
      </Sheet>
    ));

  return {
    client: (c?: TeamClient): void =>
      openDialog(close => (
        <Sheet
          title={c ? 'Renombrar cliente' : 'Nuevo cliente'}
          ok="Guardar"
          onClose={close}
          run={async form => {
            await api.saveClient(c?.id, textOf(form, 'name'));
            await saved('Cliente guardado');
          }}
        >
          <Field label="Nombre del cliente" name="name" value={c?.name} />
        </Sheet>
      )),
    removeClient: (c: TeamClient): void =>
      openDialog(close => (
        <Sheet
          title="Quitar cliente"
          ok="Quitar"
          onClose={close}
          run={async () => {
            await api.removeClient(c.id);
            await saved('Cliente quitado');
          }}
        >
          <p>
            Quien tenga acceso a <b>{c.name}</b> dejará de ver sus proyectos. Los proyectos y sus datos no se borran: quedan sin asignar.
          </p>
        </Sheet>
      )),
    project: (s?: Project): void =>
      openDialog(close => (
        <Sheet
          title={s ? 'Editar proyecto' : 'Nuevo proyecto'}
          ok="Guardar"
          onClose={close}
          run={async form => {
            await api.saveProject(s?.id || textOf(form, 'site'), textOf(form, 'name'), textOf(form, 'client'));
            await saved('Proyecto guardado');
          }}
        >
          {!s && (
            <Field
              label="Identificador del sitio"
              name="site"
              pattern="[A-Za-z0-9_\-]{1,64}"
              title="Letras, números, guiones o guiones bajos, sin espacios"
              placeholder="tienda-lima"
            />
          )}
          <Field label="Nombre" name="name" value={s?.name} />
          <label>
            Cliente
            <select className="input" name="client" defaultValue={s?.client}>
              <Options list={[['', 'Sin asignar'], ...team.clients.map(c => [c.id, c.name] as const)]} />
            </select>
          </label>
          <p>
            {s
              ? 'Al cambiarlo de cliente, quien tenía acceso solo a este proyecto deja de verlo, y se borran sus invitaciones pendientes y su dirección de avisos.'
              : 'El identificador va en el script del sitio y no se puede cambiar después.'}
          </p>
        </Sheet>
      )),
    // Invitar a alguien o cambiar lo que puede ver.
    person: (p?: Person): void => {
      if (!team.clients.length) return toast('Cree antes un cliente', true);
      openDialog(close => (
        <Sheet
          title={p ? 'Permisos de ' + p.name : 'Invitar a una persona'}
          ok={p ? 'Guardar' : 'Crear invitación'}
          onClose={close}
          run={async form => {
            const change = { name: textOf(form, 'name'), role: textOf(form, 'role'), scopes: form.getAll('scope').filter(isText) };
            if (p) {
              await api.savePerson(p.id, change);
              return saved('Permisos guardados');
            }
            const link = await api.invite(change);
            await saved('Invitación creada');
            showLink(change.name, link);
          }}
        >
          {!p && <Field label="Nombre" name="name" />}
          <label>
            Qué puede hacer
            <select className="input" name="role" defaultValue={p?.role}>
              <Options
                list={[
                  ['viewer', 'Solo mirar'],
                  ['editor', 'Editar: revisar, aprobar y configurar']
                ]}
              />
            </select>
          </label>
          <Scopes team={team} chosen={p?.scopes || []} />
        </Sheet>
      ));
    },
    renew: (p: Person): void =>
      openDialog(close => (
        <Sheet
          title={'Enlace nuevo para ' + p.name}
          ok="Crear enlace"
          onClose={close}
          run={async () => {
            const link = await api.renew(p.id);
            await saved('Enlace creado');
            showLink(p.name, link);
          }}
        >
          <p>Para quien perdió sus dispositivos y sus códigos. Cuando lo use, los anteriores dejarán de servir.</p>
        </Sheet>
      )),
    removePerson: (p: Person): void =>
      openDialog(close => (
        <Sheet
          title="Quitar acceso"
          ok="Quitar acceso"
          onClose={close}
          run={async () => {
            await api.removePerson(p.id);
            await saved('Acceso retirado');
          }}
        >
          <p>
            <b>{p.name}</b> dejará de entrar ahora mismo. Lo que hizo sigue en el historial. Si configuró avisos en Slack u otro servicio,
            dejarán de enviarse: revíselos en Ajustes.
          </p>
        </Sheet>
      ))
  };
}
export type TeamSheets = ReturnType<typeof useTeamSheets>;

// Clientes enteros, o solo algunos de sus proyectos.
function Scopes({ team, chosen }: { team: Team; chosen: string[] }) {
  const box = (scope: string, label: ReactNode, sub = false) => (
    <label key={scope} className={sub ? 'team-s sub' : 'team-s'}>
      <input type="checkbox" name="scope" value={scope} defaultChecked={chosen.includes(scope)} />
      <span>{label}</span>
    </label>
  );
  return (
    <fieldset>
      <legend>Qué puede ver</legend>
      {team.clients.flatMap(c => [
        box(
          'c:' + c.id,
          <>
            <b>{c.name}</b> · todos sus proyectos, también los futuros
          </>
        ),
        ...team.sites.filter(s => s.client === c.id).map(s => box('s:' + s.id, 'Solo ' + s.name, true))
      ])}
    </fieldset>
  );
}
