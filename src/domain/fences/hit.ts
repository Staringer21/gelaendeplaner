import { distance } from '../geometry/vec';
import type { FenceRun, FenceSide, Project, Vec2 } from '../types';
import { fenceJoints, freeEnds } from './chains';
import { closestOnSegment, elementPitch, footPoints, runEnd, runLength } from './geometry';

export interface FenceHit {
  runId: string;
  elementIndex: number;
  /** End of the element closer to the point: where a new wheel goes. */
  side: FenceSide;
  dist: number;
}

/** The fence element closest to `point` within `tolerance` metres. */
export function hitFence(project: Pick<Project, 'fences' | 'settings'>, point: Vec2, tolerance: number): FenceHit | null {
  const L = project.settings.fenceElementLength;
  let best: FenceHit | null = null;
  for (const run of project.fences) {
    const c = closestOnSegment(point, run.start, runEnd(run, L));
    if (c.dist > tolerance || (best && c.dist >= best.dist)) continue;
    const along = c.t * runLength(run.count, L);
    const pitch = elementPitch(L);
    const elementIndex = Math.min(run.count - 1, Math.floor(along / pitch));
    const within = along - elementIndex * pitch;
    best = { runId: run.id, elementIndex, side: within < L / 2 ? 'start' : 'end', dist: c.dist };
  }
  return best;
}

/** A draggable point of a fence chain. */
export type FenceHandle =
  | { kind: 'end'; runId: string; side: FenceSide; point: Vec2 }
  | { kind: 'kink'; prevId: string; nextId: string; point: Vec2 };

/** Free ends and kinks of the given runs. */
export function fenceHandles(project: Pick<Project, 'fences' | 'settings'>, runIds: ReadonlySet<string>): FenceHandle[] {
  const handles: FenceHandle[] = [];
  for (const e of freeEnds(project)) {
    if (runIds.has(e.runId)) handles.push({ kind: 'end', runId: e.runId, side: e.side, point: e.point });
  }
  for (const j of fenceJoints(project)) {
    if (runIds.has(j.prevId)) handles.push({ kind: 'kink', prevId: j.prevId, nextId: j.nextId, point: j.point });
  }
  return handles;
}

/** The handle closest to `point` within `tolerance`. */
export function hitHandle(handles: FenceHandle[], point: Vec2, tolerance: number): FenceHandle | null {
  let best: FenceHandle | null = null;
  let bestDist = tolerance;
  for (const h of handles) {
    const d = distance(h.point, point);
    if (d <= bestDist) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}

/** Midpoint of a run, e.g. for box selection. */
export const runMidpoint = (run: FenceRun, elementLength: number): Vec2 => {
  const e = runEnd(run, elementLength);
  return [(run.start[0] + e[0]) / 2, (run.start[1] + e[1]) / 2];
};

/**
 * Where a point drawn near a fence lands (e.g. a corner of a Begrenzung): on a fence foot (element
 * joint or end) within `radius` metres, else on the fence line itself; null if no fence is near.
 */
export function snapToFence(project: Pick<Project, 'fences' | 'settings'>, point: Vec2, radius: number): Vec2 | null {
  const L = project.settings.fenceElementLength;
  let foot: { at: Vec2; dist: number } | null = null;
  let onLine: { at: Vec2; dist: number } | null = null;
  for (const run of project.fences) {
    for (const f of footPoints(run, L)) {
      const d = distance(f, point);
      if (d <= radius && (!foot || d < foot.dist)) foot = { at: f, dist: d };
    }
    const c = closestOnSegment(point, run.start, runEnd(run, L));
    if (c.dist <= radius && (!onLine || c.dist < onLine.dist)) onLine = { at: c.point, dist: c.dist };
  }
  return foot?.at ?? onLine?.at ?? null;
}
