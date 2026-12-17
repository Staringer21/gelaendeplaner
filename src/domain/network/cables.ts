import type { CeeRating, DistributorNode, Medium, NetworkSegment, Project, Vec2 } from '../types';
import {
  buildNetworkIndex,
  freeOutlets,
  isBelow,
  isFeeding,
  networkIndex,
  neededRating,
  pickOutlet,
  pointAlong,
  segmentRating,
  type NetworkIndex,
} from './graph';

/**
 * Rules of the cable tool (PLAN, "Zeichenregeln des Kabelwerkzeugs"). Cables are stored in
 * power-flow order: from an outlet to a consumer or distributor input.
 */

/** Where a cable starts or ends: on a node, or somewhere on an existing cable. */
export type CableEnd =
  | { kind: 'node'; nodeId: string }
  | { kind: 'line'; segmentId: string; at: number; point: Vec2 };

export type CableError =
  | 'same-node'
  | 'two-feeds'
  | 'two-consumers'
  | 'two-lines'
  | 'feed-to-line'
  | 'medium'
  | 'already-connected'
  | 'no-free-outlet'
  | 'cycle'
  | 'unknown';

export interface DirectPlan {
  kind: 'direct';
  medium: Medium;
  feed: { nodeId: string; outletId: string };
  target: string;
  /** Own vertices in power-flow order. */
  vertices: Vec2[];
  adapter: boolean;
}

export interface LinePlan {
  kind: 'line';
  medium: Medium;
  target: string;
  line: { segmentId: string; at: number; point: Vec2 };
  /** Own vertices from the point on the line towards the target. */
  vertices: Vec2[];
  /** "Parallel führen": follows the line up to the first node with a fitting free outlet. */
  parallel: { ok: true; feed: { nodeId: string; outletId: string }; follows: string[] } | { ok: false; reason: 'no-free-outlet' };
}

export type CablePlan = { ok: true; plan: DirectPlan | LinePlan } | { ok: false; reason: CableError };

type Role = 'feed' | 'need' | 'either' | 'line';

function roleOf(ix: NetworkIndex, end: CableEnd): Role | null {
  if (end.kind === 'line') return ix.segments.has(end.segmentId) ? 'line' : null;
  const n = ix.nodes.get(end.nodeId);
  if (!n) return null;
  return n.type === 'source' ? 'feed' : n.type === 'consumer' ? 'need' : 'either';
}

function mediumOf(ix: NetworkIndex, end: CableEnd): Medium | undefined {
  return end.kind === 'line' ? ix.segments.get(end.segmentId)?.medium : ix.nodes.get(end.nodeId)?.medium;
}

/** Can a cable start here? (A consumer that is already connected, a full outlet block: no.) */
export function checkStart(project: Project, end: CableEnd): CableError | null {
  const ix = networkIndex(project);
  const role = roleOf(ix, end);
  if (!role) return 'unknown';
  if (end.kind === 'node') {
    if (role === 'need' && ix.incoming.has(end.nodeId)) return 'already-connected';
    if (role === 'feed' && freeOutlets(ix, end.nodeId).length === 0) return 'no-free-outlet';
    if (role === 'either' && ix.incoming.has(end.nodeId) && freeOutlets(ix, end.nodeId).length === 0) return 'no-free-outlet';
  }
  return null;
}

/**
 * Plans a cable between two ends. `drawn` are the clicked intermediate points in drawing order
 * (from `start` to `end`).
 */
