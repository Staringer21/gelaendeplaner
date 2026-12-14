import { describe, expect, it } from 'vitest';
import { itemWorldRotation, localToWorld, rectCorners, worldToLocal } from './rect';
import type { Placement, Vec2 } from '../types';

const close = (a: Vec2, b: Vec2) => {
  expect(a[0]).toBeCloseTo(b[0], 9);
  expect(a[1]).toBeCloseTo(b[1], 9);
};

describe('rectCorners', () => {
  it('returns axis-aligned corners counter-clockwise without rotation', () => {
    const corners = rectCorners({ center: [10, 20], rotation: 0 }, 6, 3);
    expect(corners).toEqual([
      [7, 18.5],
      [13, 18.5],
      [13, 21.5],
      [7, 21.5],
    ]);
  });

  it('rotates corners around the centre', () => {
    const corners = rectCorners({ center: [0, 0], rotation: Math.PI / 2 }, 6, 3);
    close(corners[0]!, [1.5, -3]);
    close(corners[1]!, [1.5, 3]);
    close(corners[2]!, [-1.5, 3]);
    close(corners[3]!, [-1.5, -3]);
  });

  it('keeps the edge lengths under rotation (micrometre precision at UTM magnitudes)', () => {
    const [a, b, c] = rectCorners({ center: [512000, 5400000], rotation: 0.3 }, 4, 8);
    expect(Math.hypot(b![0] - a![0], b![1] - a![1])).toBeCloseTo(4, 6);
    expect(Math.hypot(c![0] - b![0], c![1] - b![1])).toBeCloseTo(8, 6);
  });
});

describe('localToWorld / worldToLocal', () => {
  const tent: Placement = { center: [513224, 5402838], rotation: 0.7 };

  it('maps the local origin to the centre', () => {
    close(localToWorld(tent, [0, 0]), tent.center);
  });

  it('round-trips', () => {
    const local: Vec2 = [1.1, -0.25];
    close(worldToLocal(tent, localToWorld(tent, local)), local);
  });
});

describe('itemWorldRotation', () => {
  it('adds quarter turns to the tent rotation', () => {
    expect(itemWorldRotation({ center: [0, 0], rotation: 0.1 }, 2)).toBeCloseTo(0.1 + Math.PI, 12);
  });
});
