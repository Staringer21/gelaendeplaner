import { add, distance, dot, length, rotate, scale, sub } from '../geometry/vec';
import type { FenceRun, FenceSide, Vec2 } from '../types';

/** Unit vector of an angle. */
export const unit = (angle: number): Vec2 => [Math.cos(angle), Math.sin(angle)];

/** End point of a run: start + count · element length in its direction. */
export function runEnd(run: Pick<FenceRun, 'start' | 'direction' | 'count'>, elementLength: number): Vec2 {
  return add(run.start, scale(unit(run.direction), run.count * elementLength));
}

/** Point of one end of a run. */
export const runPoint = (run: FenceRun, side: FenceSide, elementLength: number): Vec2 =>
  side === 'start' ? run.start : runEnd(run, elementLength);

/** The count + 1 element boundaries (foot positions) of a run, from start to end. */
export function elementBoundaries(run: Pick<FenceRun, 'start' | 'direction' | 'count'>, elementLength: number): Vec2[] {
  const step = scale(unit(run.direction), elementLength);
  return Array.from({ length: run.count + 1 }, (_, i) => add(run.start, scale(step, i)));
}

/** Number of elements for a distance: max(1, round(d / L)). */
export function elementCount(dist: number, elementLength: number): number {
  return Math.max(1, Math.round(dist / elementLength));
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
 * snaps to multiples of it (Shift: 15°). The end lies exactly at start + count · L.
 */
export function runTowards(start: Vec2, target: Vec2, elementLength: number, angleStep?: number): RunTowards {
  const v = sub(target, start);
  const raw = length(v) > 1e-9 ? Math.atan2(v[1], v[0]) : 0;
  const direction = angleStep ? snapAngle(raw, angleStep) : raw;
  // Along a snapped direction only the projected distance counts.
  const dist = angleStep ? Math.max(0, dot(v, unit(direction))) : length(v);
  const count = elementCount(dist, elementLength);
  const end = add(start, scale(unit(direction), count * elementLength));
  return { direction, count, end, rest: dist - count * elementLength };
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
