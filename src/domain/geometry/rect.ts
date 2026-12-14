import type { Placement, Vec2 } from '../types';

/** Corners of a w x d rectangle placed at `p`, counter-clockwise, starting bottom-left in local terms. */
export function rectCorners(p: Placement, w: number, d: number): Vec2[] {
  const hw = w / 2;
  const hd = d / 2;
  const local: Vec2[] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map((v) => localToWorld(p, v));
}

/** Placement-local metres -> EPSG:25832. Used for tent-local item coordinates. */
export function localToWorld(p: Placement, local: Vec2): Vec2 {
  const c = Math.cos(p.rotation);
  const s = Math.sin(p.rotation);
  return [p.center[0] + local[0] * c - local[1] * s, p.center[1] + local[0] * s + local[1] * c];
}

/** EPSG:25832 -> placement-local metres. Inverse of `localToWorld`. */
export function worldToLocal(p: Placement, world: Vec2): Vec2 {
  const c = Math.cos(p.rotation);
  const s = Math.sin(p.rotation);
  const dx = world[0] - p.center[0];
  const dy = world[1] - p.center[1];
  return [dx * c + dy * s, -dx * s + dy * c];
}

/** Item rotation in world terms: tent rotation plus quarter turns. */
export function itemWorldRotation(tent: Placement, quarterTurns: 0 | 1 | 2 | 3): number {
  return tent.rotation + (quarterTurns * Math.PI) / 2;
}
