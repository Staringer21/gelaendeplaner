import { current } from 'immer';
import { cleanEntry, findFootprintEntry, fixedStandColor, hasIndividualSize, isBuiltinEntryId, footprintsUsingEntry, templatePositions, ZONE_ENTRY_ID } from '../domain/catalog/footprints';
import { isSimpleRing, isZoneKind, nextZoneName, outlineFromWorld, zoneFrom } from '../domain/zones/zones';
import { add } from '../domain/geometry/vec';
import { addRun, applyRunGeometry, copyRuns, deleteRuns, setBoundary, setRoller, type NewRun, type RunGeometry } from '../domain/fences/editing';
import { applyDirect, applyDistributor, applyParallel, materialize, type DirectPlan, type LinePlan } from '../domain/network/cables';
import {
  assignConsumer,
  copyAnchoredConsumers,
  deleteNetwork,
  makeOutlets,
  normalizeNetwork,
  setOutletCounts,
  ownerAt,
} from '../domain/network/editing';
import { buildNetworkIndex } from '../domain/network/graph';
import { copyItems, normalizeItems } from '../domain/items/editing';
import { findItemEntry, itemAllowedIn, itemsUsingEntry, type ItemEntryDraft } from '../domain/items/catalog';
import { itemPlacementIn, standFrame, standItems } from '../domain/items/frame';
import { newSheet } from '../domain/permit/sheet';
import { DEFAULT_OPERATOR } from '../domain/permit/contents';
import { isColor, nextStandColor } from '../domain/stands/colors';
import { applyDelete, applyDetach, applyJoin, checkJoin } from '../domain/stands/grouping';
import { pruneAttachedSymbols, symbolPosition } from '../domain/safety/attach';
import { EXIT_LABEL } from '../domain/safety/catalog';
import { planFenceExit, pruneFenceExits, type ElementHit } from '../domain/safety/exits';
import { translateSafety } from '../domain/safety/geometry';
import type { CeeRating, FenceSide, FootprintCatalogEntry, ItemInstance, MapViewState, Medium, PermitInfo, Placement, PlanSheet, Project, SafetyObject, SheetKind, Vec2, ZoneKind } from '../domain/types';
import { useProjectStore } from './projectStore';

/**
 * Store commands: the only way map tools and panels change the project.
 * Each call is one undo step. Labels are shown in the UI ("Rückgängig: …").
 */

/** Runs a recipe as one undo step; the network is kept consistent afterwards. */
const execute = (label: string, recipe: (draft: Project) => void): void => {
  const before = useProjectStore.getState().project;
  useProjectStore.getState().execute(label, (d) => {
    recipe(d);
    normalizeItems(d, newId);
    if (before) normalizeNetwork(d, before, newId);
    // Fence exits go with their elements, attached signs with their footprint.
    pruneFenceExits(d);
    pruneAttachedSymbols(d);
  });
};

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
  execute(`${KIND_NAME[entry.kind]} setzen`, (d) => {
    d.footprints.push({
      id,
      kind: entry.kind,
      catalogId: entry.id,
      placement: { center: [placement.center[0], placement.center[1]], rotation: placement.rotation },
    });
    const templates = entry.consumers ?? [];
    const at = templatePositions(entry.width, entry.depth, templates.length);
    templates.forEach((t, i) => {
      d.nodes.push({
        id: newId(),
        medium: t.medium,
        type: 'consumer',
        name: t.name,
        anchor: { footprintId: id, local: at[i]! },
        ...(t.medium === 'power' && t.demandKw !== undefined ? { demandKw: t.demandKw } : {}),
        ...(t.medium === 'power' && t.plug ? { plug: t.plug } : {}),
        fromCatalog: true,
      });
    });
  });
  return id;
}

const KIND_NAME: Record<FootprintCatalogEntry['kind'], string> = {
  tent: 'Zelt',
  pitch: 'Stellplatz',
  stage: 'Bühnenfläche',
  special: 'Sonderbau',
  wc: 'Toilettenbereich',
  storage: 'Lagerbereich',
  custom: 'Custom-Bereich',
};

/**
 * Draws a zone (Sonderbereich) from corners in world coordinates. It is a stand of its own with
 * the next free default name, so it can be fitted out right away. Returns the stand id, or null
 * for a polygon that crosses itself or has no area.
 */
