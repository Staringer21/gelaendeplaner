import { TOLERANCES } from '../config';
import { bbox } from '../geometry/vec';
import { worldToLocal } from '../geometry/rect';
import { projectShapeIndex, type Shape } from '../footprints/shapes';
import type { FenceRun, Project, Vec2 } from '../types';
import { runEnd } from './geometry';

/**
 * Does segment ab run through the inside of the rectangle? Touching the outline (within the touch
 * tolerance) does not count: a tent may stand right at a fence. Liang–Barsky clipping in the
 * rectangle's own frame.
 */
export function segmentCrossesShape(a: Vec2, b: Vec2, shape: Shape): boolean {
  const hw = shape.width / 2 - TOLERANCES.touchDistance;
  const hd = shape.depth / 2 - TOLERANCES.touchDistance;
  if (hw <= 0 || hd <= 0) return false;
  const p = worldToLocal(shape.placement, a);
  const q = worldToLocal(shape.placement, b);
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  let t0 = 0;
  let t1 = 1;
  const clip = (den: number, num: number) => {
    // Constraint: den · t <= num
    if (Math.abs(den) < 1e-12) return num >= 0;
    const t = num / den;
    if (den > 0) t1 = Math.min(t1, t);
    else t0 = Math.max(t0, t);
    return t0 <= t1;
  };
  return (
    clip(-dx, p[0] + hw) && clip(dx, hw - p[0]) && clip(-dy, p[1] + hd) && clip(dy, hd - p[1]) && t1 - t0 > 1e-9
  );
}

/** Fence runs (of `runs`) that run through `shape`. */
export function fencesCrossingShape(shape: Shape, runs: readonly FenceRun[], elementLength: number): string[] {
  const [x0, y0, x1, y1] = shape.bbox;
  return runs
    .filter((r) => {
      const e = runEnd(r, elementLength);
      const [a0, b0, a1, b1] = bbox([r.start, e]);
      return a1 >= x0 && a0 <= x1 && b1 >= y0 && b0 <= y1 && segmentCrossesShape(r.start, e, shape);
    })
    .map((r) => r.id);
}

const cache = new WeakMap<object, { fences: readonly FenceRun[]; pairs: [string, string][] }>();

/** Pairs [footprint id, fence run id] where a tent or pitch stands on a fence. */
export function fenceCrossings(project: Project): [string, string][] {
  const index = projectShapeIndex(project);
  // Cached per shape index and fences array; both change identity on every edit.
  const hit = cache.get(index);
  if (hit && hit.fences === project.fences) return hit.pairs;
  const L = project.settings.fenceElementLength;
  const pairs: [string, string][] = [];
  for (const r of project.fences) {
    const e = runEnd(r, L);
    for (const s of index.search(bbox([r.start, e]))) {
      if (segmentCrossesShape(r.start, e, s)) pairs.push([s.id, r.id]);
    }
  }
  cache.set(index, { fences: project.fences, pairs });
  return pairs;
}
