import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../domain/project';
import {
  addSafetyObject,
  deleteSelection,
  duplicateSelection,
  openFenceExit,
  setFenceBoundary,
  setFenceGeometry,
  setStaff,
  transformSelection,
  updateSafetyObject,
} from './commands';
import { useProjectStore } from './projectStore';
import { pruneTargets } from './selection';

const store = () => useProjectStore.getState();
const p = () => store().project!;

beforeEach(() => store().load(createEmptyProject('p', 'Test')));

describe('safety commands', () => {
  const corridor = (x: number, width = 2.4) =>
    addSafetyObject({ type: 'exit', form: 'corridor', name: '', points: [[x, 0], [x, 5]], width, arrow: Math.PI / 2 });

  it('numbers new exits and undoes in single steps', () => {
    const a = corridor(0);
    corridor(5);
    addSafetyObject({ type: 'exit', form: 'corridor', name: 'Tor Süd', points: [[9, 0], [9, 5]], width: 4, arrow: 0 });
    corridor(12);
    expect(p().safety.map((o) => (o.type === 'exit' ? o.name : ''))).toEqual(['Notausgang 1', 'Notausgang 2', 'Tor Süd', 'Notausgang 4']);
    expect(store().history.past.at(-1)?.label).toBe('Notausgang setzen');
    updateSafetyObject(a, { width: 3 }, 'Breite ändern');
    expect(p().safety[0]).toMatchObject({ width: 3 });
    const steps = store().history.past.length;
    updateSafetyObject(a, { width: 3 });
    expect(store().history.past.length).toBe(steps);
    store().undo();
    expect(p().safety[0]).toMatchObject({ width: 2.4 });
  });

  it('moves, copies and deletes safety objects and prunes the selection', () => {
    const r = addSafetyObject({ type: 'exit', form: 'corridor', name: '', points: [[0, 0], [10, 0]], width: 3, arrow: 0 });
    const route = p().safety[0]!;
    transformSelection(new Map(), new Map(), 'Verschieben', undefined, new Map([[r, { ...route, points: [[0, 5], [10, 5]] }]]));
    expect(p().safety[0]).toMatchObject({ points: [[0, 5], [10, 5]] });
    const copies = duplicateSelection([], [], [20, 0], [r]);
    expect(copies.safety).toHaveLength(1);
    expect(p().safety[1]).toMatchObject({ points: [[20, 5], [30, 5]] });
    deleteSelection([], [], [], [], [r]);
    expect(p().safety.map((o) => o.id)).toEqual(copies.safety);
    expect(pruneTargets(p(), [{ type: 'safety', id: r }])).toEqual([]);
  });

  it('opens fence elements as exits of at most two elements and keeps them with the fence', () => {
    const project = createEmptyProject('p', 'Test');
    project.fences = [{ id: 'f', start: [0, 0], direction: 0, count: 6, rollers: [] }];
    store().load(project);
    const id = openFenceExit({ runId: 'f', elementIndex: 2, side: 1 })!;
    expect(p().safety[0]).toMatchObject({ id, form: 'fence', name: 'Notausgang 1', elementIndex: 2, count: 1 });
    expect(openFenceExit({ runId: 'f', elementIndex: 3, side: 1 })).toBe(id);
    expect(p().safety[0]).toMatchObject({ elementIndex: 2, count: 2 });
    expect(store().history.past.at(-1)?.label).toBe('Notausgang verbreitern');
    // A third element starts a new exit.
    openFenceExit({ runId: 'f', elementIndex: 4, side: 1 });
    expect(p().safety).toHaveLength(2);
    // Copying the fence copies its exits; deleting it deletes them.
    const copies = duplicateSelection([], ['f'], [0, 10]);
    expect(p().safety.filter((o) => o.type === 'exit' && o.form === 'fence' && o.runId === copies.fences[0])).toHaveLength(2);
    deleteSelection([], ['f']);
    expect(p().safety.every((o) => o.type === 'exit' && o.form === 'fence' && o.runId === copies.fences[0])).toBe(true);
    // Shortening the copy drops the exit that falls off.
    const run = p().fences[0]!;
    setFenceGeometry(new Map([[run.id, { start: run.start, direction: run.direction, count: 4, rollers: [] }]]));
    expect(p().safety).toHaveLength(1);
  });

  it('marks fences as Außenbegrenzung', () => {
    const project = createEmptyProject('p', 'Test');
    project.fences = [{ id: 'f', start: [0, 0], direction: 0, count: 2, rollers: [] }];
    store().load(project);
    setFenceBoundary(['f'], true);
    expect(p().fences[0]!.boundary).toBe(true);
    setFenceBoundary(['f'], false);
    expect(p().fences[0]).not.toHaveProperty('boundary');
  });

  it('moves, copies and deletes attached extinguishers with their footprint', () => {
    const project = createEmptyProject('p', 'Test');
    project.footprints = [{ id: 't', kind: 'tent', catalogId: 'builtin:tent-3x3', placement: { center: [0, 0], rotation: 0 } }];
    store().load(project);
    const x = addSafetyObject({ type: 'symbol', kind: 'extinguisherAbc', attached: { footprintId: 't', local: [1.5, 0] }, note: '' });
    const copies = duplicateSelection(['t'], [], [10, 0]);
    expect(p().safety.map((o) => (o.type === 'symbol' ? o.attached?.footprintId : null))).toEqual(['t', copies.footprints[0]]);
    // Copied alone, it becomes a free sign next to the original.
    const alone = duplicateSelection([], [], [0, 5], [x]);
    expect(p().safety.find((o) => o.id === alone.safety[0])).toMatchObject({ position: [1.5, 5] });
    updateSafetyObject(x, { attached: undefined, position: [7, 7] }, 'Lösen');
    expect(p().safety[0]).not.toHaveProperty('attached');
    store().undo();
    deleteSelection(['t'], []);
    expect(p().safety.some((o) => o.id === x)).toBe(false);
  });

  it('stores staff on stands and single areas only when set', () => {
    const project = createEmptyProject('p', 'Test');
    project.footprints = [{ id: 'f', kind: 'pitch', catalogId: 'builtin:pitch-foodtruck', placement: { center: [0, 0], rotation: 0 } }];
    store().load(project);
    setStaff('f', 4);
    expect(p().footprints[0]!.staff).toBe(4);
    setStaff('f', null);
    expect(p().footprints[0]).not.toHaveProperty('staff');
  });
});

