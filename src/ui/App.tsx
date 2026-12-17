import { useEffect } from 'react';
import { MapView } from '../map/MapView';
import type { CloudSession } from '../store/cloud';
import { useProjectStore } from '../store/projectStore';
import { useSessionStore, type Session } from '../store/session';
import { CloudBar } from './CloudBar';
import { StandEditor } from '../editor/StandEditor';
import { FieldView } from '../field/FieldView';
import { useRoute } from '../store/route';
import { Header } from './Header';
import { ReportsView } from './ReportsView';
import { clearNotice, useNotice } from './notices';
import { LeftSidebar, RightSidebar } from './Sidebars';
import { Rail } from './Rail';

export function App({ session, cloud }: { session: Session; cloud: CloudSession | null }) {
  const ready = useSessionStore((s) => s.ready);
  const fatalError = useSessionStore((s) => s.fatalError);
  const standId = useRoute((s) => s.standId);
  const reports = useRoute((s) => s.reports);
  const field = useRoute((s) => s.field);
  useUndoShortcuts();

  if (fatalError) return <div className="loading" role="alert">{fatalError}</div>;
  if (!ready) return <div className="loading">Projekt wird geladen …</div>;

  if (field) {
    return (
      <div className="app app--field">
        <NoticeBar />
        <FieldView cloud={cloud} />
      </div>
    );
  }

  return (
    <div className="app">
      <Rail />
      <div className="app__main">
        <Header session={session} cloud={cloud} />
        {cloud && <CloudBar cloud={cloud} />}
        <NoticeBar />
        <div className="app__body">
          {standId ? (
            <StandEditor standId={standId} />
          ) : reports ? (
            <ReportsView />
          ) : (
            <>
              <LeftSidebar />
              <main className="main">
                <MapView />
              </main>
              <RightSidebar />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function NoticeBar() {
  const notice = useNotice((s) => s.notice);
  if (!notice) return null;
  return (
    <div className={`notice-slot notice notice--${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      <span>{notice.text}</span>
      <button type="button" onClick={clearNotice} aria-label="Hinweis schließen">
        ✕
      </button>
    </div>
  );
}

/** Strg+Z undo, Strg+Y / Strg+Shift+Z redo. Text fields keep their native undo. */
function useUndoShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      const key = e.key.toLowerCase();
      const store = useProjectStore.getState();
      if (key === 'z' && !e.shiftKey) store.undo();
      else if (key === 'y' || (key === 'z' && e.shiftKey)) store.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
