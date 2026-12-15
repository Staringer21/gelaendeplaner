import { entryOf } from '../catalog/footprints';
import { NETWORK } from '../config';
import { localToWorld } from '../geometry/rect';
import { distance } from '../geometry/vec';
import type { CeeRating, ConsumerNode, Footprint, NetworkNode, NetworkSegment, Outlet, Project, Vec2 } from '../types';

/**
 * Power and water network as a tree: every outlet feeds at most one cable, every consumer and
 * distributor input takes at most one. Everything here is derived from the project document.
 */

/** Maximum power of a CEE outlet in kW (three-phase 400 V, cos φ = 1): 16 A ≈ 11.1 kW. */
export const maxPowerKw = (rating: CeeRating) => (Math.sqrt(3) * NETWORK.voltage * rating) / 1000;

export const outletKey = (nodeId: string, outletId: string) => `${nodeId}/${outletId}`;

export const isFeeding = (n: NetworkNode) => n.type === 'source' || n.type === 'distributor';
export const isReceiving = (n: NetworkNode) => n.type === 'consumer' || n.type === 'distributor';

/** A food-truck pitch brings an automatic CEE 16 A consumer. */
export function isFoodTruckPitch(project: Project, fp: Footprint): boolean {
  return fp.kind === 'pitch' && !!entryOf(project, fp).foodTruck;
}

/** Map position of a node; anchored consumers follow their footprint. */
export function nodePosition(project: Pick<Project, 'footprints'>, node: NetworkNode, fps?: Map<string, Footprint>): Vec2 | null {
  if (node.type === 'consumer' && node.anchor) {
    const fp = fps ? fps.get(node.anchor.footprintId) : project.footprints.find((f) => f.id === node.anchor!.footprintId);
    if (fp) return localToWorld(fp.placement, node.anchor.local);
  }
  return node.position ?? null;
}

/** Total length of a polyline. */
export function polylineLength(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += distance(points[i - 1]!, points[i]!);
  return sum;
}

/** The first `at` metres of a polyline (clamped to its length). */
export function slicePolyline(points: readonly Vec2[], at: number): Vec2[] {
  const out: Vec2[] = points.length ? [points[0]!] : [];
  let left = at;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const d = distance(a, b);
    if (d >= left) {
      const t = d === 0 ? 0 : left / d;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      return out;
    }
    out.push(b);
    left -= d;
  }
  return out;
}

/** Point `at` metres along a polyline. */
export const pointAlong = (points: readonly Vec2[], at: number): Vec2 => slicePolyline(points, at).at(-1) ?? [0, 0];

/** Closest point of a polyline: distance along it, the point and its distance to `p`. */
export function projectOnPolyline(points: readonly Vec2[], p: Vec2): { at: number; point: Vec2; dist: number } {
  let best = { at: 0, point: points[0] ?? p, dist: Infinity };
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
    const q: Vec2 = [a[0] + dx * t, a[1] + dy * t];
    const d = distance(p, q);
    if (d < best.dist) best = { at: walked + Math.sqrt(len2) * t, point: q, dist: d };
    walked += Math.sqrt(len2);
  }
  return best;
}

/** Length as listed: rounded up to half metres, no allowance. */
export const cableLength = (exact: number) => Math.ceil(exact / NETWORK.lengthStep - 1e-9) * NETWORK.lengthStep;

export interface NetworkIndex {
  nodes: Map<string, NetworkNode>;
  segments: Map<string, NetworkSegment>;
  positions: Map<string, Vec2>;
  /** The cable feeding a consumer or distributor input. */
  incoming: Map<string, NetworkSegment>;
  /** The cable leaving an outlet (key: `outletKey`). */
  byOutlet: Map<string, NetworkSegment>;
  /** Cables leaving a node. */
  outgoing: Map<string, NetworkSegment[]>;
  /** Full route of each cable (including the part along followed cables). */
  routes: Map<string, Vec2[]>;
  /** Whether a cable's `follows` is consistent (else it is drawn straight). */
  followsValid: Map<string, boolean>;
}

