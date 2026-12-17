import { NETWORK } from '../../domain/config';
import { distance } from '../../domain/geometry/vec';
import { cableHandles } from '../../domain/network/hit';
import { buildNetworkIndex, networkIndex } from '../../domain/network/graph';
import type { NetworkNode, Project, Vec2 } from '../../domain/types';
import type { NetworkGeometry } from '../../store/commands';
import { selectedNodeIds, selectedSegmentIds, type Target } from '../../store/selection';

/** Positions of the selected nodes and own vertices of the selected cables before moving. */
export interface NetworkOriginals {
  nodes: Map<string, Vec2>;
  segments: Map<string, Vec2[]>;
}

export function networkOriginals(p: Project, targets: Target[]): NetworkOriginals {
  const ix = networkIndex(p);
  const nodes = new Map<string, Vec2>();
  for (const id of selectedNodeIds(targets)) {
    // Consumers of items move with their item only (stand editor).
    const n = ix.nodes.get(id);
    if (n?.type === 'consumer' && n.itemId) continue;
    const at = ix.positions.get(id);
    if (at) nodes.set(id, at);
  }
  const segments = new Map<string, Vec2[]>();
  for (const id of selectedSegmentIds(targets)) {
    const s = ix.segments.get(id);
    if (s) segments.set(id, s.vertices.map((v): Vec2 => [v[0], v[1]]));
  }
  return { nodes, segments };
}

export const hasNetwork = (o: NetworkOriginals) => o.nodes.size + o.segments.size > 0;

export function translated(o: NetworkOriginals, offset: Vec2): NetworkGeometry {
  const move = (v: Vec2): Vec2 => [v[0] + offset[0], v[1] + offset[1]];
  return {
    nodes: new Map([...o.nodes].map(([id, v]) => [id, move(v)])),
    segments: new Map([...o.segments].map(([id, vs]) => [id, vs.map(move)])),
  };
}

/**
 * Preview of moved network objects: cables touching them in their new shape (drawn by the preview
 * layer) and the ids to draw faded in the plan.
 */
export function networkPreview(p: Project, g: NetworkGeometry): { cables: Vec2[][]; nodes: { at: Vec2; type: NetworkNode['type'] }[]; faded: string[] } {
  const nodes = p.nodes.map((n) => {
    const at = g.nodes.get(n.id);
    if (!at) return n;
    if (n.type === 'consumer' && n.anchor) {
      const rest = { ...n, position: at };
      delete rest.anchor;
      return rest;
    }
    return { ...n, position: at };
  });
  const segments = p.segments.map((s) => {
    const v = g.segments.get(s.id);
    return v ? { ...s, vertices: v } : s;
  });
  const ix = buildNetworkIndex({ footprints: p.footprints, nodes, segments });
  const touched = new Set<string>(g.segments.keys());
  for (const s of segments) if (g.nodes.has(s.from.nodeId) || g.nodes.has(s.to.nodeId)) touched.add(s.id);
  // Parallel cables follow their lines.
  for (const s of segments) if (s.follows?.segmentIds.some((id) => touched.has(id))) touched.add(s.id);
  return {
    cables: [...touched].map((id) => ix.routes.get(id) ?? []),
    nodes: [...g.nodes].map(([id, at]) => ({ at, type: ix.nodes.get(id)!.type })),
    faded: [...touched, ...g.nodes.keys()],
  };
}

/** A press on a vertex handle (drag it) or on an edge midpoint (insert a vertex there) of a selected cable. */
export function cableVertexAt(p: Project, segmentId: string, at: Vec2, resolution: number): { index: number; insert: boolean } | null {
  const h = cableHandles(p, segmentId);
  const r = NETWORK.hitPx * resolution;
  const vi = h.vertices.findIndex((v) => distance(v, at) <= r);
  if (vi >= 0) return { index: vi, insert: false };
  const mid = h.midpoints.find((m) => distance(m.at, at) <= r);
  return mid ? { index: mid.index, insert: true } : null;
}
