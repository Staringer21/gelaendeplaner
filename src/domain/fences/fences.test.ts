import { describe, expect, it } from 'vitest';
import { makeShape } from '../footprints/shapes';
import { createEmptyProject } from '../project';
import { tent } from '../testUtils';
import { validateProject } from '../validation';
import { fenceCrossings, segmentCrossesShape } from './crossings';
import type { FenceRoller, FenceRun, Project, Vec2 } from '../types';
import { chainOf, fenceChains, fenceGaps, fenceJoints, freeEnds, nearestFreeEnd } from './chains';
import { addRun, copyRuns, deleteRuns, dragFreeEnd, dragKink, reverseChain, setRoller } from './editing';
import { elementCount, elementSegments, footPoints, runEnd, runLength, runTowards } from './geometry';
import { fenceHandles, hitFence, snapToFence } from './hit';
import { chainMaterial, fenceMaterial, runMaterial } from './material';

const L = 3.5;
const DEG = Math.PI / 180;

const close = (a: Vec2, b: Vec2, digits = 9) => {
  expect(a[0]).toBeCloseTo(b[0], digits);
  expect(a[1]).toBeCloseTo(b[1], digits);
};

function run(id: string, start: Vec2, directionDeg: number, count: number, extra: Partial<FenceRun> = {}): FenceRun {
  return { id, start, direction: directionDeg * DEG, count, rollers: [], ...extra };
}

function projectWithFences(...fences: FenceRun[]): Project {
  const p = createEmptyProject('p', 'Test');
  p.fences = fences;
  return p;
}

/** Draws a fence like the tool does: each point after the first adds a run. */
function draw(p: Project, points: Vec2[], opts: { close?: boolean; prefix?: string } = {}): string[] {
  const ids: string[] = [];
  let start = points[0]!;
  points.slice(1).forEach((pt, i) => {
    const t = runTowards(start, pt, L);
    const id = `${opts.prefix ?? 'r'}${i + 1}`;
    const last = i === points.length - 2;
    addRun(p, {
      id,
      start,
      direction: t.direction,
      count: t.count,
      ...(ids.length ? { from: { runId: ids[ids.length - 1]!, side: 'end' as const } } : {}),
      ...(last && opts.close ? { to: { runId: ids[0]!, side: 'start' as const } } : {}),
    });
    ids.push(id);
    start = t.end;
  });
  return ids;
}

const roller = (elementIndex: number, side: FenceRoller['side']): FenceRoller => ({ elementIndex, side });

describe('fence geometry', () => {
  it('rounds the distance to whole elements, at least one', () => {
    expect(elementCount(0, L)).toBe(1);
    expect(elementCount(1, L)).toBe(1);
    expect(elementCount(42.8, L)).toBe(12);
    expect(elementCount(44.5, L)).toBe(13); // nearer to 13 elements (45,50 m) than to 12 (42,00 m)
  });

  it('takes exactly 3.50 m per element: elements are plugged into each other', () => {
    expect(runLength(1, L)).toBeCloseTo(3.5, 12);
    expect(runLength(12, L)).toBeCloseTo(42, 12);
  });

  it('puts the end exactly at start + run length in pointer direction', () => {
    const t = runTowards([0, 0], [30, 30], L);
    expect(t.count).toBe(12);
    close(t.end, [42 * Math.SQRT1_2, 42 * Math.SQRT1_2]);
    expect(t.rest).toBeCloseTo(Math.hypot(30, 30) - 42, 9);
  });

  it('snaps the direction to 15° steps with Shift', () => {
    const t = runTowards([0, 0], [10, 1], L, 15 * DEG);
    expect(t.direction).toBe(0);
    expect(t.count).toBe(3);
    close(t.end, [10.5, 0]);
  });

  it('lists elements end to end and a foot at each joint', () => {
    const r = run('a', [0, 0], 90, 2);
    const seg = elementSegments(r, L);
    close(seg[1]![0], [0, 3.5]);
    close(seg[1]![1], [0, 7]);
    const feet = footPoints(r, L);
    expect(feet).toHaveLength(3);
    close(feet[1]!, [0, 3.5]);
    close(feet[2]!, [0, 7]);
  });
});