/** Checks that a cable's followed cables form a chain from its own feeding node. */
export function followsChainValid(seg: NetworkSegment, segments: ReadonlyMap<string, NetworkSegment>): boolean {
  const f = seg.follows;
  if (!f || f.segmentIds.length === 0) return false;
  let node = seg.from.nodeId;
  for (const id of f.segmentIds) {
    const s = segments.get(id);
    if (!s || s.id === seg.id || s.medium !== seg.medium || s.from.nodeId !== node) return false;
    node = s.to.nodeId;
  }
  return true;
}

export function buildNetworkIndex(project: Pick<Project, 'nodes' | 'segments' | 'footprints'>): NetworkIndex {
  const fps = new Map(project.footprints.map((f) => [f.id, f]));
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const segments = new Map(project.segments.map((s) => [s.id, s]));
  const positions = new Map<string, Vec2>();
  for (const n of project.nodes) {
    const p = nodePosition(project, n, fps);
    if (p) positions.set(n.id, p);
  }
  const incoming = new Map<string, NetworkSegment>();
  const byOutlet = new Map<string, NetworkSegment>();
  const outgoing = new Map<string, NetworkSegment[]>();
  for (const s of project.segments) {
    incoming.set(s.to.nodeId, s);
    byOutlet.set(outletKey(s.from.nodeId, s.from.outletId), s);
    const list = outgoing.get(s.from.nodeId) ?? [];
    list.push(s);
    outgoing.set(s.from.nodeId, list);
  }

  const routes = new Map<string, Vec2[]>();
  const followsValid = new Map<string, boolean>();
  const visiting = new Set<string>();
  const route = (seg: NetworkSegment): Vec2[] => {
    const known = routes.get(seg.id);
    if (known) return known;
    const from = positions.get(seg.from.nodeId);
    const to = positions.get(seg.to.nodeId);
    let points: Vec2[] = [];
    if (from && to) {
      let valid = !!seg.follows && followsChainValid(seg, segments) && !visiting.has(seg.id);
      let head: Vec2[] = [from];
      if (valid) {
        visiting.add(seg.id);
        const ids = seg.follows!.segmentIds;
        head = [];
        for (let i = 0; i < ids.length; i++) {
          const r = route(segments.get(ids[i]!)!);
          if (r.length < 2) {
            valid = false;
            break;
          }
          const part = i === ids.length - 1 ? slicePolyline(r, seg.follows!.at) : r;
          head.push(...(head.length ? part.slice(1) : part));
        }
        visiting.delete(seg.id);
        if (!valid) head = [from];
      }
      followsValid.set(seg.id, valid);
      points = [...head, ...seg.vertices.map((v): Vec2 => [v[0], v[1]]), to];
    }
    routes.set(seg.id, points);
    return points;
  };
  for (const s of project.segments) route(s);

  return { nodes, segments, positions, incoming, byOutlet, outgoing, routes, followsValid };
}

let memo: { key: unknown[]; index: NetworkIndex } | null = null;

/** Network index of the project, cached for the current document state. */
export function networkIndex(project: Project): NetworkIndex {
  const key = [project.nodes, project.segments, project.footprints, project.catalogs];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.index;
  const index = buildNetworkIndex(project);
  memo = { key, index };
  return index;
}

// ---------------------------------------------------------------------------------------------
// Tree analysis

export function outletOf(ix: NetworkIndex, nodeId: string, outletId: string): Outlet | undefined {
  const n = ix.nodes.get(nodeId);
  return n && n.type !== 'consumer' ? n.outlets.find((o) => o.id === outletId) : undefined;
}

/** Rating of the outlet a cable leaves from (the cable type, 16 or 32 A). */
export function segmentRating(ix: NetworkIndex, seg: NetworkSegment): CeeRating | undefined {
  return outletOf(ix, seg.from.nodeId, seg.from.outletId)?.rating;
}

/** Cables from `nodeId` up to its source (nearest first); stops at a loop. */
export function upstream(ix: NetworkIndex, nodeId: string): NetworkSegment[] {
  const path: NetworkSegment[] = [];
  const seen = new Set<string>([nodeId]);
  let seg = ix.incoming.get(nodeId);
  while (seg && !seen.has(seg.from.nodeId)) {
    path.push(seg);
    seen.add(seg.from.nodeId);
    seg = ix.incoming.get(seg.from.nodeId);
  }
  return path;
}