export function planCable(project: Project, start: CableEnd, end: CableEnd, drawn: Vec2[]): CablePlan {
  const ix = networkIndex(project);
  const a = roleOf(ix, start);
  const b = roleOf(ix, end);
  if (!a || !b) return { ok: false, reason: 'unknown' };
  if (mediumOf(ix, start) !== mediumOf(ix, end)) return { ok: false, reason: 'medium' };
  if (start.kind === 'node' && end.kind === 'node' && start.nodeId === end.nodeId) return { ok: false, reason: 'same-node' };
  if (a === 'line' && b === 'line') return { ok: false, reason: 'two-lines' };
  if (a === 'feed' && b === 'feed') return { ok: false, reason: 'two-feeds' };
  if (a === 'need' && b === 'need') return { ok: false, reason: 'two-consumers' };
  if ((a === 'feed' && b === 'line') || (a === 'line' && b === 'feed')) return { ok: false, reason: 'feed-to-line' };

  if (a === 'line' || b === 'line') {
    const line = (a === 'line' ? start : end) as Extract<CableEnd, { kind: 'line' }>;
    const target = (a === 'line' ? end : start) as Extract<CableEnd, { kind: 'node' }>;
    // From the line towards the target.
    const vertices = a === 'line' ? drawn : [...drawn].reverse();
    return planLine(ix, line, target.nodeId, vertices);
  }

  // Two nodes: decide which one feeds. A distributor feeds a consumer or another distributor
  // drawn after it, and is fed by a source.
  let feed: string;
  let need: string;
  let vertices: Vec2[];
  const s = (start as Extract<CableEnd, { kind: 'node' }>).nodeId;
  const e = (end as Extract<CableEnd, { kind: 'node' }>).nodeId;
  if (a === 'feed' || (a === 'either' && b !== 'feed')) {
    feed = s;
    need = e;
    vertices = drawn;
  } else {
    feed = e;
    need = s;
    vertices = [...drawn].reverse();
  }
  const needNode = ix.nodes.get(need)!;
  if (ix.incoming.has(need)) return { ok: false, reason: 'already-connected' };
  if (needNode.type === 'distributor' && isBelow(ix, feed, need)) return { ok: false, reason: 'cycle' };
  const outlet = pickOutlet(ix, feed, neededRating(needNode));
  if (!outlet) return { ok: false, reason: 'no-free-outlet' };
  const wanted = neededRating(needNode);
  return {
    ok: true,
    plan: {
      kind: 'direct',
      medium: needNode.medium,
      feed: { nodeId: feed, outletId: outlet.id },
      target: need,
      vertices: copy(vertices),
      adapter: !!wanted && !!outlet.rating && outlet.rating !== wanted,
    },
  };
}

function planLine(ix: NetworkIndex, line: Extract<CableEnd, { kind: 'line' }>, target: string, vertices: Vec2[]): CablePlan {
  const seg = ix.segments.get(line.segmentId)!;
  const node = ix.nodes.get(target)!;
  if (node.type === 'source') return { ok: false, reason: 'feed-to-line' };
  if (ix.incoming.has(target)) return { ok: false, reason: 'already-connected' };
  if (node.type === 'distributor' && isBelow(ix, seg.from.nodeId, target)) return { ok: false, reason: 'cycle' };

  // Walk up from the line to the first node with a free outlet of the needed rating.
  const need = neededRating(node);
  const chain: NetworkSegment[] = [seg];
  let parallel: LinePlan['parallel'] = { ok: false, reason: 'no-free-outlet' };
  for (;;) {
    const at = chain[0]!.from.nodeId;
    const outlet = freeOutlets(ix, at).find((o) => !need || !o.rating || o.rating === need);
    if (outlet) {
      parallel = { ok: true, feed: { nodeId: at, outletId: outlet.id }, follows: chain.map((c) => c.id) };
      break;
    }
    const up = ix.incoming.get(at);
    if (!up || chain.some((c) => c.id === up.id)) break;
    chain.unshift(up);
  }
  return {
    ok: true,
    plan: {
      kind: 'line',
      medium: seg.medium,
      target,
      line: { segmentId: line.segmentId, at: line.at, point: [line.point[0], line.point[1]] },
      vertices: copy(vertices),
      parallel,
    },
  };
}

const copy = (points: Vec2[]): Vec2[] => points.map((p): Vec2 => [p[0], p[1]]);

// ---------------------------------------------------------------------------------------------
// Applying plans (on Immer drafts or plain copies)

export function applyDirect(d: Project, plan: DirectPlan, id: string): void {
  d.segments.push({ id, medium: plan.medium, from: { ...plan.feed }, to: { nodeId: plan.target }, vertices: copy(plan.vertices) });
}

export function applyParallel(d: Project, plan: LinePlan, id: string): boolean {
  if (!plan.parallel.ok) return false;
  d.segments.push({
    id,
    medium: plan.medium,
    from: { ...plan.parallel.feed },
    to: { nodeId: plan.target },
    vertices: copy(plan.vertices),
    follows: { segmentIds: [...plan.parallel.follows], at: plan.line.at },
  });
  return true;
}

