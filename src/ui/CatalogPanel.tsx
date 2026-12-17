import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { LOOSE_TENT_COLOR } from '../domain/stands/colors';
import { footprintEntries, isBuiltinEntryId } from '../domain/catalog/footprints';
import type { FootprintCatalogEntry } from '../domain/types';
import { CATALOG_FILE_EXTENSION, CatalogFileError, parseCatalog, serializeCatalog } from '../io/catalogFile';
import { ENTRY_DRAG_TYPE } from '../map/tools/types';
import { useTools } from '../map/tools/toolStore';
import { importFootprintEntries } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { downloadText } from './download';
import { EntryDialog } from './EntryDialog';
import { formatDecimal } from './names';
import { showNotice } from './notices';

const CATALOG_ERROR_TEXT: Record<CatalogFileError['reason'], string> = {
  'invalid-json': 'Die Datei ist keine gültige JSON-Datei.',
  'not-a-catalog': 'Die Datei ist keine Katalogdatei des Geländeplaners.',
  'newer-version': 'Die Katalogdatei stammt aus einer neueren Version der App.',
};

type Kind = FootprintCatalogEntry['kind'];

const GROUP_TITLE: Record<Kind, string> = {
  tent: 'Zelte',
  pitch: 'Stellplätze',
  stage: 'Bühnenflächen',
  special: 'Sonderbauten',
};

const GROUP_HINT: Partial<Record<Kind, string>> = {
  stage: 'Flächen fangen aneinander und lassen sich wie Zelte zu einer Bühne verbinden. Ihre Verbraucher entstehen an der Hinterkante.',
  special: 'Sonderbauten verbinden sich nie zu einem Stand. Ihre Verbraucher entstehen an der Hinterkante.',
};

/** Summary of the consumers an entry brings along, e.g. "Ton 11 kW · Licht 22 kW". */
function consumerSummary(e: FootprintCatalogEntry): string | null {
  if (!e.consumers?.length) return null;
  return e.consumers
    .map((c) => (c.medium === 'water' ? `${c.name} (Wasser)` : `${c.name}${c.demandKw !== undefined ? ` ${formatDecimal(c.demandKw)} kW` : ''}`))
    .join(' · ');
}

/** Catalog entries of some kinds: pick an entry to place it, drag it onto the map, manage own entries. */
export function CatalogPanel({ kinds }: { kinds: readonly Kind[] }) {
  const project = useProjectStore((s) => s.project)!;
  const activeEntry = useTools((s) => s.placeEntryId);
  const [editing, setEditing] = useState<FootprintCatalogEntry | 'new' | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const entries = footprintEntries(project);
  const own = project.catalogs.footprints.filter((e) => kinds.includes(e.kind));

  const pick = (id: string) => {
    if (activeEntry === id) useTools.getState().select();
    else useTools.getState().place(id);
  };

  const onDragStart = (e: DragEvent, id: string) => {
    e.dataTransfer.setData(ENTRY_DRAG_TYPE, id);
    e.dataTransfer.effectAllowed = 'copy';
    useTools.getState().place(id);
  };

  const exportOwn = () => downloadText(`eigene-eintraege${CATALOG_FILE_EXTENSION}`, serializeCatalog(own));

  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { footprints, skipped } = parseCatalog(await file.text());
      const added = importFootprintEntries(footprints);
      const extra = skipped ? `, ${skipped} ungültige übersprungen` : '';
      showNotice({ kind: 'info', text: `${added} Katalogeinträge importiert${extra}.` });
    } catch (err) {
      const text = err instanceof CatalogFileError ? CATALOG_ERROR_TEXT[err.reason] : 'Unerwarteter Fehler.';
      showNotice({ kind: 'error', text: `Katalog konnte nicht geladen werden: ${text}` });
    }
  };

  const group = (kind: Kind) => entries.filter((e) => e.kind === kind);

  return (
    <div className="catalog">
      {kinds.map((kind) => (
        <div key={kind}>
          <h4>{GROUP_TITLE[kind]}</h4>
          {GROUP_HINT[kind] && <p className="hint">{GROUP_HINT[kind]}</p>}
          <ul className="catalog-list">
            {group(kind).map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  className={`catalog-entry${activeEntry === e.id ? ' is-active' : ''}`}
                  draggable
                  onDragStart={(ev) => onDragStart(ev, e.id)}
                  onClick={() => pick(e.id)}
                  title="Klicken und auf der Karte setzen, oder auf die Karte ziehen"
                  aria-pressed={activeEntry === e.id}
                >
                  <span className="swatch" style={{ background: e.kind === 'tent' ? LOOSE_TENT_COLOR : e.color }} />
                  <span className="catalog-name">{e.name}</span>
                  <span className="muted">
                    {formatDecimal(e.width)} × {formatDecimal(e.depth)} m
                  </span>
                  {consumerSummary(e) && <span className="catalog-consumers muted">{consumerSummary(e)}</span>}
                </button>
                {!isBuiltinEntryId(e.id) && (
                  <button type="button" className="icon" onClick={() => setEditing(e)} aria-label={`${e.name} bearbeiten`}>
                    ✎
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      <div className="catalog-actions">
        <button type="button" onClick={() => setEditing('new')}>
          Neu …
        </button>
        <button type="button" onClick={exportOwn} disabled={own.length === 0} title="Eigene Einträge als Datei sichern">
          Exportieren
        </button>
        <button type="button" onClick={() => fileInput.current?.click()} title="Eigene Einträge aus Datei übernehmen">
          Importieren
        </button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => void importFile(e)} />
      </div>

      {editing && <EntryDialog entry={editing === 'new' ? undefined : editing} kinds={kinds} onClose={() => setEditing(null)} />}
    </div>
  );
}
