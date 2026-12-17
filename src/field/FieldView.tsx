import { useEffect, useMemo, useRef, useState } from 'react';
import { planExtent } from '../domain/planExtent';
import { searchPlan, type SearchHit } from '../domain/search';
import { MapView } from '../map/MapView';
import { currentMap, fitPoints } from '../map/mapBridge';
import { aerialTileUrls, preloadTiles, TILE_MB } from '../map/tilePreload';
import { useTools } from '../map/tools/toolStore';
import { useCloud, type CloudSession } from '../store/cloud';
import { useProjectStore } from '../store/projectStore';
import { closeField } from '../store/route';
import { useSelection } from '../store/selection';
import { useSessionStore } from '../store/session';
import { offlineTime } from '../ui/CloudBar';
import { Dialog } from '../ui/Dialog';
import { LayerSwitcher } from '../ui/LayerSwitcher';
import { locate } from '../ui/locate';
import { backendErrorText, showNotice } from '../ui/notices';
import { PropertiesPanel } from '../ui/PropertiesPanel';
import { accuracyText, COARSE_ACCURACY, setFollowing, startLocation, stopLocation, useLocation } from './geolocation';

/**
 * On-site view for the tablet (PLAN, "Tablet-Ansicht mit Live-Standort"): the plan with the own
 * position, search and details by tapping. View-only by default; small corrections (moving,
 * properties) once editing is switched on.
 */
export function FieldView({ cloud }: { cloud: CloudSession | null }) {
  const project = useProjectStore((s) => s.project)!;
  const readOnly = useProjectStore((s) => s.readOnly);
  const targets = useSelection((s) => s.targets);
  const [layersOpen, setLayersOpen] = useState(false);
  const [tilesOpen, setTilesOpen] = useState(false);

  useEffect(() => {
    useTools.getState().select();
    // Fingers move things easily: local projects open view-only here.
    if (useSessionStore.getState().source === 'local') useProjectStore.getState().setReadOnly(true);
    startLocation();
    return () => {
      stopLocation();
      if (useSessionStore.getState().source === 'local') useProjectStore.getState().setReadOnly(false);
    };
  }, []);

  return (
    <main className="main field-main">
      <div className="field-bar">
        <strong className="field-title" title={project.name}>
          {project.name}
        </strong>
        <FieldSearch />
        <LocationButtons />
        <button type="button" aria-pressed={layersOpen} className={layersOpen ? 'active' : undefined} onClick={() => setLayersOpen(!layersOpen)}>
          Ebenen
        </button>
        <button type="button" onClick={() => setTilesOpen(true)} title="Luftbild des Geländes für schlechtes Netz vorab laden">
          Luftbild offline …
        </button>
        <EditControl cloud={cloud} />
        <button type="button" className="primary" onClick={closeField}>
          Volle Ansicht
        </button>
      </div>
      <div className="field-body">
        <MapView variant="field" />
        {layersOpen && (
          <div className="field-popover" aria-label="Ebenen">
            <LayerSwitcher />
          </div>
        )}
        <LocationStatus />
        {targets.length > 0 && (
          <aside className="field-panel" aria-label="Details">
            <div className="field-panel-head">
              <button type="button" onClick={() => useSelection.getState().set([])}>
                Schließen
              </button>
            </div>
            <fieldset className="read-only-guard" disabled={readOnly}>
              <PropertiesPanel />
            </fieldset>
          </aside>
        )}
      </div>
      {tilesOpen && <OfflineTilesDialog onClose={() => setTilesOpen(false)} />}
    </main>
  );
}

