import { useState, type FormEvent } from 'react';
import { itemsUsingEntry, validateItemEntry, type ItemEntryDraft, type ItemEntryProblem } from '../domain/items/catalog';
import type { CeeRating, ItemCatalogEntry } from '../domain/types';
import { addItemEntry, deleteItemEntry, updateItemEntry } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { Dialog } from '../ui/Dialog';
import { formatDecimal, parseDecimal } from '../ui/names';

const PROBLEM_TEXT: Record<ItemEntryProblem, string> = {
  name: 'Bitte einen Namen eingeben.',
  width: 'Breite zwischen 0,1 und 200 m.',
  depth: 'Tiefe zwischen 0,1 und 200 m.',
  demand: 'Leistung zwischen 0 und 500 kW.',
};

/** Create (entry undefined) or edit an own item entry. */
export function ItemEntryDialog({ entry, onClose }: { entry?: ItemCatalogEntry; onClose: () => void }) {
  const project = useProjectStore((s) => s.project)!;
  const [name, setName] = useState(entry?.name ?? '');
  const [width, setWidth] = useState(entry ? formatDecimal(entry.width) : '1');
  const [depth, setDepth] = useState(entry ? formatDecimal(entry.depth) : '1');
  const [consumer, setConsumer] = useState(!!entry?.consumer);
  const [demand, setDemand] = useState(entry?.consumer ? formatDecimal(entry.consumer.demandKw) : '1');
  const [plug, setPlug] = useState<CeeRating>(entry?.consumer?.plug ?? 16);
  const [problems, setProblems] = useState<ItemEntryProblem[]>([]);
  const usedBy = entry ? itemsUsingEntry(project, entry.id).length : 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const draft: ItemEntryDraft = {
      name,
      width: parseDecimal(width),
      depth: parseDecimal(depth),
      ...(consumer ? { consumer: { demandKw: parseDecimal(demand), plug } } : {}),
    };
    const found = validateItemEntry(draft);
    setProblems(found);
    if (found.length) return;
    if (entry) updateItemEntry(entry.id, draft);
    else addItemEntry(draft);
    onClose();
  };

  const remove = () => {
    if (entry && window.confirm(`Katalogeintrag „${entry.name}“ löschen?`)) {
      deleteItemEntry(entry.id);
      onClose();
    }
  };

  return (
    <Dialog title={entry ? 'Item bearbeiten' : 'Neues Item'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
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
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={consumer} onChange={(e) => setConsumer(e.target.checked)} />
          Ist ein Strom-Verbraucher
        </label>
        {consumer && (
          <div className="form-row">
            <label>
              Leistung (kW)
              <input inputMode="decimal" value={demand} onChange={(e) => setDemand(e.target.value)} />
            </label>
            <label>
              Stecker
              <select value={plug} onChange={(e) => setPlug(Number(e.target.value) as CeeRating)}>
                <option value={16}>CEE 16 A</option>
                <option value={32}>CEE 32 A</option>
              </select>
            </label>
          </div>
        )}
        {problems.length > 0 && (
          <ul className="form-errors" role="alert">
            {problems.map((p) => (
              <li key={p}>{PROBLEM_TEXT[p]}</li>
            ))}
          </ul>
        )}
        {usedBy > 0 && <p className="hint">Wird von {usedBy} Item(s) im Plan verwendet.</p>}
        <div className="dialog-actions">
          {entry && (
            <button type="button" onClick={remove} disabled={usedBy > 0} title={usedBy > 0 ? 'Wird noch verwendet' : undefined}>
              Löschen
            </button>
          )}
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="primary">
            Speichern
          </button>
        </div>
      </form>
    </Dialog>
  );
}
