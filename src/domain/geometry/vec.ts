import type { Vec2 } from '../types';

export const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
export const scale = (a: Vec2, f: number): Vec2 => [a[0] * f, a[1] * f];
export const dot = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1];
export const length = (a: Vec2): number => Math.hypot(a[0], a[1]);
export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Rotates `v` counter-clockwise by `angle` radians around the origin. */
export function rotate(v: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}

/** Rotates `p` counter-clockwise by `angle` radians around `pivot`. */
export function rotateAround(p: Vec2, pivot: Vec2, angle: number): Vec2 {
  return add(pivot, rotate(sub(p, pivot), angle));
}

const TAU = 2 * Math.PI;
const QUARTER = Math.PI / 2;

/** Angle in [0, 2π). */
export function normalizeAngle(a: number): number {
  const r = a % TAU;
  return r < 0 ? r + TAU : r;
}

/** Signed difference a − b reduced modulo 90° into [−45°, 45°). */
export function angleDiffMod90(a: number, b: number): number {
  let d = (a - b) % QUARTER;
  if (d < -QUARTER / 2) d += QUARTER;
  if (d >= QUARTER / 2) d -= QUARTER;
  return d;
}

/** Angles equal modulo 90° within `eps` radians. */
export function isRightAngled(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(angleDiffMod90(a, b)) <= eps;
}

export const degToRad = (deg: number) => (deg * Math.PI) / 180;
export const radToDeg = (rad: number) => (rad * 180) / Math.PI;

/** Axis-aligned bounding box [minX, minY, maxX, maxY] of points. */
export function bbox(points: readonly Vec2[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}
