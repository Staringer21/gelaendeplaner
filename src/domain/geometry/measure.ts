import type { Vec2 } from '../types';
import { distance } from './vec';

/** Lengths of a measured polyline: one per segment and the sum (metres). */
export interface Measurement {
  segments: number[];
  total: number;
}

export function measure(points: readonly Vec2[]): Measurement {
  const segments: number[] = [];
  for (let i = 1; i < points.length; i++) segments.push(distance(points[i - 1]!, points[i]!));
  return { segments, total: segments.reduce((a, b) => a + b, 0) };
}

/**
 * The point `to`, turned around `from` onto the nearest multiple of `step` (radians),
 * keeping its distance. Used with Shift for 15° steps.
 */
export function snapDirection(from: Vec2, to: Vec2, step: number): Vec2 {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const d = Math.hypot(dx, dy);
  if (d === 0) return to;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return [from[0] + d * Math.cos(angle), from[1] + d * Math.sin(angle)];
}
