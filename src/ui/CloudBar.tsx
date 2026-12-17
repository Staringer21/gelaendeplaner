import { useState } from 'react';
import { useCloud, type CloudSession } from '../store/cloud';
import { MembersDialog, ROLE_TEXT } from './MembersDialog';
import { backendErrorText, showNotice } from './notices';

/** Header part for an open cloud project: role, who is editing, start/stop editing, members. */
export function CloudBar({ cloud }: { cloud: CloudSession }) {
  const current = useCloud((s) => s.current);
  const user = useCloud((s) => s.user);
  const [busy, setBusy] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  if (!current || (!user && !current.offline)) return null;

  const canEdit = current.role !== 'viewer';
  const lock = current.lock;
  const lockedByOther = !!lock && lock.userId !== user?.id;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      console.error(e);
      showNotice({ kind: 'error', text: backendErrorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const start = (force: boolean) =>
    void run(async () => {
      if (force && !window.confirm(`${lock?.email ?? 'Jemand'} bearbeitet gerade. Bearbeitung übernehmen? Nicht gespeicherte Änderungen dort gehen verloren.`)) return;
      const r = await cloud.startEditing(force);
      if (!r.ok) {
        showNotice({
          kind: 'error',
          text:
            r.reason === 'locked'
              ? `${r.holder} bearbeitet das Projekt gerade.`
              : r.reason === 'offline'
                ? 'Ohne Verbindung zum Server kann nicht bearbeitet werden.'
                : 'Du darfst dieses Projekt nicht bearbeiten.',
        });
      }
    });

  let status: string;
  if (current.offline) status = `Offline · Stand vom ${offlineTime(current.offline.savedAt)}`;
  else if (current.mode === 'edit') status = 'Du bearbeitest';
  else if (lockedByOther) status = `Wird gerade von ${lock.email} bearbeitet`;
  else if (!canEdit) status = 'Nur ansehen';
  else status = 'Niemand bearbeitet';

  return (
    <div className="cloud-bar" data-testid="cloud-bar">
      <span className="cloud-badge" title="Dieses Projekt liegt in der Cloud">
        Cloud-Projekt · {ROLE_TEXT[current.role]}
      </span>
      <span className="cloud-status" data-testid="cloud-status">
        {status}
      </span>
      {current.offline ? (
        <button type="button" disabled={busy} onClick={() =>
            void run(async () => {
              if (!(await cloud.reconnect())) showNotice({ kind: 'error', text: 'Der Server ist weiterhin nicht erreichbar.' });
            })
          }
        >
          Neu verbinden
        </button>
      ) : current.mode === 'edit' ? (
        <button type="button" disabled={busy} onClick={() => void run(() => cloud.stopEditing())}>
          Bearbeiten beenden
        </button>
      ) : (
        canEdit &&
        (lockedByOther ? (
          current.role === 'owner' && (
            <button type="button" disabled={busy} onClick={() => start(true)}>
              Sperre übernehmen
            </button>
          )
        ) : (
          <button type="button" className="primary" disabled={busy} onClick={() => start(false)}>
            Bearbeiten starten
          </button>
        ))
      )}
      {!current.offline && (
        <button type="button" onClick={() => setMembersOpen(true)}>
          Mitglieder …
        </button>
      )}
      {membersOpen && <MembersDialog cloud={cloud} onClose={() => setMembersOpen(false)} />}
    </div>
  );
}

/** "17.12., 14:05" */
export function offlineTime(iso: string): string {
  return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}
