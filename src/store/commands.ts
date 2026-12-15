import { current } from 'immer';
import { findFootprintEntry, hasIndividualSize, isBuiltinEntryId, footprintsUsingEntry } from '../domain/catalog/footprints';
import { add } from '../domain/geometry/vec';
import { applyDelete, applyDetach, applyJoin, checkJoin } from '../domain/stands/grouping';
import type { FootprintCatalogEntry, MapViewState, Placement, Vec2 } from '../domain/types';
import { useProjectStore, type ProjectStoreState } from './projectStore';

/**
 * Store commands: the only way map tools and panels change the project.
 * Each call is one undo step. Labels are shown in the UI ("Rückgängig: …").
 */

const execute: ProjectStoreState['execute'] = (label, recipe) =>
  useProjectStore.getState().execute(label, recipe);

const project = () => useProjectStore.getState().project;

export const newId = () => crypto.randomUUID();

// ---------------------------------------------------------------------------------------------
// Project

export function renameProject(name: string): void {
  const trimmed = name.trim();
  if (trimmed === '') return;
  execute('Projekt umbenennen', (p) => {
    p.name = trimmed;
  });
}

export function setHomeView(view: MapViewState): void {
  execute('Startansicht setzen', (p) => {
    p.settings.homeView = { center: [view.center[0], view.center[1]], resolution: view.resolution };
  });
}

// ---------------------------------------------------------------------------------------------
// Footprints

/** Places a footprint from the catalog. Returns its id, or null for an unknown entry. */
export function placeFootprint(entryId: string, placement: Placement): string | null {
  const p = project();
  const entry = p && findFootprintEntry(p, entryId);
  if (!entry) return null;
  const id = newId();
  execute(entry.kind === 'tent' ? 'Zelt setzen' : 'Stellplatz setzen', (d) => {
    d.footprints.push({
      id,
      kind: entry.kind,
      catalogId: entry.id,
      placement: { center: [placement.center[0], placement.center[1]], rotation: placement.rotation },
    });
  });
  return id;
}

/** Sets new placements for several footprints in one step (move, rotate). */
export function setPlacements(placements: ReadonlyMap<string, Placement>, label = 'Verschieben'): void {
  if (placements.size === 0) return;
  execute(label, (d) => {
    for (const f of d.footprints) {
      const pl = placements.get(f.id);
      if (pl) f.placement = { center: [pl.center[0], pl.center[1]], rotation: pl.rotation };
    }
  });
}

export function deleteFootprints(ids: string[]): void {
  if (ids.length === 0) return;
  execute(ids.length === 1 ? 'Objekt löschen' : `${ids.length} Objekte löschen`, (d) => {
    applyDelete(d, ids, newId);
  });
}

/**
 * Copies footprints, shifted by `offset`. Complete stands are copied as new, unnamed stands.
 * Returns the new footprint ids.
 */
export function duplicateFootprints(ids: string[], offset: Vec2): string[] {
  const p = project();
  if (!p || ids.length === 0) return [];
  const wanted = new Set(ids);
  const idMap = new Map<string, string>(p.footprints.filter((f) => wanted.has(f.id)).map((f) => [f.id, newId()]));
  const fullStands = p.stands.filter((s) => s.footprintIds.every((id) => wanted.has(id)));
  execute('Duplizieren', (d) => {
    for (const f of p.footprints) {
      const copyId = idMap.get(f.id);
      if (!copyId) continue;
      d.footprints.push({
        id: copyId,
        kind: f.kind,
        catalogId: f.catalogId,
        placement: { center: add(f.placement.center, offset), rotation: f.placement.rotation },
        ...(f.size ? { size: { ...f.size } } : {}),
        ...(f.label ? { label: f.label } : {}),
      });
    }
    for (const s of fullStands) {
      const standId = newId();
      const members = s.footprintIds.map((id) => idMap.get(id)!);
      d.stands.push({ id: standId, kind: s.kind, footprintIds: members, referenceFootprintId: idMap.get(s.referenceFootprintId)! });
      for (const f of d.footprints) if (members.includes(f.id)) f.standId = standId;
    }
  });
  return [...idMap.values()];
}

/** Per-object size for pitches; `null` returns to the catalog size. */
export function setFootprintSize(id: string, size: { width: number; depth: number } | null): void {
  execute('Maße ändern', (d) => {
    const f = d.footprints.find((x) => x.id === id);
    if (!f || !hasIndividualSize(f.kind)) return;
    if (size) f.size = { width: size.width, depth: size.depth };
    else delete f.size;
  });
}

