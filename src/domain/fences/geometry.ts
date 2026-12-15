import { FENCE_JOINT_PLAY } from '../config';
import { add, distance, dot, length, rotate, scale, sub } from '../geometry/vec';
import type { FenceRun, FenceSide, Vec2 } from '../types';

/** Unit vector of an angle. */
export const unit = (angle: number): Vec2 => [Math.cos(angle), Math.sin(angle)];

/** Raster of one element: its length plus the play at the foot (3.55 m). */
export const elementPitch = (elementLength: number) => elementLength + FENCE_JOINT_PLAY;

/** Length of a run of `count` elements: (count − 1) · 3.55 m + 3.50 m. */
export const runLength = (count: number, elementLength: number) =>
  count * elementLength + Math.max(0, count - 1) * FENCE_JOINT_PLAY;

/** End point of a run: start + run length in its direction. */
export function runEnd(run: Pick<FenceRun, 'start' | 'direction' | 'count'>, elementLength: number): Vec2 {
  return add(run.start, scale(unit(run.direction), runLength(run.count, elementLength)));
}

/** Point of one end of a run. */
export const runPoint = (run: FenceRun, side: FenceSide, elementLength: number): Vec2 =>
  side === 'start' ? run.start : runEnd(run, elementLength);

/** Start and end point of every element of a run. */
export function elementSegments(run: Pick<FenceRun, 'start' | 'direction' | 'count'>, elementLength: number): [Vec2, Vec2][] {
  const u = unit(run.direction);
  const pitch = elementPitch(elementLength);
  return Array.from({ length: run.count }, (_, i) => {
    const a = add(run.start, scale(u, i * pitch));
    return [a, add(a, scale(u, elementLength))];
  });
}

/** Foot positions of a run: both ends and the middle of every joint between its elements. */
export function footPoints(run: Pick<FenceRun, 'start' | 'direction' | 'count'>, elementLength: number): Vec2[] {
  const u = unit(run.direction);
  const pitch = elementPitch(elementLength);
  const inner = Array.from({ length: Math.max(0, run.count - 1) }, (_, i) =>
    add(run.start, scale(u, (i + 1) * pitch - FENCE_JOINT_PLAY / 2)),
  );
  return [run.start, ...inner, runEnd(run, elementLength)];
}

/** Number of elements for a distance: max(1, round((d + play) / 3.55)). */
export function elementCount(dist: number, elementLength: number): number {
  return Math.max(1, Math.round((dist + FENCE_JOINT_PLAY) / elementPitch(elementLength)));
}

/** Rounds an angle to the nearest multiple of `step`. */
export const snapAngle = (angle: number, step: number) => Math.round(angle / step) * step;

export interface RunTowards {
  direction: number;
  count: number;
  end: Vec2;
  /** Distance to the target minus the run length: "Maus +0,8 m". */
  rest: number;
}

/**
 * A run from `start` towards `target`, rounded to whole elements. With `angleStep` the direction
 * snaps to multiples of it (Shift: 15°). The end lies exactly at start + run length.
 */
export function runTowards(start: Vec2, target: Vec2, elementLength: number, angleStep?: number): RunTowards {
  const v = sub(target, start);
  const raw = length(v) > 1e-9 ? Math.atan2(v[1], v[0]) : 0;
  const direction = angleStep ? snapAngle(raw, angleStep) : raw;
  // Along a snapped direction only the projected distance counts.
  const dist = angleStep ? Math.max(0, dot(v, unit(direction))) : length(v);
  const count = elementCount(dist, elementLength);
  const len = runLength(count, elementLength);
  const end = add(start, scale(unit(direction), len));
  return { direction, count, end, rest: dist - len };
}

/** Closest point on segment ab to p, and the parameter t ∈ [0, 1]. */
export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number; dist: number } {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  const t = len2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / len2)) : 0;
  const point = add(a, scale(ab, t));
  return { point, t, dist: distance(p, point) };
}

/** Rotates a run around `pivot` and moves it by `offset`. */
export function transformRun<T extends Pick<FenceRun, 'start' | 'direction'>>(
  run: T,
  pivot: Vec2,
  angle: number,
  offset: Vec2,
): Pick<FenceRun, 'start' | 'direction'> {
  const start = add(add(pivot, rotate(sub(run.start, pivot), angle)), offset);
  return { start, direction: run.direction + angle };
}
