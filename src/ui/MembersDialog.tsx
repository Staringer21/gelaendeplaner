import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Invite, Member, Role } from '../backend/types';
import { useCloud, type CloudSession } from '../store/cloud';
import { Dialog } from './Dialog';
import { backendErrorText, showNotice } from './notices';
import { InfoHint } from './InfoHint';

export const ROLE_TEXT: Record<Role, string> = {
  owner: 'Eigentümer',
  editor: 'Bearbeiter',
  viewer: 'Betrachter',
};

const ROLES: Role[] = ['owner', 'editor', 'viewer'];

/** Link to the app for invited people (they sign up with the invited address). */
export const appLink = () => `${window.location.origin}${window.location.pathname}`;

/** Members and invitations of the open cloud project. Only owners change anything. */
export function MembersDialog({ cloud, onClose }: { cloud: CloudSession; onClose: () => void }) {
  const current = useCloud((s) => s.current);
  const user = useCloud((s) => s.user);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projectId = current?.id;
  const isOwner = current?.role === 'owner';

  const fetchAll = useCallback(
    (id: string) => Promise.all([cloud.backend.listMembers(id), cloud.backend.listInvites(id)]),
    [cloud],
  );
  const reload = async () => {
    if (!projectId) return;
    const [m, i] = await fetchAll(projectId);
    setMembers(m);
    setInvites(i);
  };

  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    fetchAll(projectId)
      .then(([m, i]) => {
        if (!alive) return;
        setMembers(m);
        setInvites(i);
      })
      .catch((e: unknown) => alive && setError(backendErrorText(e)));
    return () => {
      alive = false;
    };
  }, [fetchAll, projectId]);

  if (!projectId || !user) return null;

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      console.error(e);
      setError(backendErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const invite = (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) return;
    void run(async () => {
      const result = await cloud.backend.invite(projectId, address, role);
      setEmail('');
      showNotice({
        kind: 'info',
        text:
          result === 'added'
            ? `${address} wurde als ${ROLE_TEXT[role]} hinzugefügt.`
            : `Einladung für ${address} gespeichert. Schick den Link zur App; nach dem Registrieren mit dieser Adresse erscheint das Projekt.`,
      });
    });
  };

  const changeRole = (m: Member, next: Role) =>
    void run(async () => {
      await cloud.backend.setRole(projectId, m.userId, next);
      if (m.userId === user.id) await cloud.refreshCurrent();
    });

  const remove = (m: Member) => {
    if (m.userId === user.id) {
      if (!window.confirm('Projekt verlassen? Du siehst es danach nicht mehr.')) return;
      void run(() => cloud.leaveProject(projectId)).then(onClose);
      return;
    }
    if (!window.confirm(`${m.email} aus dem Projekt entfernen?`)) return;
    void run(() => cloud.backend.removeMember(projectId, m.userId));
  };

  const copyLink = () => {
    navigator.clipboard
      .writeText(appLink())
      .then(() => showNotice({ kind: 'info', text: 'Link zur App kopiert.' }))
      .catch(() => window.prompt('Link zur App:', appLink()));
  };

  return (
    <Dialog title="Mitglieder" onClose={onClose}>
      <ul className="project-list members-list" aria-label="Mitglieder">
        {members.map((m) => (
          <li key={m.userId}>
            <span className="project-list-name">
              {m.email}
              {m.userId === user.id && <span className="muted"> (du)</span>}
            </span>
            {isOwner ? (
              <select
                aria-label={`Rolle von ${m.email}`}
                value={m.role}
                disabled={busy}
                onChange={(e) => changeRole(m, e.target.value as Role)}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_TEXT[r]}
                  </option>
                ))}
              </select>
            ) : (
              <span>{ROLE_TEXT[m.role]}</span>
            )}
            {isOwner || m.userId === user.id ? (
              <button type="button" disabled={busy} onClick={() => remove(m)}>
                {m.userId === user.id ? 'Verlassen' : 'Entfernen'}
              </button>
            ) : (
              <span />
            )}
          </li>
        ))}
      </ul>

      {isOwner && (
        <>
          <h4>Einladungen</h4>
          {invites.length === 0 ? (
            <p className="hint">Keine offenen Einladungen.</p>
          ) : (
            <ul className="project-list members-list" aria-label="Offene Einladungen">
              {invites.map((i) => (
                <li key={i.email}>
                  <span className="project-list-name">{i.email}</span>
                  <span>{ROLE_TEXT[i.role]}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => cloud.backend.removeInvite(projectId, i.email))}
                  >
                    Zurückziehen
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="new-project" onSubmit={invite}>
            <input
              type="email"
              aria-label="E-Mail-Adresse der eingeladenen Person"
              placeholder="name@example.org"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <select aria-label="Rolle der eingeladenen Person" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_TEXT[r]}
                </option>
              ))}
            </select>
            <button type="submit" disabled={busy}>
              Einladen
            </button>
          </form>
        </>
      )}

      {error && (
        <p className="form-errors" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" onClick={copyLink}>
          Link zur App kopieren
        </button>
      </div>
      <InfoHint>
        Es werden keine E-Mails verschickt. Hat die Person schon ein Konto, ist sie sofort Mitglied; sonst erscheint das
        Projekt, sobald sie sich mit dieser Adresse registriert. Eigentümer verwalten Mitglieder, Bearbeiter ändern den
        Plan, Betrachter sehen ihn nur an.
      </InfoHint>
    </Dialog>
  );
}
