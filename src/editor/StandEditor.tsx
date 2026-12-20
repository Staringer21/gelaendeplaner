import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { itemAllowedIn, itemEntries, itemEntryOf, isClearance } from '../domain/items/catalog';
import { isBuiltinEntryId, isFittable } from '../domain/catalog/footprints';
import { standFrame, standItems } from '../domain/items/frame';
import { itemIssues } from '../domain/validation';
import type { ConsumerNode, ItemCatalogEntry, Project, Stand } from '../domain/types';
import { deleteItems, rotateItems, setItemSize } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { closeStandEditor } from '../store/route';
import { CommitInput } from '../ui/CommitInput';
import { DemandInput, FeedPath, PlugSelect } from '../ui/NetworkProps';
import { InspectorHead, IssueList } from '../ui/Inspector';
import { LibraryHead, TileShape } from '../ui/CatalogPanel';
import { ICON } from '../ui/libraryStore';
import { EditorToolHint } from '../ui/MapChips';
import { formatDecimal, issueText, parseDecimal, standKindName, standName } from '../ui/names';
import { useEditor } from './editorStore';
import { ItemEntryDialog } from './ItemEntryDialog';
import { duplicateBelow } from './ItemTool';
import { StandEditorMap } from './StandEditorMap';
import { InfoHint } from '../ui/InfoHint';

/**
 * Stand editor (PLAN, "Stand-Detaileditor"): the stand straightened in its own metre system,
 * item catalog on the left, properties and checks of the stand on the right.
 */
export function StandEditor({ standId }: { standId: string }) {
  const project = useProjectStore((s) => s.project)!;
  const stand = project.stands.find((s) => s.id === standId);

  // A fresh editor starts without selection or item in hand.
  useEffect(() => {
    useEditor.getState().reset();
    return () => useEditor.getState().reset();
  }, [standId]);

  if (!stand || !isFittable(stand.kind) || !stand.name?.trim() || !standFrame(project, standId)) {
    return (
      <main className="main editor-missing">
        <p>Diesen Stand gibt es nicht (mehr), oder er hat noch keinen Namen. Nur benannte Stände und Sonderbereiche lassen sich einrichten.</p>
        <button type="button" onClick={closeStandEditor}>
          Zurück zur Karte
        </button>
      </main>
    );
  }

  return (
    <>
      <section className="panel panel--left library" aria-label="Item-Katalog">
        <div className="library__scroll">
          <ItemCatalog kind={stand.kind} />
        </div>
      </section>
      <main className="main editor-main">
        <div className="editor-bar">
          <h2 className="h-section" data-testid="editor-title">
            {standKindName(stand)} {standName(stand)} einrichten
          </h2>
          <button type="button" className="btn btn--primary" onClick={closeStandEditor}>
            <ArrowLeft {...ICON} />
            Zurück zur Karte
          </button>
        </div>
        <div className="editor-stage">
          <StandEditorMap standId={standId} />
          <EditorToolHint />
        </div>
      </main>
      <aside className="panel panel--right inspector" aria-label="Eigenschaften und Prüfliste">
        <div className="inspector__scroll">
          <EditorProps project={project} standId={standId} />
          <EditorChecks project={project} standId={standId} />
        </div>
      </aside>
    </>
  );
}

const ITEM_RULE: Record<Stand['kind'], string> = {
  stand: 'Im Stand stehen alle Items außer WC-Items.',
  stage: '',
  wc: 'Im Toilettenbereich stehen nur WC-Items und Freiräume.',
  storage: 'Im Lagerbereich stehen alle Items außer WC-Items.',
  custom: 'Im Custom-Bereich sind alle Items erlaubt.',
};

/** Outline colour of an item tile, from the map tokens. */
const ITEM_COLOR: Record<string, string> = {
  table: 'var(--map-item-table)',
  set: 'var(--map-item-table)',
  fridge: 'var(--map-item-fridge)',
  clearance: 'var(--map-item-clearance)',
  box: 'var(--map-item-box)',
};

