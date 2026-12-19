import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../domain/project';
import { addSafetyObject, deleteSelection, duplicateSelection, setStaff, transformSelection, updateSafetyObject } from './commands';
import { useProjectStore } from './projectStore';
import { pruneTargets } from './selection';

const store = () => useProjectStore.getState();
const p = () => store().project!;

beforeEach(() => store().load(createEmptyProject('p', 'Test')));

describe('safety commands', () => {
  it('numbers new exits per kind and undoes in single steps', () => {
    const a = addSafetyObject({ type: 'exit', kind: 'notausgang', name: '', position: [0, 0], direction: 0, width: 2.4 });
    addSafetyObject({ type: 'exit', kind: 'notausgang', name: '', position: [5, 0], direction: 0, width: 2.4 });
    addSafetyObject({ type: 'exit', kind: 'tor', name: '', position: [9, 0], direction: 0, width: 4 });
    expect(p().safety.map((o) => (o.type === 'exit' ? o.name : ''))).toEqual(['Notausgang 1', 'Notausgang 2', 'Tor 1']);
    expect(store().history.past.at(-1)?.label).toBe('Ausgang setzen');
    updateSafetyObject(a, { width: 3 }, 'Breite ändern');
    expect(p().safety[0]).toMatchObject({ width: 3 });
    const steps = store().history.past.length;
    updateSafetyObject(a, { width: 3 });
    expect(store().history.past.length).toBe(steps);
    store().undo();
    expect(p().safety[0]).toMatchObject({ width: 2.4 });
  });

  it('moves, copies and deletes safety objects and prunes the selection', () => {
    const r = addSafetyObject({ type: 'route', name: '', points: [[0, 0], [10, 0]], width: 3 });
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
