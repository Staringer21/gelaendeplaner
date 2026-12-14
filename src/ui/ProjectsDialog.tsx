import { useEffect, useState, type FormEvent } from 'react';
import { useProjectStore } from '../store/projectStore';
import { DEFAULT_PROJECT_NAME, useSessionStore, type Session } from '../store/session';
import { formatDateTime } from './format';
import { projectErrorText, showNotice } from './notices';

/** Local project list: create, open, delete. */
export function ProjectsDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const projects = useSessionStore((s) => s.localProjects);
  const openId = useProjectStore((s) => s.project?.id);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (action: () => Promise<unknown>, closeAfter: boolean) => {
    setBusy(true);
    try {
      await action();
      if (closeAfter) onClose();
    } catch (e) {
      console.error(e);
      showNotice({ kind: 'error', text: `Projekt konnte nicht geöffnet werden: ${projectErrorText(e)}` });
    } finally {
      setBusy(false);
    }
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(() => session.createProject(newName.trim() || DEFAULT_PROJECT_NAME), true);
  };

  const remove = (id: string, name: string) => {
    if (!window.confirm(`Projekt „${name}“ in diesem Browser endgültig löschen?`)) return;
    void run(() => session.deleteProject(id), false);
  };

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="projects-title">
        <div className="dialog-head">
          <h2 id="projects-title">Projekte in diesem Browser</h2>
          <button type="button" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </div>

        <form className="new-project" onSubmit={create}>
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
          {projects.map((p) => (
            <li key={p.id} className={p.id === openId ? 'is-open' : undefined}>
              <span className="project-list-name">{p.name}</span>
              <span className="project-list-date">{formatDateTime(p.updatedAt)}</span>
              {p.id === openId ? (
                <span className="project-list-badge">geöffnet</span>
              ) : (
                <button type="button" disabled={busy} onClick={() => void run(() => session.openProject(p.id), true)}>
                  Öffnen
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => remove(p.id, p.name)}>
                Löschen
              </button>
            </li>
          ))}
        </ul>
        <p className="hint">
          Projekte liegen bisher nur in diesem Browser. Mit „Als Datei sichern“ legst du eine Sicherung an.
        </p>
      </div>
    </div>
  );
}
