import { describe, expect, it } from 'vitest';
import { makeShape, ShapeIndex } from '../footprints/shapes';
import { rotate } from '../geometry/vec';
import { DEG } from '../testUtils';
import { snapShapes } from './snapping';

const sq = (id: string, x: number, y: number, rotation = 0, w = 3, d = 3) =>
  makeShape(id, { center: [x, y], rotation }, w, d);

const close = (actual: number[], expected: number[], digits = 9) =>
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, digits));

describe('snapShapes', () => {
  const fixed = sq('a', 0, 0);
  const index = new ShapeIndex([fixed]);

  it('snaps edge to edge and aligns the corners', () => {
    const r = snapShapes({ moving: [sq('m', 3.1, 0.05)], index, radius: 0.5 });
    expect(r.snapped).toBe(true);
    close(r.shapes[0]!.placement.center, [3, 0]);
    expect(r.lines).toHaveLength(2);
  });

  it('aligns middles when that is nearer than a corner', () => {
    // 6 x 3 tent below a 3 x 3 tent, slightly off centre.
    const r = snapShapes({ moving: [sq('m', 0.2, -3.1, 0, 6, 3)], index, radius: 0.5 });
    close(r.shapes[0]!.placement.center, [0, -3]);
  });

  it('does not snap outside the radius', () => {
    const r = snapShapes({ moving: [sq('m', 4, 0)], index, radius: 0.5 });
    expect(r.snapped).toBe(false);
    close(r.shapes[0]!.placement.center, [4, 0]);
  });

  it('snaps the angle of a nearly aligned tent, then the edge', () => {
    const r = snapShapes({ moving: [sq('m', 3.1, 0, 5 * DEG)], index, radius: 0.5, allowRotation: true });
    expect(r.rotationDelta).toBeCloseTo(-5 * DEG, 12);
    expect(r.shapes[0]!.placement.rotation).toBeCloseTo(0, 12);
    close(r.shapes[0]!.placement.center, [3, 0]);
  });

  it('snaps the angle modulo 90 degrees', () => {
    const r = snapShapes({ moving: [sq('m', 3.1, 0, 87 * DEG)], index, radius: 0.5, allowRotation: true });
    expect(r.shapes[0]!.placement.rotation).toBeCloseTo(90 * DEG, 12);
    close(r.shapes[0]!.placement.center, [3, 0]);
  });

  it('leaves larger angle differences alone and does not edge-snap them', () => {
    const r = snapShapes({ moving: [sq('m', 3.3, 0, 20 * DEG)], index, radius: 0.5, allowRotation: true });
    expect(r.snapped).toBe(false);
  });

  it('does not rotate when rotation snapping is not allowed', () => {
    const r = snapShapes({ moving: [sq('m', 3.1, 0, 5 * DEG)], index, radius: 0.5 });
    expect(r.rotationDelta).toBe(0);
  });

  it('works in a rotated frame', () => {
    const theta = 30 * DEG;
    const idx = new ShapeIndex([sq('a', 100, 200, theta)]);
    const raw = rotate([3.1, 0.1], theta);
    const r = snapShapes({ moving: [sq('m', 100 + raw[0], 200 + raw[1], theta)], index: idx, radius: 0.5 });
    const expected = rotate([3, 0], theta);
    close(r.shapes[0]!.placement.center, [100 + expected[0], 200 + expected[1]]);
  });

  it('snaps to a neighbour rotated by 90 degrees', () => {
    const idx = new ShapeIndex([sq('a', 0, 0, 90 * DEG, 6, 3)]); // occupies x in [-1.5, 1.5], y in [-3, 3]
    const r = snapShapes({ moving: [sq('m', 3.2, 1.6)], index: idx, radius: 0.5 });
    close(r.shapes[0]!.placement.center, [3, 1.5]);
  });

  it('fits into an inside corner', () => {
    const idx = new ShapeIndex([sq('a', 0, 0), sq('b', 3, -3)]);
    const r = snapShapes({ moving: [sq('m', 3.15, 0.1)], index: idx, radius: 0.5 });
    close(r.shapes[0]!.placement.center, [3, 0]);
  });

  it('skips snaps that would create an overlap', () => {
    // A third tent sits where the corner-aligned position would be; the snap must avoid it.
    const idx = new ShapeIndex([fixed, sq('blocker', 3, 2.9)]);
    const r = snapShapes({ moving: [sq('m', 3.1, -0.3)], index: idx, radius: 0.5 });
    const [x, y] = r.shapes[0]!.placement.center;
    expect(x).toBeCloseTo(3, 9);
    expect(y).toBeLessThanOrEqual(-0.1 + 1e-9);
  });

  it('snaps a group of tents together', () => {
    const r = snapShapes({ moving: [sq('m1', 3.1, 0.05), sq('m2', 6.1, 0.05)], index, radius: 0.5 });
    close(r.shapes[0]!.placement.center, [3, 0]);
    close(r.shapes[1]!.placement.center, [6, 0]);
  });

  it('ignores the moving shapes themselves', () => {
    const idx = new ShapeIndex([sq('m', 0, 0)]);
    const r = snapShapes({ moving: [sq('m', 0.1, 0)], index: idx, radius: 0.5 });
    expect(r.snapped).toBe(false);
  });
});
