import { distance } from '../geometry/vec';
import type { Project, Vec2 } from '../types';
import { networkIndex, projectOnPolyline } from './graph';

export type NetworkHit =
  | { kind: 'node'; nodeId: string }
  | { kind: 'segment'; segmentId: string; at: number; point: Vec2 };

/**
 * What lies under a point: nodes first (closest within `radius` metres), then cables.
 * `ignore` skips nodes and cables, e.g. the ones being drawn.
 */
export function hitNetwork(project: Project, p: Vec2, radius: number, ignore: ReadonlySet<string> = new Set()): NetworkHit | null {
  const ix = networkIndex(project);
  let node: { id: string; d: number } | null = null;
  for (const [id, pos] of ix.positions) {
    if (ignore.has(id)) continue;
    const d = distance(pos, p);
    if (d <= radius * 1.5 && (!node || d < node.d)) node = { id, d };
  }
  if (node) return { kind: 'node', nodeId: node.id };
  let seg: { id: string; at: number; point: Vec2; d: number } | null = null;
  for (const [id, route] of ix.routes) {
    if (ignore.has(id) || route.length < 2) continue;
    const r = projectOnPolyline(route, p);
    if (r.dist <= radius && (!seg || r.dist < seg.d)) seg = { id, at: r.at, point: r.point, d: r.dist };
  }
  return seg ? { kind: 'segment', segmentId: seg.id, at: seg.at, point: seg.point } : null;
}

/** Own vertices of a cable as draggable handles, plus midpoints of its own edges for inserting. */
export function cableHandles(project: Project, segmentId: string): { vertices: Vec2[]; midpoints: { at: Vec2; index: number }[] } {
  const ix = networkIndex(project);
  const seg = ix.segments.get(segmentId);
  const route = ix.routes.get(segmentId) ?? [];
  if (!seg || route.length < 2) return { vertices: [], midpoints: [] };
  // The own part of the route: the last vertices.length + 2 points (join or start, vertices, end).
  const own = route.slice(route.length - seg.vertices.length - 2);
  const midpoints = own.slice(1).map((b, i) => {
    const a = own[i]!;
    return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Vec2, index: i };
  });
  return { vertices: seg.vertices.map((v): Vec2 => [v[0], v[1]]), midpoints };
}