function FieldSearch() {
  const project = useProjectStore((s) => s.project)!;
  const [query, setQuery] = useState('');
  const hits = useMemo(() => searchPlan(project, query), [project, query]);
  const input = useRef<HTMLInputElement>(null);

  const choose = (hit: SearchHit) => {
    const found = locate(project, hit.ref);
    setQuery('');
    input.current?.blur();
    if (!found) return;
    setFollowing(false);
    useSelection.getState().set([found.target]);
    // Keep the hit clear of the details panel on the right.
    const panel = Math.min(400, window.innerWidth / 2);
    fitPoints(found.points, [80, panel + 40, 80, 80]);
  };

  return (
    <div className="field-search">
      <input
        ref={input}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) choose(hits[0]);
          if (e.key === 'Escape') setQuery('');
        }}
        placeholder="Stand, Verbraucher, Steckdose …"
        aria-label="Im Plan suchen"
        enterKeyHint="search"
      />
      {query.trim() && (
        <ul className="field-hits" aria-label="Treffer">
          {hits.length === 0 && <li className="muted">Keine Treffer.</li>}
          {hits.map((h) => (
            <li key={`${h.ref.type}:${h.ref.id}`}>
              <button type="button" onClick={() => choose(h)}>
                <span>{h.label}</span>
                <span className="muted">{h.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LocationButtons() {
  const status = useLocation((s) => s.status);
  const following = useLocation((s) => s.following);
  const hasPosition = useLocation((s) => !!s.position);
  const on = status !== 'off';
  return (
    <>
      <button
        type="button"
        aria-pressed={on}
        className={on ? 'active' : undefined}
        onClick={() => (on ? stopLocation() : startLocation())}
        title="Eigenen Standort auf dem Plan zeigen"
      >
        Mein Standort
      </button>
      <button
        type="button"
        aria-pressed={following}
        className={following ? 'active' : undefined}
        disabled={!hasPosition}
        onClick={() => setFollowing(!following)}
        title="Karte folgt dem Standort, bis sie von Hand verschoben wird"
      >
        Mir folgen
      </button>
    </>
  );
}

function LocationStatus() {
  const status = useLocation((s) => s.status);
  const accuracy = useLocation((s) => s.accuracy);
  let text: string | null = null;
  let warn = false;
  if (status === 'waiting') text = 'Standort wird gesucht …';
  else if (status === 'ok' && accuracy !== null) {
    warn = accuracy > COARSE_ACCURACY;
    text = `Standort ${accuracyText(accuracy)}${warn ? ' – ungenau (ohne GPS?)' : ''}`;
  } else if (status === 'denied') {
    text = 'Standort nicht freigegeben. Bitte in den Einstellungen des Browsers erlauben.';
    warn = true;
  } else if (status === 'unavailable') {
    text = 'Kein Standort verfügbar (kein GPS-Signal?).';
    warn = true;
  } else if (status === 'unsupported') {
    text = 'Dieses Gerät liefert keinen Standort.';
    warn = true;
  }
  if (!text) return null;
  return (
    <div className={`field-location${warn ? ' field-location--warn' : ''}`} data-testid="location-status" role="status">
      {text}
    </div>
  );
}

const lockText = (r: { reason: string; holder?: string }) =>
  r.reason === 'locked'
    ? `${r.holder} bearbeitet das Projekt gerade.`
    : r.reason === 'offline'
      ? 'Ohne Verbindung zum Server kann nicht bearbeitet werden.'
      : 'Du darfst dieses Projekt nicht bearbeiten.';

/** Cloud: start/stop editing with the lock. Local: switch corrections on and off. */
function EditControl({ cloud }: { cloud: CloudSession | null }) {
  const source = useSessionStore((s) => s.source);
  const readOnly = useProjectStore((s) => s.readOnly);
  const current = useCloud((s) => s.current);
  const user = useCloud((s) => s.user);
  const [busy, setBusy] = useState(false);

  if (source === 'local') {
    return (
      <button
        type="button"
        aria-pressed={!readOnly}
        className={!readOnly ? 'active' : undefined}
        onClick={() => useProjectStore.getState().setReadOnly(!readOnly)}
        title="Objekte verschieben und Eigenschaften ändern"
      >
        {readOnly ? 'Korrigieren' : 'Korrigieren beenden'}
      </button>
    );
  }
  if (!cloud || !current) return null;
  if (current.offline) return <span className="field-note">Offline · Stand vom {offlineTime(current.offline.savedAt)}</span>;
  if (current.role === 'viewer') return <span className="field-note">Nur ansehen</span>;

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

  if (current.mode === 'edit') {
    return (
      <button type="button" className="active" disabled={busy} onClick={() => void run(() => cloud.stopEditing())}>
        Bearbeiten beenden
      </button>
    );
  }
  const holder = current.lock && current.lock.userId !== user?.id ? current.lock.email : null;
  if (holder) return <span className="field-note">{holder} bearbeitet</span>;
  const start = async () => {
    const r = await cloud.startEditing();
    if (!r.ok) showNotice({ kind: 'error', text: lockText(r) });
  };
  return (
    <button type="button" disabled={busy} onClick={() => void run(start)}>
      Bearbeiten starten
    </button>
  );
}

/** Area around the plan whose aerial tiles are loaded for offline use (metres). */
const OFFLINE_MARGIN = 50;

function OfflineTilesDialog({ onClose }: { onClose: () => void }) {
  const project = useProjectStore((s) => s.project)!;
  const urls = useMemo(() => {
    const map = currentMap();
    return map ? aerialTileUrls(map, planExtent(project, OFFLINE_MARGIN)) : [];
  }, [project]);
  const [progress, setProgress] = useState<{ done: number; failed: number } | null>(null);
  const [finished, setFinished] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    abort.current = new AbortController();
    setProgress({ done: 0, failed: 0 });
    const result = await preloadTiles(urls, (done, failed) => setProgress({ done, failed }), abort.current.signal);
    setProgress(result);
    setFinished(true);
  };

  const mb = Math.max(1, Math.round(urls.length * TILE_MB));
  return (
    <Dialog title="Luftbild offline" onClose={onClose}>
      <p>
        Lädt das Luftbild des Geländes (Plan mit {OFFLINE_MARGIN} m Rand) in allen Zoomstufen in den Speicher dieses
        Geräts: {urls.length} Kacheln, etwa {mb} MB. Danach ist es auch bei schlechtem Netz sofort da.
      </p>
      {!navigator.onLine && <p className="hint">Gerade keine Verbindung: Laden geht nur mit Netz.</p>}
      {progress && (
        <p data-testid="tile-progress" role="status">
          {finished
            ? `Fertig: ${progress.done - progress.failed} von ${urls.length} Kacheln gespeichert${progress.failed ? `, ${progress.failed} fehlgeschlagen` : ''}.`
            : `${progress.done} von ${urls.length} Kacheln …`}
        </p>
      )}
      <div className="props-actions">
        {!progress && (
          <button type="button" className="primary" disabled={urls.length === 0 || !navigator.onLine} onClick={() => void start()}>
            Laden
          </button>
        )}
        <button type="button" onClick={onClose}>
          {progress && !finished ? 'Abbrechen' : 'Schließen'}
        </button>
      </div>
    </Dialog>
  );
}
