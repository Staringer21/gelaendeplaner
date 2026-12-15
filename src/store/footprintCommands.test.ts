import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../domain/project';
import { DEG } from '../domain/testUtils';
import {
  addFootprintEntry,
  attachToStand,
  deleteFootprintEntry,
  deleteFootprints,
  detachFromStand,
  duplicateFootprints,
  importFootprintEntries,
  joinStand,
  placeFootprint,
  renameStand,
  setFootprintSize,
  setPlacements,
  updateFootprintEntry,
} from './commands';
import { useProjectStore } from './projectStore';
import { pruneTargets, selectedFootprintIds, targetForFootprint, useSelection } from './selection';

const store = () => useProjectStore.getState();
const p = () => store().project!;
const at = (x: number, y = 0, rotation = 0) => ({ center: [x, y] as [number, number], rotation });

beforeEach(() => store().load(createEmptyProject('p', 'Test')));

describe('footprint commands', () => {
  it('places tents and pitches from the catalog', () => {
    const t = placeFootprint('builtin:tent-3x3', at(0))!;
    const f = placeFootprint('builtin:pitch-foodtruck', at(10))!;
    expect(p().footprints.map((x) => [x.id, x.kind])).toEqual([
      [t, 'tent'],
      [f, 'pitch'],
    ]);
    expect(placeFootprint('unknown', at(0))).toBeNull();
    expect(store().history.past.at(-1)?.label).toBe('Stellplatz setzen');
  });

  it('moves several footprints in one undo step', () => {
    const a = placeFootprint('builtin:tent-3x3', at(0))!;
    const b = placeFootprint('builtin:tent-3x3', at(3))!;
    setPlacements(new Map([[a, at(10)], [b, at(13)]]));
    expect(p().footprints.map((f) => f.placement.center[0])).toEqual([10, 13]);
    store().undo();
    expect(p().footprints.map((f) => f.placement.center[0])).toEqual([0, 3]);
  });

  it('only gives pitches individual sizes', () => {
    const t = placeFootprint('builtin:tent-3x3', at(0))!;
    const f = placeFootprint('builtin:pitch-foodtruck', at(10))!;
    setFootprintSize(t, { width: 5, depth: 5 });
    setFootprintSize(f, { width: 8.5, depth: 2.4 });
    expect(p().footprints.map((x) => x.size)).toEqual([undefined, { width: 8.5, depth: 2.4 }]);
    setFootprintSize(f, null);
    expect(p().footprints[1]!.size).toBeUndefined();
  });

  it('joins, renames and detaches stands', () => {
    const a = placeFootprint('builtin:tent-3x3', at(0))!;
    const b = placeFootprint('builtin:tent-3x3', at(3))!;
    const s = joinStand([a, b])!;
    renameStand(s, '  Waffeln ');
    expect(p().stands).toEqual([{ id: s, kind: 'stand', footprintIds: [a, b], referenceFootprintId: a, name: 'Waffeln', color: '#e07a5f' }]);
    detachFromStand([b]);
    expect(p().stands[0]!.footprintIds).toEqual([a]);
    expect(p().footprints[1]!.standId).toBeUndefined();
  });

  it('refuses to join tents that do not touch', () => {
    const a = placeFootprint('builtin:tent-3x3', at(0))!;
    const b = placeFootprint('builtin:tent-3x3', at(5))!;
    expect(joinStand([a, b])).toBeNull();
    expect(p().stands).toEqual([]);
  });

  it('rotates and attaches a skewed tent in one step', () => {
    const a = placeFootprint('builtin:tent-3x3', at(0))!;
    const s = joinStand([a])!;
    const n = placeFootprint('builtin:tent-3x3', at(3.05, 0, 4 * DEG))!;
    expect(attachToStand(n, s, at(3, 0, 0))).toBe(true);
    expect(p().stands[0]!.footprintIds).toEqual([a, n]);
    store().undo();
    expect(p().footprints[1]!.placement.rotation).toBeCloseTo(4 * DEG, 12);
    expect(p().stands[0]!.footprintIds).toEqual([a]);
  });

  it('duplicates whole stands as new unnamed stands', () => {
    const a = placeFootprint('builtin:tent-3x3', at(0))!;
    const b = placeFootprint('builtin:tent-3x3', at(3))!;
    const s = joinStand([a, b], undefined)!;
    renameStand(s, 'Original');
    const copies = duplicateFootprints([a, b], [0, 10]);
    expect(copies).toHaveLength(2);
    expect(p().stands).toHaveLength(2);
    expect(p().stands[1]).toMatchObject({ footprintIds: copies });
    expect(p().stands[1]!.name).toBeUndefined();
    expect(p().footprints[2]!.placement.center).toEqual([0, 10]);
  });

  it('deletes footprints and cleans up stands', () => {
    const a = placeFootprint('builtin:tent-3x3', at(0))!;
    joinStand([a]);
    deleteFootprints([a]);
    expect(p().footprints).toEqual([]);
    expect(p().stands).toEqual([]);
  });
});

describe('catalog commands', () => {
  const draft = { name: 'Pagode 5 × 5', kind: 'tent' as const, width: 5, depth: 5, color: '#ffffff' };

  it('adds, updates and deletes own entries', () => {
    const id = addFootprintEntry(draft);
    updateFootprintEntry(id, { ...draft, width: 6 });
    expect(p().catalogs.footprints[0]).toMatchObject({ id, width: 6 });
    expect(deleteFootprintEntry(id)).toBe(true);
    expect(p().catalogs.footprints).toEqual([]);
  });

  it('keeps entries that are in use and their kind', () => {
    const id = addFootprintEntry(draft);
    placeFootprint(id, at(0));
    updateFootprintEntry(id, { ...draft, kind: 'pitch' });
    expect(p().catalogs.footprints[0]!.kind).toBe('tent');
    expect(deleteFootprintEntry(id)).toBe(false);
  });

  it('never changes built-in entries', () => {
    expect(deleteFootprintEntry('builtin:tent-3x3')).toBe(false);
  });

  it('imports entries, renaming id clashes and skipping identical ones', () => {
    const id = addFootprintEntry(draft);
    const existing = p().catalogs.footprints[0]!;
    const added = importFootprintEntries([
      existing,
      { ...existing, name: 'Andere' },
      { ...draft, id: 'fresh' },
    ]);
    expect(added).toBe(2);
    const ids = p().catalogs.footprints.map((e) => e.id);
    expect(ids[0]).toBe(id);
    expect(ids).toContain('fresh');
    expect(new Set(ids).size).toBe(3);
  });
});

describe('selection helpers', () => {
  it('selects the stand for a tent in a stand, else the footprint', () => {
    const a = placeFootprint('builtin:tent-3x3', at(0))!;
    const b = placeFootprint('builtin:tent-3x3', at(10))!;
    const s = joinStand([a])!;
    expect(targetForFootprint(p(), a)).toEqual({ type: 'stand', id: s });
    expect(targetForFootprint(p(), b)).toEqual({ type: 'footprint', id: b });
    expect(selectedFootprintIds(p(), [{ type: 'stand', id: s }, { type: 'footprint', id: b }])).toEqual([a, b]);
  });

  it('prunes targets after undo', () => {
    const a = placeFootprint('builtin:tent-3x3', at(0))!;
    useSelection.getState().set([{ type: 'footprint', id: a }]);
    store().undo();
    expect(useSelection.getState().targets).toEqual([]);
    expect(pruneTargets(p(), [{ type: 'stand', id: 'x' }])).toEqual([]);
  });
});