export interface DistributorIds {
  distributor: string;
  /** Second half of the split cable (distributor → old target). */
  rest: string;
  /** New cable (distributor → new target). */
  cable: string;
  outlets: [string, string, string];
}

/**
 * "Verteiler setzen": splits the cable at the point, inserts a distributor (input = cable type)
 * with three outlets (cable type for the old line, the new target's plug, one spare 16 A; water:
 * two outlets) and connects the new target. Cables following the split cable keep following it.
 */
export function applyDistributor(d: Project, plan: LinePlan, ids: DistributorIds): boolean {
  const before = buildNetworkIndex(d);
  const seg = d.segments.find((s) => s.id === plan.line.segmentId);
  const target = before.nodes.get(plan.target);
  if (!seg || !target) return false;
  const route = before.routes.get(seg.id) ?? [];
  const rating = segmentRating(before, seg);
  const power = plan.medium === 'power';
  const need = neededRating(target);
  const [px, py] = pointAlong(route, plan.line.at);
  const point: Vec2 = [px, py];

  // Own vertices before and after the split point (followed parts become own vertices).
  const inner = route.slice(1, -1);
  const along = (v: Vec2) => pointLengths(route, v);
  const first = copy(inner.filter((v) => along(v) < plan.line.at));
  const rest = copy(inner.filter((v) => along(v) > plan.line.at));

  const distributor: DistributorNode = {
    id: ids.distributor,
    medium: plan.medium,
    type: 'distributor',
    position: point,
    ...(power && rating ? { inputRating: rating } : {}),
    // Water: a Y piece with two outlets (PLAN, stage 6).
    outlets: power
      ? [
          { id: ids.outlets[0], rating: rating ?? 16 },
          { id: ids.outlets[1], rating: need ?? 16 },
          { id: ids.outlets[2], rating: 16 as CeeRating },
        ]
      : [{ id: ids.outlets[0] }, { id: ids.outlets[1] }],
  };
  d.nodes.push(distributor);
  const oldTo = seg.to.nodeId;
  seg.to = { nodeId: ids.distributor };
  seg.vertices = first;
  delete seg.follows;
  d.segments.push({ id: ids.rest, medium: plan.medium, from: { nodeId: ids.distributor, outletId: ids.outlets[0] }, to: { nodeId: oldTo }, vertices: rest });
  d.segments.push({
    id: ids.cable,
    medium: plan.medium,
    from: { nodeId: ids.distributor, outletId: ids.outlets[1] },
    to: { nodeId: plan.target },
    vertices: copy(plan.vertices),
  });

  // Followers of the split cable: through it → also through the new second half.
  for (const s of d.segments) {
    const f = s.follows;
    if (!f) continue;
    const i = f.segmentIds.indexOf(seg.id);
    if (i < 0) continue;
    if (i < f.segmentIds.length - 1) f.segmentIds.splice(i + 1, 0, ids.rest);
    else if (f.at > plan.line.at) {
      f.segmentIds.push(ids.rest);
      f.at -= plan.line.at;
    }
  }
  return true;
}

/** Distance along a polyline to a point that lies on one of its vertices. */
function pointLengths(route: Vec2[], v: Vec2): number {
  let walked = 0;
  for (let i = 0; i < route.length; i++) {
    if (i > 0) walked += Math.hypot(route[i]![0] - route[i - 1]![0], route[i]![1] - route[i - 1]![1]);
    if (route[i]![0] === v[0] && route[i]![1] === v[1]) return walked;
  }
  return walked;
}

/** Turns a parallel cable into a cable with its own vertices along the current route. */
export function materialize(seg: NetworkSegment, route: readonly Vec2[]): void {
  if (!seg.follows) return;
  if (route.length >= 2) seg.vertices = route.slice(1, -1).map((v): Vec2 => [v[0], v[1]]);
  delete seg.follows;
}

/** True if a node can feed at all (for hints). */
export const canFeed = (project: Project, nodeId: string) => {
  const n = networkIndex(project).nodes.get(nodeId);
  return !!n && isFeeding(n);
};