export function setFootprintLabel(id: string, label: string): void {
  const trimmed = label.trim();
  execute('Beschriftung ändern', (d) => {
    const f = d.footprints.find((x) => x.id === id);
    if (!f) return;
    if (trimmed) f.label = trimmed;
    else delete f.label;
  });
}

// ---------------------------------------------------------------------------------------------
// Stands

/**
 * Joins the footprints (and the stands they belong to) into one stand.
 * Returns the stand id, or null if the selection cannot form a stand.
 */
export function joinStand(footprintIds: string[], keepName?: string): string | null {
  const p = project();
  if (!p) return null;
  const check = checkJoin(p, footprintIds);
  if (!check.ok) return null;
  let standId: string | null = null;
  const label = check.plan.standIds.length > 1 ? 'Stände zusammenführen' : 'Zu Stand verbinden';
  execute(label, (d) => {
    standId = applyJoin(d, check.plan, newId(), keepName);
  });
  return standId;
}

export function detachFromStand(footprintIds: string[]): void {
  execute('Aus Stand lösen', (d) => {
    applyDetach(d, footprintIds, newId);
  });
}

export function dissolveStand(standId: string): void {
  const s = project()?.stands.find((x) => x.id === standId);
  if (!s) return;
  execute('Stand auflösen', (d) => {
    applyDetach(d, [...s.footprintIds], newId);
  });
}

export function renameStand(standId: string, name: string): void {
  const trimmed = name.trim();
  execute('Stand umbenennen', (d) => {
    const s = d.stands.find((x) => x.id === standId);
    if (!s) return;
    if (trimmed) s.name = trimmed;
    else delete s.name;
  });
}

/**
 * Adds a loose tent to a stand, optionally after giving it a new placement
 * (e.g. rotated onto the stand's angle). One undo step. Returns false if the result is no valid stand.
 */
export function attachToStand(footprintId: string, standId: string, placement?: Placement): boolean {
  let ok = false;
  execute('Zu Stand hinzufügen', (d) => {
    const f = d.footprints.find((x) => x.id === footprintId);
    const s = d.stands.find((x) => x.id === standId);
    if (!f || !s) return;
    if (placement) f.placement = { center: [placement.center[0], placement.center[1]], rotation: placement.rotation };
    const check = checkJoin(current(d), [footprintId, ...s.footprintIds]);
    if (!check.ok) return;
    applyJoin(d, check.plan, newId());
    ok = true;
  });
  return ok;
}

// ---------------------------------------------------------------------------------------------
// Catalog

export type FootprintEntryDraft = Omit<FootprintCatalogEntry, 'id'>;

export function addFootprintEntry(entry: FootprintEntryDraft): string {
  const id = newId();
  execute('Katalogeintrag anlegen', (d) => {
    d.catalogs.footprints.push({ ...entry, name: entry.name.trim(), id });
  });
  return id;
}

/** Updates an own entry. The kind of an entry in use cannot change. */
export function updateFootprintEntry(id: string, entry: FootprintEntryDraft): void {
  if (isBuiltinEntryId(id)) return;
  const p = project();
  const inUse = p ? footprintsUsingEntry(p, id).length > 0 : false;
  execute('Katalogeintrag ändern', (d) => {
    const e = d.catalogs.footprints.find((x) => x.id === id);
    if (!e) return;
    e.name = entry.name.trim();
    e.width = entry.width;
    e.depth = entry.depth;
    e.color = entry.color;
    if (!inUse) e.kind = entry.kind;
  });
}

/** Deletes an own entry that is not used by any footprint. Returns false otherwise. */
export function deleteFootprintEntry(id: string): boolean {
  const p = project();
  if (!p || isBuiltinEntryId(id) || footprintsUsingEntry(p, id).length > 0) return false;
  execute('Katalogeintrag löschen', (d) => {
    d.catalogs.footprints = d.catalogs.footprints.filter((e) => e.id !== id);
  });
  return true;
}

/** Adds imported entries; ids already present get a new id unless the entry is identical. */
export function importFootprintEntries(entries: FootprintCatalogEntry[]): number {
  const p = project();
  if (!p) return 0;
  const existing = new Map(p.catalogs.footprints.map((e) => [e.id, e]));
  const same = (a: FootprintCatalogEntry, b: FootprintCatalogEntry) => JSON.stringify(a) === JSON.stringify(b);
  const toAdd = entries
    .filter((e) => !(existing.has(e.id) && same(existing.get(e.id)!, e)))
    .map((e) => (existing.has(e.id) || isBuiltinEntryId(e.id) ? { ...e, id: newId() } : e));
  if (toAdd.length === 0) return 0;
  execute('Katalog importieren', (d) => {
    d.catalogs.footprints.push(...toAdd);
  });
  return toAdd.length;
}
