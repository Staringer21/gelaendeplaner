import { ITEMS } from '../config';
import type { Vec2 } from '../types';
import type { Box } from './frame';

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
