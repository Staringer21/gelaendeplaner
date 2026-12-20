import { useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { fold } from '../domain/search';
import { footprintEntries, isBuiltinEntryId } from '../domain/catalog/footprints';
import type { FootprintCatalogEntry } from '../domain/types';
import { CATALOG_FILE_EXTENSION, CatalogFileError, parseCatalog, serializeCatalog } from '../io/catalogFile';
import { ENTRY_DRAG_TYPE } from '../map/tools/types';
import { useTools } from '../map/tools/toolStore';
import { importFootprintEntries } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { downloadText } from './download';
import { EntryDialog } from './EntryDialog';
import { ICON } from './libraryStore';
import { formatDecimal } from './names';
import { InfoHint } from './InfoHint';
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
  wc: 'Toilettenbereiche',
  storage: 'Lagerbereiche',
  custom: 'Custom-Bereiche',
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

/**
 * Catalog entries of some kinds: pick an entry to place it, drag it onto the map, manage own entries.
 * `extra` follows the catalog groups (e.g. the Sonderbereiche below the Sonderbauten).
 */
export function CatalogPanel({ kinds, title, extra }: { kinds: readonly Kind[]; title: string; extra?: ReactNode }) {
  const project = useProjectStore((s) => s.project)!;
  const activeEntry = useTools((s) => s.placeEntryId);
  const [editing, setEditing] = useState<FootprintCatalogEntry | 'new' | null>(null);
  const [query, setQuery] = useState('');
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

  const q = fold(query.trim());
  const group = (kind: Kind) => entries.filter((e) => e.kind === kind && (!q || fold(e.name).includes(q)));
  const count = entries.filter((e) => kinds.includes(e.kind)).length;

  return (
    <div className="catalog">
      <LibraryHead title={title} count={count} />
      <label className="field">
        <span className="sr-only">Vorlage suchen</span>
        <input className="input" type="search" placeholder="Vorlage suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {kinds.map((kind) => {
        const list = group(kind);
        return (
          <div key={kind} className="catalog-group">
            {(kinds.length > 1 || extra) && <h3 className="label">{GROUP_TITLE[kind]}</h3>}
            {GROUP_HINT[kind] && <InfoHint>{GROUP_HINT[kind]}</InfoHint>}
            <div className="tile-grid">
              {list.map((e) => (
                <div key={e.id} className="tile-wrap">
                  <button
                    type="button"
                    className={`tile${activeEntry === e.id ? ' is-active' : ''}`}
                    draggable
                    onDragStart={(ev) => onDragStart(ev, e.id)}
                    onClick={() => pick(e.id)}
                    title={`${e.name}: klicken und auf der Karte setzen, oder auf die Karte ziehen`}
                    aria-pressed={activeEntry === e.id}
                  >
                    <TileShape width={e.width} depth={e.depth} color={e.kind === 'tent' ? undefined : e.color} />
                    <span className="tile__name">{e.name}</span>
                    <span className="tile__meta">
                      {formatDecimal(e.width)} × {formatDecimal(e.depth)} m
                    </span>
                    {consumerSummary(e) && <span className="tile__meta catalog-consumers">{consumerSummary(e)}</span>}
                  </button>
                  {!isBuiltinEntryId(e.id) && (
                    <button type="button" className="btn btn--ghost btn--icon tile__edit" onClick={() => setEditing(e)} aria-label={`${e.name} bearbeiten`} title="Bearbeiten">
                      <Pencil {...ICON} size={14} />
                    </button>
                  )}
                </div>
              ))}
              {kind === kinds[kinds.length - 1] && (
                <button type="button" className="tile tile--add" onClick={() => setEditing('new')}>
                  <Plus {...ICON} />
                  Neue Vorlage
                </button>
              )}
            </div>
            {q && list.length === 0 && <p className="hint">Keine Vorlage gefunden.</p>}
          </div>
        );
      })}

      {extra}

      <div className="catalog-actions">
        <button type="button" className="btn btn--ghost" onClick={exportOwn} disabled={own.length === 0} title="Eigene Vorlagen als Datei sichern">
          Exportieren
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => fileInput.current?.click()} title="Eigene Vorlagen aus Datei übernehmen">
          Importieren
        </button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => void importFile(e)} />
      </div>

      {editing && <EntryDialog entry={editing === 'new' ? undefined : editing} kinds={kinds} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Outline in the template's aspect ratio, at most 44 × 28 px (DESIGN.md, "Tile"). */
export function TileShape({ width, depth, color }: { width: number; depth: number; color?: string }) {
  const scale = Math.min(44 / width, 28 / depth);
  return (
    <span
      className="tile__shape"
      aria-hidden="true"
      style={{ width: Math.max(6, width * scale), height: Math.max(6, depth * scale), borderColor: color }}
    />
  );
}

/** Section title of the library with an optional count. */
export function LibraryHead({ title, count }: { title: string; count?: number }) {
  return (
    <div className="library-head">
      <h2 className="h-section">{title}</h2>
      {count !== undefined && <span className="muted num">{count}</span>}
    </div>
  );
}
