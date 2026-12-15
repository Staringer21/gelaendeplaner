import { describe, expect, it } from 'vitest';
import { addRun } from './fences/editing';
import { runTowards } from './fences/geometry';
import { hitFence } from './fences/hit';
import { fenceMaterial } from './fences/material';
import { makeShape, projectShapeIndex } from './footprints/shapes';
import { snapShapes } from './stands/snapping';
import { projectWith, stand, tent } from './testUtils';
import type { Footprint, Stand } from './types';
import { validateProject } from './validation';

/** Realistic festival size (PLAN.md, "Tests"): 60 stands of 3 tents plus 40 food-truck pitches. */
function festival() {
  const footprints: Footprint[] = [];
  const stands: Stand[] = [];
  for (let i = 0; i < 60; i++) {
    const x = (i % 10) * 15;
    const y = Math.floor(i / 10) * 10;
    const ids = [0, 1, 2].map((k) => {
      const f = tent(x + k * 3, y, { id: `t${i}-${k}` });
      footprints.push(f);
      return f.id;
    });
    stands.push(stand(`s${i}`, ids, `Stand ${i}`));
  }
  for (let i = 0; i < 40; i++) {
    footprints.push(tent(200 + (i % 8) * 8, Math.floor(i / 8) * 5, { id: `p${i}`, kind: 'pitch', catalogId: 'builtin:pitch-foodtruck' }));
  }
  const p = projectWith(footprints, stands);
  // 300 fence elements: a ring of 20 runs à 15 elements around the site.
  const corners: [number, number][] = [];
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * 2 * Math.PI;
    corners.push([150 + 165 * Math.cos(a), 30 + 165 * Math.sin(a)]);
  }
  let start = corners[0]!;
  corners.forEach((_, k) => {
    const t = runTowards(start, corners[(k + 1) % 20]!, 3.5);
    addRun(p, {
      id: `f${k}`,
      start,
      direction: t.direction,
      count: t.count,
      ...(k > 0 ? { from: { runId: `f${k - 1}`, side: 'end' as const } } : {}),
      ...(k === 19 ? { to: { runId: 'f0', side: 'start' as const } } : {}),
    });
    start = t.end;
  });
  return p;
}

const time = (fn: () => void) => {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
};

describe('performance with a realistic plan', () => {
  it('validates the whole plan quickly', () => {
    const p = festival();
    const ms = time(() => validateProject(p));
    expect(validateProject(p).filter((i) => i.code !== 'fence-gap')).toEqual([]);
    // Generous bound for slow CI machines; typically a few milliseconds.
    expect(ms).toBeLessThan(500);
  });

  it('counts fence material and hits fences fast enough for every pointer move', () => {
    const p = festival();
    expect(fenceMaterial(p).total.elements).toBeGreaterThan(250);
    const ms = time(() => {
      for (let i = 0; i < 100; i++) {
        fenceMaterial(p);
        hitFence(p, [150 + i, 195], 0.3);
      }
    });
    expect(ms / 100).toBeLessThan(5);
  });

  it('snaps fast enough for every pointer move', () => {
    const p = festival();
    const index = projectShapeIndex(p);
    const ms = time(() => {
      for (let i = 0; i < 100; i++) {
        snapShapes({ moving: [makeShape('m', { center: [9.1 + i * 0.001, 0.05], rotation: 0.02 }, 3, 3)], index, radius: 0.6, allowRotation: true });
      }
    });
    expect(ms / 100).toBeLessThan(10);
  });
});
