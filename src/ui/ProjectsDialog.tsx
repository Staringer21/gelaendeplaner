import { useEffect, useState, type FormEvent } from 'react';
import { useCloud, type CloudSession } from '../store/cloud';
import { useProjectStore } from '../store/projectStore';
import { DEFAULT_PROJECT_NAME, useSessionStore, type Session } from '../store/session';
import { Dialog } from './Dialog';
import { formatDateTime } from './format';
import { ROLE_TEXT } from './MembersDialog';
import { backendErrorText, showNotice } from './notices';
import { InfoHint } from './InfoHint';

/** Cloud projects (when signed in) and the projects of this browser: create, open, delete, upload. */
export function ProjectsDialog({
  session,
  cloud,
  onClose,
  onSignIn,
}: {
  session: Session;
  cloud: CloudSession | null;
  onClose: () => void;
  onSignIn: () => void;
}) {
  const localProjects = useSessionStore((s) => s.localProjects);
  const source = useSessionStore((s) => s.source);
  const openId = useProjectStore((s) => s.project?.id);
  const user = useCloud((s) => s.user);
  const cloudProjects = useCloud((s) => s.projects);
  const [newName, setNewName] = useState('');
  const [newCloudName, setNewCloudName] = useState('');
  const [busy, setBusy] = useState(false);
  const signedIn = !!cloud && !!user;

  useEffect(() => {
    if (signedIn) cloud.refreshProjects().catch((e: unknown) => console.error(e));
  }, [cloud, signedIn]);

  const run = async (action: () => Promise<unknown>, closeAfter: boolean, failure = 'Aktion fehlgeschlagen') => {
    setBusy(true);
    try {
      await action();
      if (closeAfter) onClose();
    } catch (e) {
      console.error(e);
      showNotice({ kind: 'error', text: `${failure}: ${backendErrorText(e)}` });
    } finally {
      setBusy(false);
    }
  };

  const createLocal = (e: FormEvent) => {
    e.preventDefault();
    void run(() => session.createProject(newName.trim() || DEFAULT_PROJECT_NAME), true, 'Projekt konnte nicht angelegt werden');
  };

  const removeLocal = (id: string, name: string) => {
    if (!window.confirm(`Projekt „${name}“ in diesem Browser endgültig löschen?`)) return;
    void run(() => session.deleteProject(id), false, 'Projekt konnte nicht gelöscht werden');
  };

  return (
    <Dialog title="Projekte" onClose={onClose}>
      {cloud && signedIn && (
        <section aria-label="Cloud-Projekte">
          <h3>Cloud-Projekte</h3>
          <form
            className="new-project"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () => cloud.createProject(newCloudName.trim() || DEFAULT_PROJECT_NAME),
                true,
                'Projekt konnte nicht angelegt werden',
              );
            }}
          >
            <input
              aria-label="Name des neuen Cloud-Projekts"
              placeholder={DEFAULT_PROJECT_NAME}
              value={newCloudName}
              onChange={(e) => setNewCloudName(e.target.value)}
            />
            <button type="submit" disabled={busy}>
              Neues Cloud-Projekt
            </button>
          </form>
          {cloudProjects.length === 0 ? (
            <p className="hint">Noch keine Cloud-Projekte.</p>
          ) : (
            <ul className="project-list project-list--cloud">
              {cloudProjects.map((p) => {
                const isOpen = source === 'cloud' && p.id === openId;
                return (
                  <li key={p.id} className={isOpen ? 'is-open' : undefined}>
                    <span className="project-list-name">
                      {p.name}
                      <span className="project-list-meta">
                        {ROLE_TEXT[p.role]}
                        {p.lockedBy && ` · in Bearbeitung von ${p.lockedBy}`}
                      </span>
                    </span>
                    <span className="project-list-date">{formatDateTime(p.updatedAt)}</span>
                    {isOpen ? (
                      <span className="project-list-badge">geöffnet</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void run(() => cloud.open(p.id), true, 'Projekt konnte nicht geöffnet werden')}
                      >
                        Öffnen
                      </button>
                    )}
                    {p.role === 'owner' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm(`Cloud-Projekt „${p.name}“ für alle Mitglieder endgültig löschen?`)) return;
                          void run(() => cloud.deleteProject(p.id), false, 'Projekt konnte nicht gelöscht werden');
                        }}
                      >
                        Löschen
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm(`Projekt „${p.name}“ verlassen?`)) return;
                          void run(() => cloud.leaveProject(p.id), false, 'Projekt konnte nicht verlassen werden');
                        }}
                      >
                        Verlassen
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section aria-label="Projekte in diesem Browser">
        <h3>Projekte in diesem Browser</h3>
        <form className="new-project" onSubmit={createLocal}>
          <input
            aria-label="Name des neuen Projekts"
            placeholder={DEFAULT_PROJECT_NAME}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button type="submit" disabled={busy}>
            Neues Projekt
          </button>
        </form>

        <ul className="project-list">
          {localProjects.map((p) => {
            const isOpen = source === 'local' && p.id === openId;
            return (
              <li key={p.id} className={isOpen ? 'is-open' : undefined}>
                <span className="project-list-name">{p.name}</span>
                <span className="project-list-date">{formatDateTime(p.updatedAt)}</span>
                {isOpen ? (
                  <span className="project-list-badge">geöffnet</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => session.openProject(p.id), true, 'Projekt konnte nicht geöffnet werden')}
                  >
                    Öffnen
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => removeLocal(p.id, p.name)}>
                  Löschen
                </button>
                {cloud && signedIn && (
                  <button
                    type="button"
                    disabled={busy}
                    title="Kopie in die Cloud legen (du wirst Eigentümer); die lokale Fassung bleibt erhalten"
                    onClick={() =>
                      void run(
                        async () => {
                          await cloud.uploadLocal(p.id);
                          showNotice({ kind: 'info', text: `„${p.name}“ liegt jetzt in der Cloud.` });
                        },
                        true,
                        'Projekt konnte nicht hochgeladen werden',
                      )
                    }
                  >
                    In die Cloud übernehmen
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <InfoHint>
        Projekte in diesem Browser sind nur hier gespeichert. Mit „Als Datei sichern“ legst du eine Sicherung an.
        {cloud && !signedIn && (
          <>
            {' '}
            Für Cloud-Projekte und gemeinsames Arbeiten{' '}
            <button type="button" className="link" onClick={onSignIn}>
              anmelden
            </button>
            .
          </>
        )}
      </InfoHint>
    </Dialog>
  );
}