/** True if the node is fed from a source (via any number of distributors). */
export function reachesSource(ix: NetworkIndex, nodeId: string): boolean {
  const node = ix.nodes.get(nodeId);
  if (node?.type === 'source') return true;
  const path = upstream(ix, nodeId);
  const top = path.at(-1);
  return !!top && ix.nodes.get(top.from.nodeId)?.type === 'source';
}

/** True if `nodeId` lies below `ancestorId` (or is it). */
export function isBelow(ix: NetworkIndex, nodeId: string, ancestorId: string): boolean {
  if (nodeId === ancestorId) return true;
  return upstream(ix, nodeId).some((s) => s.from.nodeId === ancestorId);
}

export const isActiveConsumer = (n: NetworkNode | undefined): n is ConsumerNode => n?.type === 'consumer' && !n.off;

/** Consumers fed through a node (the node itself if it is one). */
export function consumersBelow(ix: NetworkIndex, nodeId: string): ConsumerNode[] {
  const out: ConsumerNode[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const n = ix.nodes.get(id);
    if (n?.type === 'consumer') out.push(n);
    for (const s of ix.outgoing.get(id) ?? []) walk(s.to.nodeId);
  };
  walk(nodeId);
  return out;
}

/** Load in kW of everything fed through a node (switched-off consumers count 0). */
export function loadBelowKw(ix: NetworkIndex, nodeId: string): number {
  return consumersBelow(ix, nodeId).reduce((sum, c) => sum + (c.off ? 0 : (c.demandKw ?? 0)), 0);
}

export interface OutletLoad {
  outlet: Outlet;
  segment?: NetworkSegment;
  loadKw: number;
  /** Load / maximum power; undefined without rating (water). */
  utilization?: number;
}

/** Load of every outlet of a source or distributor. */
export function outletLoads(ix: NetworkIndex, nodeId: string): OutletLoad[] {
  const n = ix.nodes.get(nodeId);
  if (!n || n.type === 'consumer') return [];
  return n.outlets.map((outlet) => {
    const segment = ix.byOutlet.get(outletKey(n.id, outlet.id));
    const loadKw = segment ? loadBelowKw(ix, segment.to.nodeId) : 0;
    return {
      outlet,
      ...(segment ? { segment } : {}),
      loadKw,
      ...(outlet.rating ? { utilization: loadKw / maxPowerKw(outlet.rating) } : {}),
    };
  });
}

/** Utilisation of a distributor's input (sum of its outlets against the input rating). */
export function distributorUtilization(ix: NetworkIndex, nodeId: string): number | undefined {
  const n = ix.nodes.get(nodeId);
  if (n?.type !== 'distributor' || !n.inputRating) return undefined;
  return loadBelowKw(ix, nodeId) / maxPowerKw(n.inputRating);
}

/** The rating a receiving node asks for: the consumer's plug or the distributor's input. */
export function neededRating(n: NetworkNode): CeeRating | undefined {
  if (n.type === 'consumer') return n.plug;
  if (n.type === 'distributor') return n.inputRating;
  return undefined;
}

/** Plug and outlet differ: an adapter is needed at the end of this cable. */
export function needsAdapter(ix: NetworkIndex, seg: NetworkSegment): boolean {
  const rating = segmentRating(ix, seg);
  const target = ix.nodes.get(seg.to.nodeId);
  const need = target && neededRating(target);
  return !!rating && !!need && rating !== need;
}

/** Free outlets of a feeding node. */
export function freeOutlets(ix: NetworkIndex, nodeId: string): Outlet[] {
  const n = ix.nodes.get(nodeId);
  if (!n || n.type === 'consumer') return [];
  return n.outlets.filter((o) => !ix.byOutlet.has(outletKey(n.id, o.id)));
}

/** Best free outlet for a need: same rating first, else any free one. */
export function pickOutlet(ix: NetworkIndex, nodeId: string, need: CeeRating | undefined): Outlet | undefined {
  const free = freeOutlets(ix, nodeId);
  return free.find((o) => !need || o.rating === need) ?? free[0];
}
