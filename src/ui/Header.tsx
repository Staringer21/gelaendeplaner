import { ChevronDown, Redo2, Undo2, User } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { projectFileName, serializeProject } from '../io/projectFile';
import { useCloud, type CloudSession } from '../store/cloud';
import { renameProject } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { closeReports, openReports, useRoute } from '../store/route';
import { useSessionStore, type SaveStatus, type Session } from '../store/session';
import { AccountDialog } from './AccountDialog';
import { downloadText } from './download';
import { ICON } from './libraryStore';
import { Menu } from './Menu';
import { projectErrorText, showNotice } from './notices';
import { ProjectsDialog } from './ProjectsDialog';

const SAVE_STATUS_TEXT: Record<SaveStatus, string> = {
  saved: 'Lokal gespeichert',
  pending: 'Ungespeicherte Änderungen …',
  saving: 'Speichert …',
  error: 'Speichern fehlgeschlagen',
};

const CLOUD_SAVE_STATUS_TEXT: Record<SaveStatus, string> = {
  saved: 'In der Cloud gespeichert',
  pending: 'Ungespeicherte Änderungen …',
  saving: 'Speichert …',
  error: 'Speichern fehlgeschlagen',
};

export function Header({ session, cloud }: { session: Session; cloud: CloudSession | null }) {
  const project = useProjectStore((s) => s.project);
  const lastUndo = useProjectStore((s) => s.history.past.at(-1));
  const nextRedo = useProjectStore((s) => s.history.future[0]);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const readOnly = useProjectStore((s) => s.readOnly);
  const localStatus = useSessionStore((s) => s.saveStatus);
  const source = useSessionStore((s) => s.source);
  const current = useCloud((s) => s.current);
  const user = useCloud((s) => s.user);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const reportsOpen = useRoute((s) => s.reports);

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

  const signedIn = !!user;

  return (
    <header className="header">
      <div className="header__project">
        <span className="header__app">Geländeplaner</span>
        <ProjectNameInput key={`${project.id}:${project.name}`} name={project.name} disabled={readOnly} />
      </div>
      <button
        type="button"
        className="btn btn--ghost btn--icon"
        onClick={() => setProjectsOpen(true)}
        aria-label="Projekte"
        title="Projekte: öffnen, anlegen, löschen"
      >
        <ChevronDown {...ICON} />
      </button>
      <span className="header__divider" aria-hidden="true" />
      <button
        type="button"
        className="btn btn--ghost btn--icon"
        onClick={undo}
        disabled={!lastUndo || readOnly}
        aria-label="Rückgängig"
        title={lastUndo ? `Rückgängig: ${lastUndo.label} (Strg+Z)` : 'Nichts rückgängig zu machen'}
      >
        <Undo2 {...ICON} />
      </button>
      <button
        type="button"
        className="btn btn--ghost btn--icon"
        onClick={redo}
        disabled={!nextRedo || readOnly}
        aria-label="Wiederholen"
        title={nextRedo ? `Wiederholen: ${nextRedo.label} (Strg+Y)` : 'Nichts zu wiederholen'}
      >
        <Redo2 {...ICON} />
      </button>

      <span className="spacer" />

      {source === 'cloud' && current ? (
        <span className={`save-status save-status--${current.saveStatus}`} data-testid="save-status">
          {current.mode === 'edit' ? CLOUD_SAVE_STATUS_TEXT[current.saveStatus] : 'Nur ansehen'}
        </span>
      ) : (
        <span className={`save-status save-status--${localStatus}`} data-testid="save-status">
          {SAVE_STATUS_TEXT[localStatus]}
        </span>
      )}

      <Menu
        label="Datei"
        title="Projekt als Datei sichern oder aus Datei laden"
        items={[
          { label: 'Als Datei sichern', title: 'Projekt als .festplan.json herunterladen', onSelect: saveFile },
          { label: 'Aus Datei laden', title: 'Projekt aus .festplan.json anlegen', onSelect: () => fileInput.current?.click() },
        ]}
      />
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        data-testid="file-input"
        onChange={(e) => void loadFile(e)}
      />
      <button
        type="button"
        className="btn"
        aria-pressed={reportsOpen}
        onClick={() => (reportsOpen ? closeReports() : openReports())}
        title="Listen, CSV und Export für QGIS"
      >
        Auswertungen
      </button>

      {cloud && (
        <button
          type="button"
          className={`btn account-button${signedIn ? ' btn--ghost' : ' btn--primary'}`}
          onClick={() => setAccountOpen(true)}
          data-testid="account-button"
          title={signedIn ? `Angemeldet als ${user.email}` : 'Anmelden für Cloud-Projekte'}
        >
          {signedIn && <User {...ICON} />}
          {signedIn ? user.email : 'Anmelden'}
        </button>
      )}

      {projectsOpen && (
        <ProjectsDialog
          session={session}
          cloud={cloud}
          onClose={() => setProjectsOpen(false)}
          onSignIn={() => {
            setProjectsOpen(false);
            setAccountOpen(true);
          }}
        />
      )}
      {accountOpen && cloud && <AccountDialog cloud={cloud} onClose={() => setAccountOpen(false)} />}
    </header>
  );
}

/** Edits the name locally; commits one undo step on Enter or blur, Esc resets. */
function ProjectNameInput({ name, disabled }: { name: string; disabled: boolean }) {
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
      disabled={disabled}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}
