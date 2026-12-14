import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { projectFileName, serializeProject } from '../io/projectFile';
import { renameProject } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { useSessionStore, type SaveStatus, type Session } from '../store/session';
import { downloadText } from './download';
import { projectErrorText, showNotice } from './notices';
import { ProjectsDialog } from './ProjectsDialog';

const SAVE_STATUS_TEXT: Record<SaveStatus, string> = {
  saved: 'Lokal gespeichert',
  pending: 'Ungespeicherte Änderungen …',
  saving: 'Speichert …',
  error: 'Speichern fehlgeschlagen',
};

export function Header({ session }: { session: Session }) {
  const project = useProjectStore((s) => s.project);
  const lastUndo = useProjectStore((s) => s.history.past.at(-1));
  const nextRedo = useProjectStore((s) => s.history.future[0]);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const saveStatus = useSessionStore((s) => s.saveStatus);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  if (!project) return null;

  const saveFile = () => downloadText(projectFileName(project), serializeProject(project));

  const loadFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const imported = await session.importFile(await file.text());
      showNotice({ kind: 'info', text: `„${imported.name}“ wurde aus der Datei geladen.` });
    } catch (err) {
      console.error(err);
      showNotice({ kind: 'error', text: `Datei konnte nicht geladen werden: ${projectErrorText(err)}` });
    }
  };

  return (
    <header className="header">
      <span className="app-title">Geländeplaner</span>
      <ProjectNameInput key={`${project.id}:${project.name}`} name={project.name} />
      <button type="button" onClick={() => setProjectsOpen(true)}>
        Projekte …
      </button>

      <div className="header-group">
        <button
          type="button"
          onClick={undo}
          disabled={!lastUndo}
          title={lastUndo ? `Rückgängig: ${lastUndo.label} (Strg+Z)` : 'Nichts rückgängig zu machen'}
        >
          ↶ Rückgängig
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={!nextRedo}
          title={nextRedo ? `Wiederholen: ${nextRedo.label} (Strg+Y)` : 'Nichts zu wiederholen'}
        >
          ↷ Wiederholen
        </button>
      </div>

      <div className="header-group">
        <button type="button" onClick={saveFile} title="Projekt als .festplan.json herunterladen">
          Als Datei sichern
        </button>
        <button type="button" onClick={() => fileInput.current?.click()} title="Projekt aus .festplan.json anlegen">
          Aus Datei laden
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          data-testid="file-input"
          onChange={(e) => void loadFile(e)}
        />
      </div>

      <span className={`save-status save-status--${saveStatus}`} data-testid="save-status">
        {SAVE_STATUS_TEXT[saveStatus]}
      </span>

      {projectsOpen && (
        <ProjectsDialog session={session} onClose={() => setProjectsOpen(false)} />
      )}
    </header>
  );
}

/** Edits the name locally; commits one undo step on Enter or blur, Esc resets. */
function ProjectNameInput({ name }: { name: string }) {
  const [value, setValue] = useState(name);
  const commit = () => {
    if (value.trim() === '') setValue(name);
    else if (value !== name) renameProject(value);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') {
      setValue(name);
      requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
    }
  };
  return (
    <input
      className="project-name"
      aria-label="Projektname"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}