describe('zones', () => {
  const square: [number, number][] = [[0, 0], [6, 0], [6, 4], [0, 4]];

  it('draws a zone as its own named stand and reshapes it in one undo step', async () => {
    const { addZone, setZoneOutline, addItem } = await import('./commands');
    const standId = addZone('wc', square)!;
    const s = p().stands.find((x) => x.id === standId)!;
    expect(s).toMatchObject({ kind: 'wc', name: 'Toilettenbereich 1', color: '#5c9ead' });
    expect(store().history.past.at(-1)?.label).toBe('Toilettenbereich zeichnen');
    const fp = p().footprints[0]!;
    expect(fp).toMatchObject({ kind: 'wc', standId, outline: [[-3, -2], [3, -2], [3, 2], [-3, 2]] });
    expect(addZone('storage', square)).not.toBeNull();
    expect(p().stands.at(-1)?.name).toBe('Lagerbereich 1');

    // A crossing outline is refused; a valid one changes only the corners.
    expect(setZoneOutline(fp.id, [[0, 0], [6, 4], [6, 0], [0, 4]])).toBe(false);
    expect(setZoneOutline(fp.id, [[0, 0], [8, 0], [8, 4], [0, 4]])).toBe(true);
    expect(p().footprints[0]!.outline).toEqual([[-3, -2], [5, -2], [5, 2], [-3, 2]]);
    expect(p().footprints[0]!.placement).toEqual(fp.placement);
    store().undo();
    expect(p().footprints[0]!.outline).toEqual(fp.outline);

    // Only items that fit the kind of zone go in.
    expect(addItem(standId, 'builtin:item-table', [0, 0], 0)).toBeNull();
    expect(addItem(standId, 'builtin:item-wc', [0, 0], 0)).not.toBeNull();
  });

  it('refuses a polygon that crosses itself', async () => {
    const { addZone } = await import('./commands');
    expect(addZone('custom', [[0, 0], [4, 4], [4, 0], [0, 4]])).toBeNull();
    expect(p().footprints).toEqual([]);
  });

  it('copies a zone with its outline as a new named zone', async () => {
    const { addZone } = await import('./commands');
    addZone('wc', square);
    const fp = p().footprints[0]!;
    const copy = duplicateSelection([fp.id], [], [10, 0]).footprints[0]!;
    const c = p().footprints.find((f) => f.id === copy)!;
    expect(c.outline).toEqual(fp.outline);
    expect(p().stands.find((s) => s.id === c.standId)).toMatchObject({ kind: 'wc', name: 'Toilettenbereich 2' });
  });
});