describe('fence material', () => {
  it('counts a single run: n + 1 feet, n − 1 clamps', () => {
    expect(runMaterial(run('a', [0, 0], 0, 1), L)).toEqual({ elements: 1, length: 3.5, feet: 2, clamps: 0, rollers: 0 });
    const m = runMaterial(run('a', [0, 0], 0, 12), L);
    expect(m).toMatchObject({ elements: 12, feet: 13, clamps: 11 });
    expect(m.length).toBeCloseTo(42, 9);
  });

  it('shares the foot at a kink and clamps there', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [35, 0],
      [35, 21],
    ]);
    expect(fenceMaterial(p).total).toMatchObject({ elements: 16, feet: 17, clamps: 15 });
  });

  it('has as many feet and clamps as elements in a ring', () => {
    const p = projectWithFences();
    draw(
      p,
      [
        [0, 0],
        [14, 0],
        [14, 7],
        [0, 7],
        [0, 0],
      ],
      { close: true },
    );
    const { chains, total } = fenceMaterial(p);
    expect(chains).toHaveLength(1);
    expect(chains[0]!.chain.closed).toBe(true);
    expect(total).toMatchObject({ elements: 12, feet: 12, clamps: 12 });
  });

  it('drops foot and weight for a wheel at a free end', () => {
    const r = run('a', [0, 0], 0, 3, { rollers: [roller(0, 'start')] });
    expect(runMaterial(r, L)).toMatchObject({ feet: 3, clamps: 2, rollers: 1 });
    const e = run('a', [0, 0], 0, 3, { rollers: [roller(2, 'end')] });
    expect(runMaterial(e, L)).toMatchObject({ feet: 3, clamps: 2, rollers: 1 });
  });

  it('keeps the neighbour foot but drops the clamp for a wheel at an inner joint', () => {
    const r = run('a', [0, 0], 0, 3, { rollers: [roller(1, 'end')] });
    expect(runMaterial(r, L)).toMatchObject({ feet: 4, clamps: 1, rollers: 1 });
  });

  it('drops the foot as well when both sides of a joint have wheels (gate)', () => {
    const r = run('a', [0, 0], 0, 4, { rollers: [roller(1, 'end'), roller(2, 'start')] });
    expect(runMaterial(r, L)).toMatchObject({ feet: 4, clamps: 2, rollers: 2 });
  });

  it('evaluates wheels at joints between runs once, on the joining side', () => {
    const p = projectWithFences();
    const [a, b] = draw(p, [
      [0, 0],
      [7, 0],
      [7, 7],
    ]);
    setRoller(p, a!, 1, 'end');
    expect(fenceMaterial(p).total).toMatchObject({ feet: 5, clamps: 2, rollers: 1 });
    setRoller(p, b!, 0, 'start');
    expect(fenceMaterial(p).total).toMatchObject({ feet: 4, clamps: 2, rollers: 2 });
  });

  it('counts wheels at the ring closure', () => {
    const p = projectWithFences();
    const ids = draw(
      p,
      [
        [0, 0],
        [7, 0],
        [7, 7],
        [0, 0],
      ],
      { close: true },
    );
    const before = fenceMaterial(p).total;
    setRoller(p, ids[0]!, 0, 'start');
    setRoller(p, ids[2]!, p.fences.find((r) => r.id === ids[2])!.count - 1, 'end');
    const after = fenceMaterial(p).total;
    expect(after.feet).toBe(before.feet - 1);
    expect(after.clamps).toBe(before.clamps - 1);
  });

  it('counts each element at most one wheel', () => {
    const p = projectWithFences(run('a', [0, 0], 0, 2));
    setRoller(p, 'a', 0, 'start');
    setRoller(p, 'a', 0, 'end');
    expect(p.fences[0]!.rollers).toEqual([roller(0, 'end')]);
    setRoller(p, 'a', 0, null);
    expect(p.fences[0]!.rollers).toEqual([]);
  });

  it('counts per chain and in total', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
    ]);
    draw(
      p,
      [
        [0, 50],
        [3.5, 50],
      ],
      { prefix: 'x' },
    );
    const m = fenceMaterial(p);
    expect(m.chains.map((c) => c.material.elements)).toEqual([2, 1]);
    expect(m.total).toMatchObject({ elements: 3, feet: 5, clamps: 1 });
    expect(m.total.length).toBeCloseTo(10.5, 9);
  });
});

