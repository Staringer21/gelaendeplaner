import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../domain/project';
import { renameProject, setHomeView } from './commands';
import { useProjectStore } from './projectStore';

const store = () => useProjectStore.getState();

describe('project store', () => {
  beforeEach(() => {
    store().load(createEmptyProject('p1', 'Alt'));
  });

  it('renames with undo and redo', () => {
    renameProject('  Neu  ');
    expect(store().project?.name).toBe('Neu');
    expect(store().history.past.at(-1)?.label).toBe('Projekt umbenennen');

    store().undo();
    expect(store().project?.name).toBe('Alt');
    store().redo();
    expect(store().project?.name).toBe('Neu');
  });

  it('ignores empty names', () => {
    const before = store().revision;
    renameProject('   ');
    expect(store().project?.name).toBe('Alt');
    expect(store().revision).toBe(before);
  });

  it('bumps the revision on edit, undo and redo only', () => {
    const r0 = store().revision;
    setHomeView({ center: [1, 2], resolution: 0.5 });
    expect(store().revision).toBe(r0 + 1);
    store().undo();
    store().redo();
    expect(store().revision).toBe(r0 + 3);
    store().undo();
    store().undo(); // nothing left
    expect(store().revision).toBe(r0 + 4);
  });

  it('stores the home view', () => {
    setHomeView({ center: [513000, 5402000], resolution: 0.25 });
    expect(store().project?.settings.homeView).toEqual({ center: [513000, 5402000], resolution: 0.25 });
  });

  it('clears history on load', () => {
    renameProject('X');
    store().load(createEmptyProject('p2', 'Anderes'));
    expect(store().history.past).toHaveLength(0);
  });
});
