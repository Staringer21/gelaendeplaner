import { produce } from 'immer';
import { useEffect, useState, type FormEvent } from 'react';
import { footprintsUsingEntry, SIZE_LIMITS, validateEntry, type EntryProblem } from '../domain/catalog/footprints';
import type { FootprintCatalogEntry } from '../domain/types';
import { overlapPairs } from '../domain/validation';
import { addFootprintEntry, deleteFootprintEntry, updateFootprintEntry } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { formatDecimal, footprintName, parseDecimal } from './names';

const PROBLEM_TEXT: Record<EntryProblem, string> = {
  name: 'Bitte einen Namen eingeben.',
  width: `Breite zwischen ${formatDecimal(SIZE_LIMITS.min)} und ${SIZE_LIMITS.max} m angeben.`,
  depth: `Tiefe zwischen ${formatDecimal(SIZE_LIMITS.min)} und ${SIZE_LIMITS.max} m angeben.`,
  color: 'Bitte eine Farbe wählen.',
};

/** Create (entry undefined) or edit an own tent/pitch catalog entry. */
export function EntryDialog({ entry, onClose }: { entry?: FootprintCatalogEntry; onClose: () => void }) {
  const project = useProjectStore((s) => s.project)!;
  const [name, setName] = useState(entry?.name ?? '');
  const [kind, setKind] = useState<'tent' | 'pitch'>(entry?.kind ?? 'tent');
  const [width, setWidth] = useState(entry ? formatDecimal(entry.width) : '3');
  const [depth, setDepth] = useState(entry ? formatDecimal(entry.depth) : '3');
  const [color, setColor] = useState(entry?.color ?? '#9c89b8');
  const [foodTruck, setFoodTruck] = useState(!!entry?.foodTruck);
  const [problems, setProblems] = useState<EntryProblem[]>([]);
  /** Objects that would newly overlap; set when the user must confirm. */
  const [newOverlaps, setNewOverlaps] = useState<string[] | null>(null);

  const usedBy = entry ? footprintsUsingEntry(project, entry.id).length : 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const draft = () => ({
    name: name.trim(),
    kind,
    width: parseDecimal(width),
    depth: parseDecimal(depth),
    color,
    ...(kind === 'pitch' && foodTruck ? { foodTruck: true } : {}),
  });

  const save = (confirmed: boolean) => {
    const d = draft();
    const found = validateEntry(d);
    setProblems(found);
    if (found.length) return;
    if (!entry) {
      addFootprintEntry(d);
      onClose();
      return;
    }
    if (!confirmed && usedBy > 0 && (d.width !== entry.width || d.depth !== entry.depth)) {
      // Which objects would overlap with the new size that did not before?
      const before = new Set(overlapPairs(project).map((p) => p.join('|')));
      const after = produce(project, (p) => {
        const e = p.catalogs.footprints.find((x) => x.id === entry.id);
        if (e) Object.assign(e, { width: d.width, depth: d.depth });
      });
      const added = overlapPairs(after).filter((p) => !before.has(p.join('|')));
      if (added.length) {
        const names = [...new Set(added.flat())].map((id) => footprintName(project, project.footprints.find((f) => f.id === id)!));
        setNewOverlaps(names);
        return;
      }
    }
    updateFootprintEntry(entry.id, d);
    onClose();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(false);
  };

  const remove = () => {
    if (entry && window.confirm(`Katalogeintrag „${entry.name}“ löschen?`)) {
      deleteFootprintEntry(entry.id);
      onClose();
    }
  };

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="entry-title">
        <div className="dialog-head">
          <h2 id="entry-title">{entry ? 'Katalogeintrag bearbeiten' : 'Neuer Katalogeintrag'}</h2>
          <button type="button" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </div>

        {newOverlaps ? (
          <div className="confirm">
            <p>Mit den neuen Maßen würden sich diese Objekte überlappen:</p>
            <ul>
              {newOverlaps.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <div className="dialog-actions">
              <button type="button" onClick={() => setNewOverlaps(null)}>
                Zurück
              </button>
              <button type="button" className="primary" onClick={() => save(true)}>
                Trotzdem speichern
              </button>
            </div>
          </div>
        ) : (
          <form className="form" onSubmit={submit}>
            <label>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
            <label>
              Art
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'tent' | 'pitch')}
                disabled={usedBy > 0}
                title={usedBy > 0 ? 'Die Art lässt sich nicht ändern, solange der Eintrag verwendet wird.' : undefined}
              >
                <option value="tent">Zelt</option>
                <option value="pitch">Stellplatz</option>
              </select>
            </label>
            <div className="form-row">
              <label>
                Breite (m)
                <input inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} />
              </label>
              <label>
                Tiefe (m)
                <input inputMode="decimal" value={depth} onChange={(e) => setDepth(e.target.value)} />
              </label>
              {kind === 'pitch' && (
                <label>
                  Farbe
                  <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
                </label>
              )}
            </div>
            {kind === 'pitch' && (
              <label className="checkbox">
                <input type="checkbox" checked={foodTruck} onChange={(e) => setFoodTruck(e.target.checked)} />
                Foodtruck (bringt einen Verbraucher mit CEE 16 A mit)
              </label>
            )}
            {problems.length > 0 && (
              <ul className="form-errors" role="alert">
                {problems.map((p) => (
                  <li key={p}>{PROBLEM_TEXT[p]}</li>
                ))}
              </ul>
            )}
            {usedBy > 0 && <p className="hint">Wird von {usedBy} Objekt(en) im Plan verwendet.</p>}
            <div className="dialog-actions">
              {entry && (
                <button
                  type="button"
                  onClick={remove}
                  disabled={usedBy > 0}
                  title={usedBy > 0 ? 'Nur unbenutzte Einträge lassen sich löschen.' : undefined}
                >
                  Löschen
                </button>
              )}
              <span className="spacer" />
              <button type="button" onClick={onClose}>
                Abbrechen
              </button>
              <button type="submit" className="primary">
                Speichern
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