export function addZone(kind: ZoneKind, corners: readonly Vec2[]): string | null {
  const p = project();
  if (!p || !isSimpleRing(corners)) return null;
  const { placement, outline } = zoneFrom(corners);
  const fpId = newId();
  const standId = newId();
  execute(`${KIND_NAME[kind]} zeichnen`, (d) => {
    d.footprints.push({ id: fpId, kind, catalogId: ZONE_ENTRY_ID[kind], placement, outline, standId });
    d.stands.push({
      id: standId,
      kind,
      name: nextZoneName(kind, d.stands.map((s) => s.name)),
      footprintIds: [fpId],
      referenceFootprintId: fpId,
      color: fixedStandColor(kind)!,
    });
  });
  return standId;
}

/** New corners (world coordinates) of a zone; refused if the polygon would cross itself. */
export function setZoneOutline(footprintId: string, corners: readonly Vec2[]): boolean {
  const fp = project()?.footprints.find((f) => f.id === footprintId);
  if (!fp || !isZoneKind(fp.kind) || !isSimpleRing(corners)) return false;
  execute('Form ändern', (d) => {
    const f = d.footprints.find((x) => x.id === footprintId);
    if (f) f.outline = outlineFromWorld(f.placement, corners);
  });
  return true;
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
  deleteSelection(ids, []);
}

/** Deletes footprints, fence runs, network nodes, cables and safety objects in one step. */
export function deleteSelection(
  footprintIds: string[],
  fenceRunIds: string[],
  nodeIds: string[] = [],
  segmentIds: string[] = [],
  safetyIds: string[] = [],
): void {
  const n = footprintIds.length + fenceRunIds.length + nodeIds.length + segmentIds.length + safetyIds.length;
  if (n === 0) return;
  const label =
    n === fenceRunIds.length
      ? fenceRunIds.length === 1
        ? 'Zaunabschnitt löschen'
        : 'Zaun löschen'
      : n === segmentIds.length
        ? segmentIds.length === 1
          ? 'Leitung löschen'
          : 'Leitungen löschen'
        : n === 1
          ? 'Objekt löschen'
          : `${n} Objekte löschen`;
  execute(label, (d) => {
    if (footprintIds.length) applyDelete(d, footprintIds, newId);
    if (fenceRunIds.length) deleteRuns(d, fenceRunIds);
    if (nodeIds.length || segmentIds.length) deleteNetwork(d, nodeIds, segmentIds);
    if (safetyIds.length) {
      const gone = new Set(safetyIds);
      d.safety = d.safety.filter((o) => !gone.has(o.id));
    }
  });
}

/** New positions of network nodes and new own vertices of cables (moving with a selection). */
export interface NetworkGeometry {
  nodes: ReadonlyMap<string, Vec2>;
  segments: ReadonlyMap<string, Vec2[]>;
}

/** Moves or rotates footprints, fence runs, network objects and safety objects together in one step. */
export function transformSelection(
  placements: ReadonlyMap<string, Placement>,
  fences: ReadonlyMap<string, RunGeometry>,
  label: string,
  network?: NetworkGeometry,
  safety?: ReadonlyMap<string, SafetyObject>,
): void {
  if (placements.size === 0 && fences.size === 0 && !network?.nodes.size && !network?.segments.size && !safety?.size) return;
  execute(label, (d) => {
    for (const f of d.footprints) {
      const pl = placements.get(f.id);
      if (pl) f.placement = { center: [pl.center[0], pl.center[1]], rotation: pl.rotation };
    }
    applyRunGeometry(d, fences);
    if (network) applyNetworkGeometry(d, network);
    if (safety?.size) d.safety = d.safety.map((o) => cloneSafety(safety.get(o.id) ?? o));
  });
}

/** Deep copy, so the stored object shares no arrays with tool state. */
const cloneSafety = <T extends SafetyObject>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

function applyNetworkGeometry(d: Project, g: NetworkGeometry): void {
  for (const n of d.nodes) {
    const at = g.nodes.get(n.id);
    if (at) moveNodeTo(d, n.id, at);
  }
  for (const s of d.segments) {
    const v = g.segments.get(s.id);
    if (v) s.vertices = v.map((p): Vec2 => [p[0], p[1]]);
  }
}

