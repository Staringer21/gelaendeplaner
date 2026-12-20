import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { DEG, projectWith, stand, tent } from '../testUtils';
import {
  alignToStand,
  applyDelete,
  applyDetach,
  applyJoin,
  checkJoin,
  standIntegrity,
  suggestAttach,
  touchComponents,
} from './grouping';
import { makeShape } from '../footprints/shapes';

const ids = () => {
  let n = 0;
  return () => `new${++n}`;
};

describe('touchComponents', () => {
  it('connects rectangles within 2 cm and separates the rest', () => {
    const sq = (id: string, x: number) => makeShape(id, { center: [x, 0], rotation: 0 }, 3, 3);
    expect(touchComponents([sq('a', 0), sq('b', 3.015), sq('c', 6.1)])).toEqual([['a', 'b'], ['c']]);
  });
});

describe('checkJoin', () => {
  it('accepts touching, right-angled tents', () => {
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(3, 0, { id: 'b', rotation: 90 * DEG })]);
    const r = checkJoin(p, ['a', 'b']);
    expect(r).toEqual({ ok: true, plan: { footprintIds: ['a', 'b'], standIds: [], named: [], kind: 'stand' } });
  });

  it('accepts a single tent', () => {
    expect(checkJoin(projectWith([tent(0, 0, { id: 'a' })]), ['a']).ok).toBe(true);
  });

  it('rejects tents that do not touch', () => {
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(3.5, 0, { id: 'b' })]);
    expect(checkJoin(p, ['a', 'b'])).toEqual({ ok: false, problem: 'not-connected' });
  });

  it('rejects skewed tents', () => {
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(3.2, 0, { id: 'b', rotation: 10 * DEG })]);
    expect(checkJoin(p, ['a', 'b'])).toEqual({ ok: false, problem: 'not-right-angled' });
  });

  it('rejects pitches', () => {
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(5, 0, { id: 'b', kind: 'pitch', catalogId: 'builtin:pitch-foodtruck' })]);
    expect(checkJoin(p, ['a', 'b'])).toEqual({ ok: false, problem: 'not-tent' });
  });

  it('never joins zones: each is a stand of its own, with its fixed colour', () => {
    const wc = (id: string, x: number) => tent(x, 0, { id, kind: 'wc', catalogId: 'builtin:wc-area' });
    const p = projectWith([wc('w1', 0), wc('w2', 6), tent(-4.5, 0, { id: 't' })]);
    expect(checkJoin(p, ['w1', 'w2'])).toEqual({ ok: false, problem: 'zone' });
    expect(checkJoin(p, ['w1', 't'])).toEqual({ ok: false, problem: 'mixed' });
    const r = checkJoin(p, ['w1']);
    expect(r).toEqual({ ok: true, plan: { footprintIds: ['w1'], standIds: [], named: [], kind: 'wc' } });
    if (!r.ok) throw new Error();
    const next = produce(p, (d) => {
      applyJoin(d, r.plan, 'W', 'WC Nord');
    });
    expect(next.stands[0]).toMatchObject({ kind: 'wc', color: '#5c9ead', name: 'WC Nord' });
  });

  it('pulls in whole stands of selected tents', () => {
    const p = projectWith(
      [tent(0, 0, { id: 'a' }), tent(3, 0, { id: 'b' }), tent(6, 0, { id: 'c' })],
      [stand('s1', ['a', 'b'], 'Crêpes')],
    );
    const r = checkJoin(p, ['b', 'c']);
    expect(r).toEqual({
      ok: true,
      plan: { footprintIds: ['a', 'b', 'c'], standIds: ['s1'], named: [{ id: 's1', name: 'Crêpes' }], kind: 'stand' },
    });
  });
});

describe('applyJoin', () => {
  it('creates a new stand with the largest tent as reference', () => {
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(4.5, 0, { id: 'b', catalogId: 'builtin:tent-6x3' })]);
    const r = checkJoin(p, ['a', 'b']);
    if (!r.ok) throw new Error();
    const next = produce(p, (d) => {
      applyJoin(d, r.plan, 'S');
    });
    expect(next.stands).toEqual([{ id: 'S', kind: 'stand', footprintIds: ['a', 'b'], referenceFootprintId: 'b', color: '#e07a5f' }]);
    expect(next.footprints.map((f) => f.standId)).toEqual(['S', 'S']);
  });

  it('merges stands into the largest and keeps the chosen name', () => {
    const p = projectWith(
      [tent(0, 0, { id: 'a' }), tent(3, 0, { id: 'b' }), tent(6, 0, { id: 'c' })],
      [stand('big', ['a', 'b'], 'Bier'), stand('small', ['c'], 'Wein')],
    );
    const r = checkJoin(p, ['b', 'c']);
    if (!r.ok) throw new Error();
    expect(r.plan.named.map((n) => n.name)).toEqual(['Bier', 'Wein']);
    const next = produce(p, (d) => {
      applyJoin(d, r.plan, 'unused', 'Wein');
    });
    expect(next.stands).toHaveLength(1);
    expect(next.stands[0]).toMatchObject({ id: 'big', name: 'Wein', footprintIds: ['a', 'b', 'c'] });
    expect(next.footprints.every((f) => f.standId === 'big')).toBe(true);
  });
});

