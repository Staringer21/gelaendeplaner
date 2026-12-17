import { produce } from 'immer';
import { useEffect, useState, type FormEvent } from 'react';
import { footprintsUsingEntry, SIZE_LIMITS, STAGE_COLOR, validateEntry, type EntryProblem } from '../domain/catalog/footprints';
import type { CeeRating, ConsumerTemplate, FootprintCatalogEntry, Medium } from '../domain/types';
import { overlapPairs } from '../domain/validation';
import { addFootprintEntry, deleteFootprintEntry, updateFootprintEntry } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { formatDecimal, footprintName, KIND_LABEL, parseDecimal } from './names';

const PROBLEM_TEXT: Record<EntryProblem, string> = {
  name: 'Bitte einen Namen eingeben.',
  width: `Breite zwischen ${formatDecimal(SIZE_LIMITS.min)} und ${SIZE_LIMITS.max} m angeben.`,
  depth: `Tiefe zwischen ${formatDecimal(SIZE_LIMITS.min)} und ${SIZE_LIMITS.max} m angeben.`,
  color: 'Bitte eine Farbe wählen.',
  consumers: 'Jeder Verbraucher braucht einen Namen; Leistung zwischen 0 und 1000 kW.',
};

type Kind = FootprintCatalogEntry['kind'];

/** Consumer template as edited in the form (numbers as typed text). */
interface ConsumerRow {
  name: string;
  medium: Medium;
  kw: string;
  plug: '' | '16' | '32';
}

const toRow = (c: ConsumerTemplate): ConsumerRow => ({
  name: c.name,
  medium: c.medium,
  kw: c.demandKw !== undefined ? formatDecimal(c.demandKw) : '',
  plug: c.plug ? (String(c.plug) as '16' | '32') : '',
});

function toTemplate(r: ConsumerRow): ConsumerTemplate {
  if (r.medium === 'water') return { name: r.name.trim(), medium: 'water' };
  const kw = r.kw.trim() === '' ? undefined : parseDecimal(r.kw);
  return {
    name: r.name.trim(),
    medium: 'power',
    ...(kw !== undefined ? { demandKw: kw } : {}),
    ...(r.plug ? { plug: Number(r.plug) as CeeRating } : {}),
  };
}

/** Create (entry undefined) or edit an own catalog entry of one of the given kinds. */
export function EntryDialog({ entry, kinds, onClose }: { entry?: FootprintCatalogEntry; kinds: readonly Kind[]; onClose: () => void }) {
  const project = useProjectStore((s) => s.project)!;
  const [name, setName] = useState(entry?.name ?? '');
  const [kind, setKind] = useState<Kind>(entry?.kind ?? kinds[0]!);
  const [width, setWidth] = useState(entry ? formatDecimal(entry.width) : '3');
  const [depth, setDepth] = useState(entry ? formatDecimal(entry.depth) : '3');
  const [color, setColor] = useState(entry?.color ?? (kind === 'stage' ? STAGE_COLOR : '#9c89b8'));
  const [foodTruck, setFoodTruck] = useState(!!entry?.foodTruck);
  const [arrow, setArrow] = useState(entry?.symbol === 'arrow');
  const [consumers, setConsumers] = useState<ConsumerRow[]>(entry?.consumers?.map(toRow) ?? []);
  const withConsumers = kind === 'stage' || kind === 'special';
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
    ...(withConsumers && consumers.length ? { consumers: consumers.map(toTemplate) } : {}),
    ...(kind === 'special' && arrow ? { symbol: 'arrow' as const } : {}),
  });

  const setRow = (i: number, patch: Partial<ConsumerRow>) =>
    setConsumers((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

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
                onChange={(e) => setKind(e.target.value as Kind)}
                disabled={usedBy > 0 || kinds.length < 2}
                title={usedBy > 0 ? 'Die Art lässt sich nicht ändern, solange der Eintrag verwendet wird.' : undefined}
              >
                {(kinds.includes(kind) ? kinds : [kind, ...kinds]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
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
              {kind !== 'tent' && (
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
            {kind === 'special' && (
              <label className="checkbox">
                <input type="checkbox" checked={arrow} onChange={(e) => setArrow(e.target.checked)} />
                Durchgangsrichtung als Pfeil zeigen (z. B. Eingangsschleuse)
              </label>
            )}
            {withConsumers && (
              <fieldset className="consumer-templates">
                <legend>Verbraucher, die mit jedem Objekt angelegt werden</legend>
                {consumers.length === 0 && <p className="hint">Keine.</p>}
                {consumers.map((c, i) => (
                  <div key={i} className="consumer-row">
                    <input aria-label={`Name Verbraucher ${i + 1}`} placeholder="Name" value={c.name} onChange={(e) => setRow(i, { name: e.target.value })} />
                    <select aria-label={`Medium Verbraucher ${i + 1}`} value={c.medium} onChange={(e) => setRow(i, { medium: e.target.value as Medium })}>
                      <option value="power">Strom</option>
                      <option value="water">Wasser</option>
                    </select>
                    {c.medium === 'power' && (
                      <>
                        <input aria-label={`Leistung Verbraucher ${i + 1} in kW`} inputMode="decimal" placeholder="kW" value={c.kw} onChange={(e) => setRow(i, { kw: e.target.value })} />
                        <select aria-label={`Stecker Verbraucher ${i + 1}`} value={c.plug} onChange={(e) => setRow(i, { plug: e.target.value as ConsumerRow['plug'] })}>
                          <option value="">Stecker offen</option>
                          <option value="16">CEE 16 A</option>
                          <option value="32">CEE 32 A</option>
                        </select>
                      </>
                    )}
                    <button type="button" className="icon" aria-label={`Verbraucher ${i + 1} entfernen`} onClick={() => setConsumers((rows) => rows.filter((_, j) => j !== i))}>
                      ✕
                    </button>
                  </div>
                ))}
                <button type="button" onClick={() => setConsumers((rows) => [...rows, { name: '', medium: 'power', kw: '', plug: '16' }])}>
                  Verbraucher hinzufügen
                </button>
                <p className="hint">Schon gesetzte Objekte behalten ihre Verbraucher.</p>
              </fieldset>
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
