import { describe, expect, it } from 'vitest';
import { measure, snapDirection } from './measure';
import { degToRad } from './vec';

describe('measure', () => {
  it('sums the segments of a polyline', () => {
    const m = measure([
      [0, 0],
      [3, 4],
      [3, 10],
    ]);
    expect(m.segments).toEqual([5, 6]);
    expect(m.total).toBe(11);
  });

  it('is zero for a single point or none', () => {
    expect(measure([[1, 1]])).toEqual({ segments: [], total: 0 });
    expect(measure([])).toEqual({ segments: [], total: 0 });
  });
});

describe('snapDirection', () => {
  it('turns the point onto the nearest 15° step and keeps the distance', () => {
    const p = snapDirection([0, 0], [10, 1], degToRad(15));
    expect(p[0]).toBeCloseTo(Math.hypot(10, 1));
    expect(p[1]).toBeCloseTo(0);
  });

  it('snaps 40° to 45°', () => {
    const a = degToRad(40);
    const p = snapDirection([1, 1], [1 + 2 * Math.cos(a), 1 + 2 * Math.sin(a)], degToRad(15));
    expect(Math.atan2(p[1] - 1, p[0] - 1)).toBeCloseTo(degToRad(45));
    expect(Math.hypot(p[0] - 1, p[1] - 1)).toBeCloseTo(2);
  });

  it('leaves a zero-length segment alone', () => {
    expect(snapDirection([2, 3], [2, 3], degToRad(15))).toEqual([2, 3]);
  });
});