/** Copies footprints into a draft; complete stands become new, unnamed stands. Returns the new ids. */
function copyFootprints(d: Project, source: Project, ids: string[], offset: Vec2): string[] {
  const wanted = new Set(ids);
  const idMap = new Map<string, string>(source.footprints.filter((f) => wanted.has(f.id)).map((f) => [f.id, newId()]));
  const fullStands = source.stands.filter((s) => s.footprintIds.every((id) => wanted.has(id)));
  for (const f of source.footprints) {
    const copyId = idMap.get(f.id);
    if (!copyId) continue;
    d.footprints.push({
      id: copyId,
      kind: f.kind,
      catalogId: f.catalogId,
      placement: { center: add(f.placement.center, offset), rotation: f.placement.rotation },
      ...(f.size ? { size: { ...f.size } } : {}),
      ...(f.outline ? { outline: f.outline.map((v): Vec2 => [v[0], v[1]]) } : {}),
      ...(f.label ? { label: f.label } : {}),
    });
  }
  for (const s of fullStands) {
    const standId = newId();
    const members = s.footprintIds.map((id) => idMap.get(id)!);
    // A copied zone stays a named zone; other copies start unnamed.
    const zone = isZoneKind(s.kind);
    d.stands.push({
      id: standId,
      kind: s.kind,
      ...(zone ? { name: nextZoneName(s.kind as ZoneKind, d.stands.map((x) => x.name)) } : {}),
      footprintIds: members,
      referenceFootprintId: idMap.get(s.referenceFootprintId)!,
      color: fixedStandColor(s.kind) ?? nextStandColor(d.stands),
    });
    for (const f of d.footprints) if (members.includes(f.id)) f.standId = standId;
  }
  const itemMap = copyItems(d, source, idMap, newId);
  copyAnchoredConsumers(d, source, idMap, newId, itemMap);
  for (const o of source.safety) {
    const copyOf = o.type === 'symbol' && o.attached ? idMap.get(o.attached.footprintId) : undefined;
    if (o.type === 'symbol' && o.attached && copyOf) {
      d.safety.push({ ...cloneSafety(o), id: newId(), attached: { footprintId: copyOf, local: [o.attached.local[0], o.attached.local[1]] } });
    }
  }
  return [...idMap.values()];
}

/**
 * Copies footprints, shifted by `offset`. Complete stands are copied as new, unnamed stands.
 * Returns the new footprint ids.
 */
export function duplicateFootprints(ids: string[], offset: Vec2): string[] {
  return duplicateSelection(ids, [], offset).footprints;
}

