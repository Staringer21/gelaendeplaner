import { ITEMS } from '../config';
import { closestOnSegment } from '../fences/geometry';
import { angleDiffMod90, isRightAngled, rotate } from '../geometry/vec';
import type { Vec2 } from '../types';
import type { Box, Edge, ItemRect } from './frame';

export interface ItemSnap {
  center: Vec2;
  /** Lines the item snapped to (stand-local), for the preview. */
  lines: [Vec2, Vec2][];
}

/**
 * Snaps an axis-parallel item box (stand-local) to tent walls and edges of other items within
 * `radius` metres; an axis without such a target snaps the item's lower edge to the 10 cm grid.
 * Each axis is snapped on its own.
 */
export function snapItem(center: Vec2, w: number, d: number, targets: readonly Box[], radius: number): ItemSnap {
  const lines: [Vec2, Vec2][] = [];
  const axis = (i: 0 | 1, size: number): number => {
    const lo = center[i] - size / 2;
    const hi = center[i] + size / 2;
    const other = (i === 0 ? 1 : 0) as 0 | 1;
    const span: [number, number] = [center[other] - (i === 0 ? d : w) / 2, center[other] + (i === 0 ? d : w) / 2];
    let best: { delta: number; at: number; from: number; to: number } | null = null;
    for (const b of targets) {
      for (const at of [b[i], b[i + 2]!]) {
        for (const edge of [lo, hi]) {
          const delta = at - edge;
          if (Math.abs(delta) <= radius && (!best || Math.abs(delta) < Math.abs(best.delta))) {
            best = { delta, at, from: Math.min(b[other], span[0]), to: Math.max(b[other + 2]!, span[1]) };
          }
        }
      }
    }
    if (best) {
      lines.push(i === 0 ? [[best.at, best.from], [best.at, best.to]] : [[best.from, best.at], [best.to, best.at]]);
      return center[i] + best.delta;
    }
    const g = ITEMS.grid;
    return center[i] + (Math.round(lo / g) * g - lo);
  };
  const x = axis(0, w);
  const y = axis(1, d);
  return { center: [x, y], lines };
}

/** Overlap area of two boxes (0 if apart or touching). */
export function boxOverlap(a: Box, b: Box): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

export interface RectSnap {
  center: Vec2;
  /** The item's turn after snapping (radians, stand-local). */
  angle: number;
  /** Lines the item snapped to (stand-local), for the preview. */
  lines: [Vec2, Vec2][];
}

const QUARTER = Math.PI / 2;
/** Below this (radians, 1°) two directions count as equally near. */
const TIE = Math.PI / 180;

/**
 * The turn an item takes near an edge: with `align`, the edge closest to the item (within
 * `radius` of the side that would face it) sets the direction, and the item turns by at most 45°
 * to stand parallel to it (half way between, the long side goes along the edge). Without such an
 * edge the item keeps its turn.
 */
export function alignedAngle(rect: ItemRect, edges: readonly Edge[], radius: number): number {
  let best: { gap: number; angle: number } | null = null;
  for (const [a, b] of edges) {
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
    const dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const diff = angleDiffMod90(rect.angle, dir);
    let angle = rect.angle - diff;
    if (Math.abs(Math.abs(diff) - QUARTER / 2) < TIE) {
      // Exactly between two directions (a 45° edge): the long side goes along the edge.
      const base = rect.width >= rect.depth ? dir : dir + QUARTER;
      angle = base + Math.PI * Math.round((rect.angle - base) / Math.PI);
    }
    // Quarter turns between the edge and the item: even means the item's width runs along it.
    const k = Math.abs(Math.round((angle - dir) / QUARTER)) % 2;
    const half = (k === 0 ? rect.depth : rect.width) / 2;
    const dist = closestOnSegment(rect.center, a, b).dist;
    if (dist - half > radius) continue;
    const gap = Math.abs(dist - half);
    if (!best || gap < best.gap - 1e-9) best = { gap, angle };
  }
  return best?.angle ?? rect.angle;
}

/**
 * Snaps an item rectangle (stand-local) to walls, zone edges and other items' sides. With `align`
 * it first takes the direction of the nearest edge (`alignedAngle`); then it snaps like `snapItem`
 * in its own axes, to all edges parallel or at right angles to it.
 */
export function snapRect(rect: ItemRect, edges: readonly Edge[], radius: number, align: boolean): RectSnap {
  const angle = align ? alignedAngle(rect, edges, radius) : rect.angle;
  // Work in axes turned by the skew only, so axis-parallel items snap exactly as before.
  const skew = angleDiffMod90(angle, 0);
  const odd = Math.abs(Math.round((angle - skew) / QUARTER)) % 2 === 1;
  const [w, d] = odd ? [rect.depth, rect.width] : [rect.width, rect.depth];
  const into = (p: Vec2) => rotate(p, -skew);
  const back = (p: Vec2) => rotate(p, skew);
  const targets: Box[] = [];
  for (const [a, b] of edges) {
    if (!isRightAngled(Math.atan2(b[1] - a[1], b[0] - a[0]), skew, 1e-4)) continue;
    const p = into(a);
    const q = into(b);
    targets.push([Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]);
  }
  const snap = snapItem(into(rect.center), w, d, targets, radius);
  return { center: back(snap.center), angle, lines: snap.lines.map(([p, q]) => [back(p), back(q)]) };
}