describe('fence chains', () => {
  it('derives chains, free ends and joints', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
      [7, 7],
    ]);
    expect(fenceChains(p)).toEqual([{ id: 'r1', runIds: ['r1', 'r2'], closed: false }]);
    expect(freeEnds(p).map((e) => [e.runId, e.side])).toEqual([
      ['r1', 'start'],
      ['r2', 'end'],
    ]);
    expect(fenceJoints(p)).toHaveLength(1);
    expect(fenceGaps(p)).toHaveLength(0);
  });

  it('closes a ring logically and reports the residual gap', () => {
    const p = projectWithFences();
    draw(
      p,
      [
        [0, 0],
        [10.5, 0],
        [10.5, 8],
        [0, 0],
      ],
      { close: true },
    );
    expect(fenceChains(p)[0]!.closed).toBe(true);
    expect(freeEnds(p)).toEqual([]);
    const gaps = fenceGaps(p);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.gap).toBeGreaterThan(0.02);
  });

  it('continues a fence from its first point by reversing it', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
      [7, 7],
    ]);
    addRun(p, { id: 'n', start: [0, 0], direction: 180 * DEG, count: 2, from: { runId: 'r1', side: 'start' } });
    const chain = chainOf(p, 'n')!;
    expect(chain.runIds).toEqual(['r2', 'r1', 'n']);
    const r1 = p.fences.find((r) => r.id === 'r1')!;
    close(r1.start, [7, 0]);
    close(runEnd(r1, L), [0, 0]);
    expect(fenceMaterial(p).total).toMatchObject({ elements: 6, feet: 7, clamps: 5 });
  });

  it('keeps wheels on their elements when a chain is reversed', () => {
    const p = projectWithFences(run('a', [0, 0], 0, 3, { rollers: [roller(0, 'start')] }));
    const before = fenceMaterial(p).total;
    reverseChain(p, 'a');
    expect(p.fences[0]!.rollers).toEqual([roller(2, 'end')]);
    expect(fenceMaterial(p).total).toEqual(before);
  });

  it('connects to the last point of another fence', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
    ]);
    draw(
      p,
      [
        [20, 0],
        [14, 0],
      ],
      { prefix: 'x' },
    );
    // From the end of r1 to the end of x1: x1 is reversed and joined.
    addRun(p, { id: 'c', start: [7, 0], direction: 0, count: 2, from: { runId: 'r1', side: 'end' }, to: { runId: 'x1', side: 'end' } });
    expect(fenceChains(p)).toHaveLength(1);
    expect(chainOf(p, 'c')!.runIds).toEqual(['r1', 'c', 'x1']);
  });

  it('separates joins when runs are deleted', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
      [7, 7],
      [0, 7],
    ]);
    deleteRuns(p, ['r2']);
    expect(fenceChains(p)).toHaveLength(2);
    expect(p.fences.every((r) => !r.startJoinsFenceId && !r.endJoinsFenceId)).toBe(true);
    expect(fenceMaterial(p).total).toMatchObject({ elements: 4, feet: 6, clamps: 2 });
  });

  it('finds the nearest free end within the radius', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
    ]);
    expect(nearestFreeEnd(p, [7.3, 0.1], 0.5)).toMatchObject({ runId: 'r1', side: 'end' });
    expect(nearestFreeEnd(p, [3.5, 0], 0.5)).toBeNull();
  });

  it('copies runs with their joins', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
      [7, 7],
    ]);
    let n = 0;
    const copies = copyRuns(p.fences, () => `c${++n}`, [0, 10]);
    expect(copies.map((c) => [c.id, c.startJoinsFenceId, c.endJoinsFenceId])).toEqual([
      ['c1', undefined, 'c2'],
      ['c2', 'c1', undefined],
    ]);
    close(copies[0]!.start, [0, 10]);
  });
});