/** Copies footprints, fence runs and safety objects in one step. Returns the new ids. */
export function duplicateSelection(
  footprintIds: string[],
  fenceRunIds: string[],
  offset: Vec2,
  safetyIds: string[] = [],
): { footprints: string[]; fences: string[]; safety: string[] } {
  const p = project();
  const result = { footprints: [] as string[], fences: [] as string[], safety: [] as string[] };
  if (!p || footprintIds.length + fenceRunIds.length + safetyIds.length === 0) return result;
  const safety = new Set(safetyIds);
  const runs = new Set(fenceRunIds);
  execute('Duplizieren', (d) => {
    result.footprints = copyFootprints(d, p, footprintIds, offset);
    const copies = copyRuns(
      p.fences.filter((r) => runs.has(r.id)),
      newId,
      offset,
    );
    d.fences.push(...copies);
    result.fences = copies.map((c) => c.id);
    // Fence exits of copied runs come along; copies keep the order of the source runs.
    const runCopy = new Map(p.fences.filter((r) => runs.has(r.id)).map((r, i) => [r.id, copies[i]!.id]));
    for (const o of p.safety) {
      if (o.type === 'exit' && o.form === 'fence' && runCopy.has(o.runId)) d.safety.push({ ...cloneSafety(o), id: newId(), runId: runCopy.get(o.runId)! });
    }
    for (const o of p.safety) {
      if (!safety.has(o.id)) continue;
      let copy: SafetyObject | null;
      if (o.type === 'exit' && o.form === 'fence') copy = null; // only together with its fence
      else if (o.type === 'symbol' && o.attached) {
        // A sign copied without its footprint becomes a free sign next to it.
        const at = symbolPosition(p, o);
        copy = at ? { id: '', type: 'symbol', kind: o.kind, note: o.note, position: add(at, offset) } : null;
      } else copy = translateSafety(o, offset);
      if (!copy) continue;
      const placed = { ...cloneSafety(copy), id: newId() };
      d.safety.push(placed);
      result.safety.push(placed.id);
    }
  });
  return result;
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
 * Joins the footprints (and the stands they belong to) into one stand named `name`; without a
 * name the stand keeps the first existing name. Returns the stand id, or null if the selection
 * cannot form a stand.
 */
export function joinStand(footprintIds: string[], name?: string): string | null {
  const p = project();
  if (!p) return null;
  const check = checkJoin(p, footprintIds);
  if (!check.ok) return null;
  let standId: string | null = null;
  const label = check.plan.standIds.length > 1 ? 'Stände zusammenführen' : 'Zu Stand verbinden';
  execute(label, (d) => {
    standId = applyJoin(d, check.plan, newId(), name?.trim() || undefined);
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

/** Betreiber of a stand or stage; "Eigenbetrieb" (the default) is not stored. */
export function setStandOperator(standId: string, operator: string): void {
  const trimmed = operator.trim();
  execute('Betreiber ändern', (d) => {
    const s = d.stands.find((x) => x.id === standId);
    if (!s) return;
    if (trimmed === DEFAULT_OPERATOR) delete s.operator;
    else s.operator = trimmed;
  });
}

export function setStandColor(standId: string, color: string): void {
  if (!isColor(color)) return;
  execute('Standfarbe ändern', (d) => {
    const s = d.stands.find((x) => x.id === standId);
    if (s) s.color = color.toLowerCase();
  });
}

/** Position lock: a locked stand cannot be moved or rotated. */
export function setStandLocked(standId: string, locked: boolean): void {
  execute(locked ? 'Stand sperren' : 'Stand entsperren', (d) => {
    const s = d.stands.find((x) => x.id === standId);
    if (!s) return;
    if (locked) s.locked = true;
    else delete s.locked;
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
// Fences

/**
 * Adds one fence run (one undo step per confirmed run while drawing). Returns its id.
 * See `addRun` for joining at free ends and closing rings.
 */
export function addFenceRun(run: Omit<NewRun, 'id'>): string {
  const id = newId();
  execute(run.to ? 'Zaun schließen' : 'Zaun zeichnen', (d) => {
    addRun(d, { ...run, id });
  });
  return id;
}

/** New geometry for fence runs (dragging ends and kinks, moving). */
export function setFenceGeometry(changes: ReadonlyMap<string, RunGeometry>, label = 'Zaun ändern'): void {
  if (changes.size === 0) return;
  execute(label, (d) => {
    applyRunGeometry(d, changes);
  });
}

/** Position lock of a whole fence chain (all its runs). */
export function setFenceLocked(runIds: readonly string[], locked: boolean): void {
  const ids = new Set(runIds);
  execute(locked ? 'Zaun sperren' : 'Zaun entsperren', (d) => {
    for (const r of d.fences) {
      if (!ids.has(r.id)) continue;
      if (locked) r.locked = true;
      else delete r.locked;
    }
  });
}

/** Außenbegrenzung on or off for fence runs; only marked runs appear on the permit plans. */
export function setFenceBoundary(runIds: readonly string[], on: boolean): void {
  execute(on ? 'Als Außenbegrenzung markieren' : 'Außenbegrenzung aufheben', (d) => {
    setBoundary(d, runIds, on);
  });
}

/** Puts a wheel on an element (movable element), moves it to the other end, or removes it (null). */
export function setFenceRoller(runId: string, elementIndex: number, side: FenceSide | null): void {
  execute(side ? 'Element beweglich machen' : 'Rolle entfernen', (d) => {
    setRoller(d, runId, elementIndex, side);
  });
}

// ---------------------------------------------------------------------------------------------
// Catalog

export type FootprintEntryDraft = Omit<FootprintCatalogEntry, 'id'>;

export function addFootprintEntry(entry: FootprintEntryDraft): string {
  const id = newId();
  execute('Katalogeintrag anlegen', (d) => {
    d.catalogs.footprints.push({ ...cleanEntry(entry), id });
  });
  return id;
}

/** Updates an own entry. The kind of an entry in use cannot change. */
export function updateFootprintEntry(id: string, entry: FootprintEntryDraft): void {
  if (isBuiltinEntryId(id)) return;
  const p = project();
  const inUse = p ? footprintsUsingEntry(p, id).length > 0 : false;
  execute('Katalogeintrag ändern', (d) => {
    const i = d.catalogs.footprints.findIndex((x) => x.id === id);
    const e = d.catalogs.footprints[i];
    if (!e) return;
    d.catalogs.footprints[i] = { ...cleanEntry({ ...entry, kind: inUse ? e.kind : entry.kind }), id };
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

// ---------------------------------------------------------------------------------------------
// Power network

/** Places a source ("Steckdose / Stromverteiler") with its outlets. Returns its id. */
export function addSource(position: Vec2, count32: number, count16: number, medium: Medium = 'power'): string {
  const id = newId();
  execute(medium === 'power' ? 'Steckdose setzen' : 'Zapfstelle setzen', (d) => {
    d.nodes.push({ id, medium, type: 'source', position: [position[0], position[1]], outlets: makeOutlets(count32, count16, medium === 'power', newId) });
  });
  return id;
}

/** Places a cable distributor with an input and outlets. Returns its id. */
export function addDistributor(position: Vec2, inputRating: CeeRating, count32: number, count16: number, medium: Medium = 'power'): string {
  const id = newId();
  execute('Verteiler setzen', (d) => {
    d.nodes.push({
      id,
      medium,
      type: 'distributor',
      position: [position[0], position[1]],
      ...(medium === 'power' ? { inputRating } : {}),
      outlets: makeOutlets(count32, count16, medium === 'power', newId),
    });
  });
  return id;
}

export interface ConsumerDraft {
  name: string;
  demandKw?: number;
  plug?: CeeRating;
}

/** Places a consumer; inside a stand's tent it is assigned to that stand. Returns its id. */
export function addConsumer(position: Vec2, draft: ConsumerDraft, medium: Medium = 'power'): string {
  const id = newId();
  execute('Verbraucher setzen', (d) => {
    d.nodes.push({
      id,
      medium,
      type: 'consumer',
      name: draft.name.trim(),
      position: [position[0], position[1]],
      ...(medium === 'power' ? { plug: draft.plug ?? 16 } : {}),
      ...(draft.demandKw !== undefined ? { demandKw: draft.demandKw } : {}),
    });
    const ownerId = ownerAt(d, position);
    if (ownerId) assignConsumer(d, id, ownerId);
  });
  return id;
}

function moveNodeTo(d: Project, nodeId: string, to: Vec2): void {
  const n = d.nodes.find((x) => x.id === nodeId);
  if (!n) return;
  if (n.type === 'consumer' && n.anchor) {
    const fp = d.footprints.find((f) => f.id === n.anchor!.footprintId);
    if (fp) {
      const c = Math.cos(-fp.placement.rotation);
      const s = Math.sin(-fp.placement.rotation);
      const dx = to[0] - fp.placement.center[0];
      const dy = to[1] - fp.placement.center[1];
      n.anchor.local = [dx * c - dy * s, dx * s + dy * c];
      return;
    }
  }
  n.position = [to[0], to[1]];
}

/** Moves nodes and cable vertices (dragging), one undo step. */
export function setNetworkGeometry(g: NetworkGeometry, label = 'Verschieben'): void {
  if (g.nodes.size === 0 && g.segments.size === 0) return;
  execute(label, (d) => applyNetworkGeometry(d, g));
}

/** Connects a planned cable. For a cable ending on a line, `choice` picks distributor or parallel. */
export function connectCable(plan: DirectPlan | LinePlan, choice?: 'distributor' | 'parallel'): string | null {
  const id = newId();
  let ok = false;
  const word = plan.medium === 'water' ? 'Schlauch' : 'Kabel';
  if (plan.kind === 'direct') {
    execute(`${word} ziehen`, (d) => {
      applyDirect(d, plan, id);
      ok = true;
    });
  } else if (choice === 'parallel') {
    execute(`${word} parallel führen`, (d) => {
      ok = applyParallel(d, plan, id);
    });
  } else {
    execute('Verteiler setzen', (d) => {
      ok = applyDistributor(d, plan, { distributor: newId(), rest: newId(), cable: id, outlets: [newId(), newId(), newId()] });
    });
  }
  return ok ? id : null;
}

/** Name of a source or distributor; empty returns to the numbered default. */
export function setNodeName(nodeId: string, name: string): void {
  const trimmed = name.trim();
  execute('Umbenennen', (d) => {
    const n = d.nodes.find((x) => x.id === nodeId);
    if (!n) return;
    if (n.type === 'consumer') n.name = trimmed;
    else if (trimmed) n.name = trimmed;
    else delete n.name;
  });
}

/** Changes consumer data: demand (null clears it), plug, on/off. */
export function setConsumer(nodeId: string, patch: { demandKw?: number | null; plug?: CeeRating; off?: boolean }, label = 'Verbraucher ändern'): void {
  execute(label, (d) => {
    const n = d.nodes.find((x) => x.id === nodeId);
    if (n?.type !== 'consumer') return;
    if (patch.demandKw === null) delete n.demandKw;
    else if (patch.demandKw !== undefined) n.demandKw = patch.demandKw;
    if (patch.plug) n.plug = patch.plug;
    if (patch.off === true) n.off = true;
    else if (patch.off === false) delete n.off;
  });
}

/** Assigns a consumer to a stand or pitch (moves with it) or frees it. */
export function setConsumerOwner(nodeId: string, ownerId: string | null): void {
  execute(ownerId ? 'Verbraucher zuordnen' : 'Zuordnung lösen', (d) => assignConsumer(d, nodeId, ownerId));
}

/** Number of 32 A and 16 A outlets; false if a used outlet would have to go. */
export function setOutlets(nodeId: string, count32: number, count16: number): boolean {
  const p = project();
  const n = p?.nodes.find((x) => x.id === nodeId);
  if (!p || !n || n.type === 'consumer') return false;
  const used = new Set(p.segments.filter((x) => x.from.nodeId === nodeId).map((x) => x.from.outletId));
  const usedOf = (rating?: CeeRating) => n.outlets.filter((o) => o.rating === rating && used.has(o.id)).length;
  const power = n.medium === 'power';
  if ((power && count32 < usedOf(32)) || count16 < usedOf(power ? 16 : undefined)) return false;
  execute('Anschlüsse ändern', (d) => {
    setOutletCounts(d, nodeId, count32, count16, newId);
  });
  return true;
}

export function setDistributorInput(nodeId: string, rating: CeeRating): void {
  execute('Eingang ändern', (d) => {
    const n = d.nodes.find((x) => x.id === nodeId);
    if (n?.type === 'distributor') n.inputRating = rating;
  });
}

/** Removes all own vertices (straight line); a parallel cable keeps following. */
export function straightenCable(segmentId: string): void {
  execute('Leitung gerade ziehen', (d) => {
    const s = d.segments.find((x) => x.id === segmentId);
    if (s) s.vertices = [];
  });
}

/** A parallel cable gets its current line as own vertices and stops following. */
export function detachParallel(segmentId: string): void {
  const p = project();
  if (!p) return;
  const route = buildNetworkIndex(p).routes.get(segmentId) ?? [];
  execute('Eigene Linie', (d) => {
    const s = d.segments.find((x) => x.id === segmentId);
    if (s) materialize(s, route);
  });
}

// ---------------------------------------------------------------------------------------------
// Items (stand editor). Positions are stand-local: see domain/items/frame.ts.

export interface ItemMove {
  id: string;
  center: Vec2;
  /** Turn in stand-local terms (radians). */
  angle: number;
}

/** Places an item in a stand. Returns its id, or null for an unknown stand or entry. */
export function addItem(standId: string, entryId: string, center: Vec2, angle: number): string | null {
  const p = project();
  const frame = p && standFrame(p, standId);
  const entry = p && findItemEntry(p, entryId);
  const stand = p?.stands.find((s) => s.id === standId);
  if (!p || !frame || !entry || !stand || !itemAllowedIn(entry, stand.kind)) return null;
  const at = itemPlacementIn(p, frame, center, angle);
  if (!at) return null;
  const id = newId();
  execute('Item setzen', (d) => {
    d.items.push({ id, catalogId: entryId, ...at });
  });
  return id;
}

/** Moves and/or turns items; each belongs afterwards to the tent its centre lies in. */
export function moveItems(standId: string, moves: readonly ItemMove[], label = 'Items verschieben'): void {
  const p = project();
  const frame = p && standFrame(p, standId);
  if (!p || !frame || moves.length === 0) return;
  const placed = new Map(moves.map((m) => [m.id, itemPlacementIn(p, frame, m.center, m.angle)]));
  execute(label, (d) => {
    for (const item of d.items) {
      const at = placed.get(item.id);
      if (!at) continue;
      item.footprintId = at.footprintId;
      item.local = at.local;
      item.quarterTurns = at.quarterTurns;
      if (at.skew) item.skew = at.skew;
      else delete item.skew;
    }
  });
}

/** Turns items by 90° about their own centres. */
export function rotateItems(standId: string, ids: readonly string[]): void {
  const p = project();
  const frame = p && standFrame(p, standId);
  if (!p || !frame) return;
  const wanted = new Set(ids);
  const moves = standItems(p, frame)
    .filter((i) => wanted.has(i.item.id))
    .map((i) => ({ id: i.item.id, center: i.center, angle: i.angle + Math.PI / 2 }));
  moveItems(standId, moves, 'Items drehen');
}

export function deleteItems(ids: readonly string[]): void {
  if (ids.length === 0) return;
  const wanted = new Set(ids);
  execute(ids.length === 1 ? 'Item löschen' : 'Items löschen', (d) => {
    d.items = d.items.filter((i) => !wanted.has(i.id));
  });
}

/** Copies items, shifted by `offset` (stand-local), with their consumers. Returns the new ids. */
export function duplicateItems(standId: string, ids: readonly string[], offset: Vec2): string[] {
  const p = project();
  const frame = p && standFrame(p, standId);
  if (!p || !frame) return [];
  const wanted = new Set(ids);
  const copies = standItems(p, frame)
    .filter((i) => wanted.has(i.item.id))
    .map((i) => ({ source: i.item, id: newId(), at: itemPlacementIn(p, frame, add(i.center, offset), i.angle) }));
  if (copies.length === 0) return [];
  execute('Items duplizieren', (d) => {
    for (const c of copies) {
      if (!c.at) continue;
      const copy: ItemInstance = { ...structuredClone(c.source), id: c.id, ...c.at };
      if (!c.at.skew) delete copy.skew;
      d.items.push(copy);
      const consumer = p.nodes.find((n) => n.type === 'consumer' && n.itemId === c.source.id);
      if (consumer?.type === 'consumer') {
        d.nodes.push({ ...structuredClone(consumer), id: newId(), itemId: c.id, anchor: { footprintId: c.at.footprintId, local: c.at.local } });
      }
    }
  });
  return copies.map((c) => c.id);
}

/** Per-object size of a free area; `null` returns to the catalog size. */
export function setItemSize(id: string, size: { width: number; depth: number } | null): void {
  execute('Maße ändern', (d) => {
    const item = d.items.find((i) => i.id === id);
    if (!item) return;
    if (size) item.size = { width: size.width, depth: size.depth };
    else delete item.size;
  });
}

const itemEntryFrom = (e: ItemEntryDraft) => ({
  name: e.name.trim(),
  width: e.width,
  depth: e.depth,
  symbol: 'box',
  ...(e.consumer ? { consumer: { demandKw: e.consumer.demandKw, plug: e.consumer.plug } } : {}),
});

export function addItemEntry(entry: ItemEntryDraft): string {
  const id = newId();
  execute('Katalogeintrag anlegen', (d) => {
    d.catalogs.items.push({ id, ...itemEntryFrom(entry) });
  });
  return id;
}

/** Updates an own item entry; items of it get or lose their consumer accordingly. */
export function updateItemEntry(id: string, entry: ItemEntryDraft): void {
  if (isBuiltinEntryId(id)) return;
  execute('Katalogeintrag ändern', (d) => {
    const i = d.catalogs.items.findIndex((x) => x.id === id);
    if (i >= 0) d.catalogs.items[i] = { id, ...itemEntryFrom(entry) };
  });
}

/** Deletes an own item entry that no item uses. Returns false otherwise. */
export function deleteItemEntry(id: string): boolean {
  const p = project();
  if (!p || isBuiltinEntryId(id) || itemsUsingEntry(p, id).length > 0) return false;
  execute('Katalogeintrag löschen', (d) => {
    d.catalogs.items = d.catalogs.items.filter((e) => e.id !== id);
  });
  return true;
}

// ---------------------------------------------------------------------------------------------
// Permit plans (stage 11)

/** Today as YYYY-MM-DD in local time. */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Adds a plan sheet centred on the plan content; returns its id. */
export function addPlanSheet(kind: SheetKind): string {
  const p = project();
  if (!p) return '';
  const sheet = newSheet(newId(), kind, p, today());
  execute('Planblatt anlegen', (d) => {
    d.permit.sheets.push(sheet);
  });
  return sheet.id;
}

export type SheetPatch = Partial<Omit<PlanSheet, 'id'>>;

export function updatePlanSheet(id: string, patch: SheetPatch, label = 'Planblatt ändern'): void {
  const sheet = project()?.permit.sheets.find((s) => s.id === id);
  if (!sheet) return;
  const changed = (Object.keys(patch) as (keyof SheetPatch)[]).some((k) => JSON.stringify(patch[k]) !== JSON.stringify(sheet[k]));
  if (!changed) return;
  execute(label, (d) => {
    const s = d.permit.sheets.find((x) => x.id === id);
    if (s) Object.assign(s, patch);
  });
}

export function deletePlanSheet(id: string): void {
  execute('Planblatt löschen', (d) => {
    d.permit.sheets = d.permit.sheets.filter((s) => s.id !== id);
  });
}

export function updatePermitInfo(patch: Partial<PermitInfo>): void {
  execute('Planetikett ändern', (d) => {
    Object.assign(d.permit.info, patch);
    // Cleared counts are removed, not stored as undefined.
    if (d.permit.info.visitors === undefined) delete d.permit.info.visitors;
    if (d.permit.info.staff === undefined) delete d.permit.info.staff;
  });
}

// ---------------------------------------------------------------------------------------------
// Safety objects and staff (stage 12)

const ADD_LABEL: Record<SafetyObject['type'], string> = {
  area: 'Fläche zeichnen',
  boundary: 'Begrenzung zeichnen',
  exit: 'Notausgang setzen',
  symbol: 'Symbol setzen',
  dimension: 'Bemaßung setzen',
  label: 'Beschriftung setzen',
};

export type SafetyDraft = SafetyObject extends infer T ? (T extends SafetyObject ? Omit<T, 'id'> : never) : never;

/** "Notausgang 3": the next number not taken by another exit's name. */
function nextExitName(p: Project): string {
  const taken = new Set(p.safety.flatMap((x) => (x.type === 'exit' ? [x.name.trim()] : [])));
  let n = p.safety.filter((x) => x.type === 'exit').length + 1;
  while (taken.has(`${EXIT_LABEL} ${n}`)) n++;
  return `${EXIT_LABEL} ${n}`;
}

/** Adds a safety object; a new exit without a name is numbered ("Notausgang 3"). Returns its id. */
export function addSafetyObject(draft: SafetyDraft): string {
  const p = project();
  if (!p) return '';
  const id = newId();
  let o = { ...draft, id } as SafetyObject;
  if (o.type === 'exit' && !o.name.trim()) o = { ...o, name: nextExitName(p) };
  execute(ADD_LABEL[o.type], (d) => {
    d.safety.push(cloneSafety(o));
  });
  return id;
}

/**
 * Opens a fence element as Notausgang: joins a single-element exit next to it (two elements at
 * most) or creates a new one. Returns the id of the exit the element belongs to.
 */
export function openFenceExit(hit: ElementHit): string | null {
  const p = project();
  if (!p) return null;
  const plan = planFenceExit(p, hit);
  if (plan.type === 'existing') return plan.id;
  if (plan.type === 'extend') {
    execute('Notausgang verbreitern', (d) => {
      const e = d.safety.find((x) => x.id === plan.id);
      if (e?.type === 'exit' && e.form === 'fence') {
        e.elementIndex = plan.elementIndex;
        e.count = 2;
      }
    });
    return plan.id;
  }
  return addSafetyObject({ type: 'exit', form: 'fence', name: '', runId: plan.runId, elementIndex: plan.elementIndex, count: 1, side: plan.side });
}

/** A partial change of one kind of safety object. */
export type SafetyPatch = SafetyObject extends infer T ? (T extends SafetyObject ? Partial<Omit<T, 'id' | 'type'>> : never) : never;

/** Changes fields of a safety object (undefined removes a field); nothing happens if nothing changes. */
export function updateSafetyObject(id: string, patch: SafetyPatch, label = 'Ändern'): void {
  const o = project()?.safety.find((x) => x.id === id);
  if (!o) return;
  const changed = Object.entries(patch).some(([k, v]) => JSON.stringify(v) !== JSON.stringify((o as unknown as Record<string, unknown>)[k]));
  if (!changed) return;
  execute(label, (d) => {
    const t = d.safety.find((x) => x.id === id);
    if (!t) return;
    Object.assign(t, JSON.parse(JSON.stringify(patch)));
    // A field set to undefined is removed (e.g. `attached` when a sign is detached).
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (t as unknown as Record<string, unknown>)[k];
  });
}

/** Mitwirkende of a stand, stage or single area; null or 0 removes the entry. */
export function setStaff(ownerId: string, staff: number | null): void {
  const p = project();
  const current = p?.stands.find((s) => s.id === ownerId)?.staff ?? p?.footprints.find((f) => f.id === ownerId)?.staff;
  const next = staff && staff > 0 ? Math.round(staff) : undefined;
  if (current === next) return;
  execute('Mitwirkende ändern', (d) => {
    const owner = d.stands.find((s) => s.id === ownerId) ?? d.footprints.find((f) => f.id === ownerId);
    if (!owner) return;
    if (next === undefined) delete owner.staff;
    else owner.staff = next;
  });
}