/** Items that fit this kind of stand or zone (no WC items in stands, only WC items in Toilettenbereiche). */
function ItemCatalog({ kind }: { kind: Stand['kind'] }) {
  const project = useProjectStore((s) => s.project)!;
  const readOnly = useProjectStore((s) => s.readOnly);
  const placing = useEditor((s) => s.placing);
  const [editing, setEditing] = useState<ItemCatalogEntry | 'new' | null>(null);
  const entries = itemEntries(project).filter((e) => itemAllowedIn(e, kind));

  return (
    <div className="catalog">
      <LibraryHead title="Items" count={entries.length} />
      <fieldset className="read-only-guard" disabled={readOnly}>
        <div className="tile-grid">
          {entries.map((e) => {
            const on = placing?.entryId === e.id;
            return (
              <div key={e.id} className="tile-wrap">
                <button
                  type="button"
                  className={`tile${on ? ' is-active' : ''}`}
                  aria-pressed={on}
                  onClick={() => useEditor.getState().place(on ? null : e.id)}
                  title={`${e.name}: wählen und in die Fläche setzen; R dreht`}
                >
                  <TileShape width={e.width} depth={e.depth} color={ITEM_COLOR[e.symbol] ?? ITEM_COLOR.box} />
                  <span className="tile__name">{e.name}</span>
                  <span className="tile__meta">
                    {formatDecimal(e.width)} × {formatDecimal(e.depth)} m{e.consumer ? ` · ${formatDecimal(e.consumer.demandKw)} kW` : ''}
                  </span>
                </button>
                {!isBuiltinEntryId(e.id) && (
                  <button type="button" className="btn btn--ghost btn--icon tile__edit" onClick={() => setEditing(e)} aria-label={`${e.name} bearbeiten`} title="Bearbeiten">
                    <Pencil {...ICON} size={14} />
                  </button>
                )}
              </div>
            );
          })}
          <button type="button" className="tile tile--add" onClick={() => setEditing('new')}>
            <Plus {...ICON} />
            Neue Vorlage
          </button>
        </div>
      </fieldset>
      <InfoHint>
        <p>
          Items stehen rechtwinklig zum Zelt (im Sonderbereich: zu seiner ersten Kante) und fangen an Wänden, an anderen Items und am 10-cm-Raster. Ein
          Freiraum hält z. B. einen Gang frei; seine Größe ist pro Objekt einstellbar.
        </p>
        <p>{ITEM_RULE[kind]}</p>
      </InfoHint>
      {editing && <ItemEntryDialog entry={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function SizeInputs({ project, id }: { project: Project; id: string }) {
  const item = project.items.find((i) => i.id === id);
  if (!item) return null;
  const entry = itemEntryOf(project, item);
  const size = item.size ?? { width: entry.width, depth: entry.depth };
  const commit = (which: 'width' | 'depth') => (t: string) => {
    const v = parseDecimal(t);
    if (!(v >= 0.1 && v <= 200)) return false;
    setItemSize(id, { ...size, [which]: v });
  };
  return (
    <>
      <dt>Breite (m)</dt>
      <dd>
        <CommitInput key={`w${size.width}`} label="Breite des Freiraums" inputMode="decimal" value={formatDecimal(size.width)} onCommit={commit('width')} />
      </dd>
      <dt>Tiefe (m)</dt>
      <dd>
        <CommitInput key={`d${size.depth}`} label="Tiefe des Freiraums" inputMode="decimal" value={formatDecimal(size.depth)} onCommit={commit('depth')} />
      </dd>
    </>
  );
}

function EditorProps({ project, standId }: { project: Project; standId: string }) {
  const selected = useEditor((s) => s.selected);
  const readOnly = useProjectStore((s) => s.readOnly);
  const frame = standFrame(project, standId)!;
  const items = standItems(project, frame);
  const chosen = items.filter((i) => selected.includes(i.item.id));

  const actions = (ids: string[]) => (
    <div className="props-actions">
      <button type="button" onClick={() => rotateItems(standId, ids)} title="Taste R">
        Drehen
      </button>
      <button type="button" onClick={() => duplicateBelow(standId, ids)} title="Strg+D">
        Duplizieren
      </button>
      <button
        type="button"
        onClick={() => {
          deleteItems(ids);
          useEditor.getState().select([]);
        }}
        title="Entf"
      >
        Löschen
      </button>
    </div>
  );

  let body;
  if (chosen.length === 1) {
    const it = chosen[0]!;
    const entry = itemEntryOf(project, it.item);
    const tent = project.footprints.find((f) => f.id === it.item.footprintId);
    const tentIndex = tent ? project.footprints.filter((f) => f.standId === standId).indexOf(tent) + 1 : 0;
    const consumer = project.nodes.find((n): n is ConsumerNode => n.type === 'consumer' && n.itemId === it.item.id);
    body = (
      <>
        <InspectorHead title={entry.name} type={tentIndex ? `Item in Zelt ${tentIndex}` : 'Item'} />
        <dl className="props">
          <dt>Zelt</dt>
          <dd>{tentIndex ? `Zelt ${tentIndex}` : '–'}</dd>
          {isClearance(entry) ? (
            <SizeInputs project={project} id={it.item.id} />
          ) : (
            <>
              <dt>Maße</dt>
              <dd>
                {formatDecimal(it.width)} × {formatDecimal(it.depth)} m
              </dd>
            </>
          )}
          {consumer && (
            <>
              <dt>Leistung (kW)</dt>
              <dd>
                <DemandInput node={consumer} />
              </dd>
              <dt>Stecker</dt>
              <dd>
                <PlugSelect node={consumer} />
              </dd>
              <dt>Angeschlossen an</dt>
              <dd>
                <FeedPath project={project} nodeId={consumer.id} />
              </dd>
            </>
          )}
        </dl>
        {consumer && <p className="hint">Angeschlossen wird auf der Karte, im Reiter „Strom“.</p>}
        {actions([it.item.id])}
      </>
    );
  } else if (chosen.length > 1) {
    body = (
      <>
        <InspectorHead title={`${chosen.length} Items`} />
        {actions(chosen.map((i) => i.item.id))}
      </>
    );
  } else {
    const counts = new Map<string, number>();
    for (const i of items) {
      const name = itemEntryOf(project, i.item).name;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    body = (
      <>
        <InspectorHead label="Stand" title="Items im Stand" testId="stand-items-title" />
        {counts.size === 0 ? (
          <p className="muted">Noch keine Items. Links eins wählen und in ein Zelt setzen.</p>
        ) : (
          <dl className="props" data-testid="stand-items">
            {[...counts].map(([name, n]) => (
              <div key={name} className="material-row">
                <dt>{name}</dt>
                <dd>{n} ×</dd>
              </div>
            ))}
          </dl>
        )}
      </>
    );
  }

  return (
    <section className="inspector-section" aria-label="Eigenschaften">
      <fieldset className="read-only-guard" disabled={readOnly}>
        {body}
      </fieldset>
    </section>
  );
}

function EditorChecks({ project, standId }: { project: Project; standId: string }) {
  const issues = useMemo(() => itemIssues(project).filter((i) => i.standId === standId), [project, standId]);
  return (
    <IssueList
      issues={issues}
      text={(issue) => issueText(project, issue)}
      onPick={(issue) => useEditor.getState().select(issue.itemIds ?? [])}
      empty="Keine Probleme im Stand."
    />
  );
}