describe('applyDetach', () => {
  // a - b - c - d in a row; detaching b leaves [a] and [c, d].
  const row = () =>
    projectWith(
      [tent(0, 0, { id: 'a' }), tent(3, 0, { id: 'b' }), tent(6, 0, { id: 'c' }), tent(9, 0, { id: 'd' })],
      [stand('s', ['a', 'b', 'c', 'd'], 'Markt')],
    );

  it('lets the larger part keep name and id, the smaller becomes an unnamed stand', () => {
    const next = produce(row(), (d) => {
      applyDetach(d, ['b'], ids());
    });
    expect(next.stands).toEqual([
      { id: 's', kind: 'stand', name: 'Markt', footprintIds: ['c', 'd'], referenceFootprintId: 'c', color: '#e07a5f' },
      { id: 'new1', kind: 'stand', footprintIds: ['a'], referenceFootprintId: 'a', color: '#3d85c6' },
    ]);
    expect(next.footprints.find((f) => f.id === 'b')!.standId).toBeUndefined();
    expect(next.footprints.find((f) => f.id === 'a')!.standId).toBe('new1');
  });

  it('removes a stand without tents', () => {
    const next = produce(row(), (d) => {
      applyDetach(d, ['a', 'b', 'c', 'd'], ids());
    });
    expect(next.stands).toEqual([]);
    expect(next.footprints.every((f) => f.standId === undefined)).toBe(true);
  });

  it('deletes footprints and splits the stand the same way', () => {
    const next = produce(row(), (d) => {
      applyDelete(d, ['c'], ids());
    });
    expect(next.footprints.map((f) => f.id)).toEqual(['a', 'b', 'd']);
    expect(next.stands.map((s) => [s.id, s.footprintIds])).toEqual([
      ['s', ['a', 'b']],
      ['new1', ['d']],
    ]);
  });
});

describe('standIntegrity', () => {
  it('reports a stand that no longer hangs together', () => {
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(10, 0, { id: 'b' })], [stand('s', ['a', 'b'])]);
    expect(standIntegrity(p, p.stands[0]!)).toEqual({ connected: false, rightAngled: true });
  });

  it('reports a skewed tent', () => {
    const p = projectWith(
      [tent(0, 0, { id: 'a' }), tent(3.3, 0, { id: 'b', rotation: 3 * DEG })],
      [stand('s', ['a', 'b'])],
    );
    expect(standIntegrity(p, p.stands[0]!).rightAngled).toBe(false);
  });
});

describe('suggestAttach', () => {
  const base = (newTentRotation = 0) =>
    projectWith(
      [tent(0, 0, { id: 'a' }), tent(3, 0, { id: 'b' }), tent(6, 0, { id: 'n', rotation: newTentRotation })],
      [stand('s', ['a', 'b'], 'Pommes')],
    );

  it('suggests the touching stand', () => {
    expect(suggestAttach(base(), 'n')).toEqual({ standId: 's', rotationDelta: 0 });
  });

  it('offers a rotation when the tent is skewed', () => {
    // A slightly rotated 3 x 3 tent at x = 6.2 still touches b at its corners.
    const p = projectWith(
      [tent(0, 0, { id: 'a' }), tent(3, 0, { id: 'b' }), tent(6.1, 0, { id: 'n', rotation: 4 * DEG })],
      [stand('s', ['a', 'b'])],
    );
    const s = suggestAttach(p, 'n');
    expect(s?.standId).toBe('s');
    expect(s?.rotationDelta).toBeCloseTo(-4 * DEG, 12);
  });

  it('returns null for tents in a stand, pitches and loose tents', () => {
    expect(suggestAttach(base(), 'a')).toBeNull();
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(10, 0, { id: 'n' })], [stand('s', ['a'])]);
    expect(suggestAttach(p, 'n')).toBeNull();
  });
});

describe('alignToStand', () => {
  it('rotates a skewed tent onto the stand angle and docks it', () => {
    const p = projectWith(
      [tent(0, 0, { id: 'a' }), tent(3, 0, { id: 'b' }), tent(6.1, 0.1, { id: 'n', rotation: 4 * DEG })],
      [stand('s', ['a', 'b'])],
    );
    const pl = alignToStand(p, 'n', 's', -4 * DEG)!;
    expect(pl.rotation).toBeCloseTo(0, 12);
    expect(pl.center[0]).toBeCloseTo(6, 9);
    expect(pl.center[1]).toBeCloseTo(0, 9);
  });
});
