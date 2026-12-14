import { describe, expect, it } from 'vitest';
import { applyChange, emptyHistory, HISTORY_LIMIT, redo, undo, type Snapshot } from './history';

interface Doc {
  name: string;
  list: number[];
}

const start = (): Snapshot<Doc> => ({ state: { name: 'a', list: [] }, history: emptyHistory() });

describe('history', () => {
  it('undoes and redoes a change', () => {
    const s0 = start();
    const s1 = applyChange(s0, 'rename', (d) => {
      d.name = 'b';
    });
    expect(s1.state.name).toBe('b');

    const s2 = undo(s1);
    expect(s2.state).toEqual(s0.state);
    expect(s2.history.future).toHaveLength(1);

    const s3 = redo(s2);
    expect(s3.state).toEqual(s1.state);
    expect(s3.history.past).toHaveLength(1);
    expect(s3.history.future).toHaveLength(0);
  });

  it('undoes several steps in reverse order', () => {
    let s = start();
    for (const n of [1, 2, 3]) {
      s = applyChange(s, `push ${n}`, (d) => {
        d.list.push(n);
      });
    }
    s = undo(undo(s));
    expect(s.state.list).toEqual([1]);
    s = redo(s);
    expect(s.state.list).toEqual([1, 2]);
  });

  it('clears the redo stack on a new change', () => {
    let s = applyChange(start(), 'x', (d) => {
      d.name = 'x';
    });
    s = undo(s);
    s = applyChange(s, 'y', (d) => {
      d.name = 'y';
    });
    expect(s.history.future).toHaveLength(0);
    expect(redo(s)).toBe(s);
  });

  it('ignores changes without effect', () => {
    const s0 = start();
    const s1 = applyChange(s0, 'noop', (d) => {
      d.name = 'a';
    });
    expect(s1).toBe(s0);
  });

  it('returns the input when there is nothing to undo or redo', () => {
    const s = start();
    expect(undo(s)).toBe(s);
    expect(redo(s)).toBe(s);
  });

  it('does not mutate earlier states', () => {
    const s0 = start();
    const s1 = applyChange(s0, 'push', (d) => {
      d.list.push(1);
    });
    expect(s0.state.list).toEqual([]);
    expect(Object.isFrozen(s1.state)).toBe(true);
  });

  it('keeps at most HISTORY_LIMIT entries', () => {
    let s = start();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
      s = applyChange(s, 'n', (d) => {
        d.list.push(i);
      });
    }
    expect(s.history.past).toHaveLength(HISTORY_LIMIT);
    expect(s.history.past[0]!.label).toBe('n');
  });
});