describe('fence editing', () => {
  it('drags a free end: direction and count follow', () => {
    const r = run('a', [0, 0], 0, 2, { rollers: [roller(1, 'end')] });
    const g = dragFreeEnd(r, 'end', [0, 10], L);
    expect(g.count).toBe(3);
    expect(g.direction).toBeCloseTo(90 * DEG, 12);
    expect(g.rollers).toEqual([roller(1, 'end')]);
    expect(dragFreeEnd(r, 'end', [3, 0], L).rollers).toEqual([]);
  });

  it('drags the start: the end stays, wheels stay near the end', () => {
    const r = run('a', [0, 0], 0, 2, { rollers: [roller(1, 'end')] });
    const g = dragFreeEnd(r, 'start', [-7, 0], L);
    expect(g.count).toBe(4);
    close(runEnd(g, L), [7, 0]);
    close(g.start, [-7, 0]);
    expect(g.rollers).toEqual([roller(3, 'end')]);
  });

  it('drags a kink: both runs adapt, the far end stays within half an element', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [14, 0],
      [14, 14],
    ]);
    const [a, b] = p.fences;
    const changes = dragKink(a!, b!, [10.5, 3], L);
    const ga = changes.get('r1')!;
    const gb = changes.get('r2')!;
    close(gb.start, runEnd(ga, L));
    expect(Math.hypot(...([runEnd(gb, L)[0] - 14, runEnd(gb, L)[1] - 14] as const))).toBeLessThanOrEqual(L / 2);
  });

  it('hits elements and offers handles', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
      [7, 7],
    ]);
    expect(hitFence(p, [4, 0.1], 0.3)).toMatchObject({ runId: 'r1', elementIndex: 1, side: 'start' });
    expect(hitFence(p, [6.9, 3.4], 0.3)).toMatchObject({ runId: 'r2', elementIndex: 0, side: 'end' });
    expect(hitFence(p, [3, 3], 0.3)).toBeNull();
    const handles = fenceHandles(p, new Set(['r1', 'r2']));
    expect(handles.map((h) => h.kind).sort()).toEqual(['end', 'end', 'kink']);
  });

  it('reports chain material for a chain', () => {
    const p = projectWithFences();
    draw(p, [
      [0, 0],
      [7, 0],
    ]);
    expect(chainMaterial(p, fenceChains(p)[0]!)).toMatchObject({ elements: 2, feet: 3, clamps: 1 });
  });
});

describe('tents on fences', () => {
  it('flags tents a fence runs through, but not tents touching it', () => {
    const p = projectWithFences(run('f', [-10, 1.5], 0, 6));
    p.footprints = [tent(0, 0, { id: 'on' }), tent(0, 3, { id: 'touch' }), tent(0, 10, { id: 'far' })];
    // Along y = 1.5 the fence only touches the shared edge of "on" and "touch".
    expect(fenceCrossings(p)).toEqual([]);
    p.fences = [run('g', [-10, 0.5], 0, 6)];
    expect(fenceCrossings(p)).toEqual([['on', 'g']]);
    expect(validateProject(p).map((i) => [i.code, i.level])).toEqual([['fence-crossing', 'error']]);
  });

  it('detects a rotated tent crossed diagonally', () => {
    const s = makeShape('t', { center: [0, 0], rotation: 45 * DEG }, 3, 3);
    expect(segmentCrossesShape([-5, -5], [5, 5], s)).toBe(true);
    expect(segmentCrossesShape([-5, 3], [5, 3], s)).toBe(false);
  });
});

describe('snapping to fences (Begrenzung)', () => {
  it('lands on a fence foot nearby, else on the fence line, else nowhere', () => {
    const p = projectWithFences(run('a', [0, 0], 0, 3));
    close(snapToFence(p, [3.4, 0.2], 0.5)!, [3.5, 0]);
    close(snapToFence(p, [5, 0.3], 0.5)!, [5, 0]);
    expect(snapToFence(p, [5, 2], 0.5)).toBeNull();
  });
});
