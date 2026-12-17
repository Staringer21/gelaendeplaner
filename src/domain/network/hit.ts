import { distance } from '../geometry/vec';
import type { Medium, Project, Vec2 } from '../types';
import { networkIndex, polylineLength, projectOnPolyline } from './graph';

/** Distances closer than this count as the same line (metres). */
const BUNDLE_EPS = 0.01;

/** Metres of a cable's route that run along other cables (0 without a valid `follows`). */
export function followedLength(project: Project, segmentId: string): number {
  const ix = networkIndex(project);
  const seg = ix.segments.get(segmentId);
  if (!seg?.follows || !ix.followsValid.get(segmentId)) return 0;
  return seg.follows.segmentIds.slice(0, -1).reduce((sum, id) => sum + polylineLength(ix.routes.get(id) ?? []), 0) + seg.follows.at;
}

export type NetworkHit =
  | { kind: 'node'; nodeId: string }
  | { kind: 'segment'; segmentId: string; at: number; point: Vec2 };

/**
 * What lies under a point: nodes first (closest within `radius` metres), then cables.
 * `ignore` skips nodes and cables, e.g. the ones being drawn; `medium` limits the hit to one network.
 */
export function hitNetwork(
  project: Project,
  p: Vec2,
  radius: number,
  ignore: ReadonlySet<string> = new Set(),
  medium?: Medium,
): NetworkHit | null {
  const ix = networkIndex(project);
  let node: { id: string; d: number } | null = null;
  for (const [id, pos] of ix.positions) {
    if (ignore.has(id) || (medium && ix.nodes.get(id)?.medium !== medium)) continue;
    const d = distance(pos, p);
    if (d <= radius * 1.5 && (!node || d < node.d)) node = { id, d };
  }
  if (node) return { kind: 'node', nodeId: node.id };
  // Parallel cables lie on the cables they follow. On such a bundle the cable whose own part
  // runs there wins, so the bundle behaves like one line.
  let seg: { id: string; at: number; point: Vec2; d: number; own: boolean } | null = null;
  for (const [id, route] of ix.routes) {
    if (ignore.has(id) || route.length < 2 || (medium && ix.segments.get(id)?.medium !== medium)) continue;
    const r = projectOnPolyline(route, p);
    if (r.dist > radius) continue;
    const own = r.at >= followedLength(project, id) - BUNDLE_EPS;
    const better =
      !seg || r.dist < seg.d - BUNDLE_EPS || (Math.abs(r.dist - seg.d) <= BUNDLE_EPS && own && !seg.own);
    if (better) seg = { id, at: r.at, point: r.point, d: r.dist, own };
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
