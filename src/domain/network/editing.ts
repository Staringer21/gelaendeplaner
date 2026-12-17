import { worldToLocal } from '../geometry/rect';
import { containsPoint, footprintShape } from '../footprints/shapes';
import type { CeeRating, ConsumerNode, Footprint, NetworkNode, Outlet, Project, Vec2 } from '../types';
import { buildNetworkIndex, followsChainValid, isFoodTruckPitch, nodePosition, outletKey, type NetworkIndex } from './graph';
import { materialize } from './cables';

/**
 * Keeps the network consistent with the rest of the document after any change:
 * - consumers anchored to a deleted footprint become free (food-truck and catalog consumers go
 *   with it),
 * - every food-truck pitch has exactly one automatic CEE 16 A consumer,
 * - cables lose dangling ends, outlets and nodes feed/take at most one cable,
 * - parallel cables whose followed cables are gone keep their old line as own vertices.
 * `before` is the document before the change (for positions and routes of removed objects).
 */
export function normalizeNetwork(d: Project, before: Project, newId: () => string): void {
  let beforeIx: NetworkIndex | null = null;
  const old = () => (beforeIx ??= buildNetworkIndex(before));
  const fps = new Map(d.footprints.map((f) => [f.id, f]));

  // Anchored consumers whose footprint is gone.
  keep(d, 'nodes', (n) => {
    if (n.type !== 'consumer' || !n.anchor || fps.has(n.anchor.footprintId)) return true;
    if (n.foodTruck || n.fromCatalog) return false;
    const pos = old().positions.get(n.id) ?? n.position;
    delete n.anchor;
    if (pos) n.position = [pos[0], pos[1]];
    return !!pos;
  });

  // Food trucks: one automatic consumer per food-truck pitch, none elsewhere.
  const truckPitches = new Set(d.footprints.filter((f) => isFoodTruckPitch(d, f)).map((f) => f.id));
  const served = new Set<string>();
  keep(d, 'nodes', (n) => {
    if (n.type !== 'consumer' || !n.foodTruck) return true;
    const pitch = n.anchor?.footprintId;
    if (!pitch || !truckPitches.has(pitch) || served.has(pitch)) return false;
    served.add(pitch);
    return true;
  });
  for (const id of truckPitches) {
    if (!served.has(id)) d.nodes.push(foodTruckConsumer(newId(), id));
  }

  // Cables: both ends must exist, one cable per outlet and per input.
  const nodes = new Map(d.nodes.map((n) => [n.id, n]));
  const usedOutlets = new Set<string>();
  const fed = new Set<string>();
  keep(d, 'segments', (s) => {
    const from = nodes.get(s.from.nodeId);
    const to = nodes.get(s.to.nodeId);
    if (!from || from.type === 'consumer' || !from.outlets.some((o) => o.id === s.from.outletId)) return false;
    if (!to || to.type === 'source' || to.id === from.id) return false;
    const key = outletKey(s.from.nodeId, s.from.outletId);
    if (usedOutlets.has(key) || fed.has(s.to.nodeId)) return false;
    usedOutlets.add(key);
    fed.add(s.to.nodeId);
    return true;
  });

  // Parallel cables whose chain broke keep their previous line.
  const segments = new Map(d.segments.map((s) => [s.id, s]));
  for (const s of d.segments) {
    if (s.follows && !followsChainValid(s, segments)) materialize(s, old().routes.get(s.id) ?? []);
  }
}

/** Filters a list in place-ish: assigns a new array only if something was dropped (keeps drafts unchanged). */
function keep<K extends 'nodes' | 'segments'>(d: Project, key: K, pred: (x: Project[K][number]) => boolean): void {
  const list = d[key] as Project[K][number][];
  const kept = list.filter(pred);
  if (kept.length !== list.length) (d[key] as Project[K][number][]) = kept;
}

export function foodTruckConsumer(id: string, footprintId: string): ConsumerNode {
  return { id, medium: 'power', type: 'consumer', name: '', anchor: { footprintId, local: [0, 0] }, plug: 16, foodTruck: true };
}

/** Moves a node: free nodes get a new position, anchored consumers a new local position. */
export function moveNode(d: Project, nodeId: string, to: Vec2): void {
  const n = d.nodes.find((x) => x.id === nodeId);
  if (!n) return;
  if (n.type === 'consumer' && n.anchor) {
    const fp = d.footprints.find((f) => f.id === n.anchor!.footprintId);
    if (fp) {
      n.anchor.local = worldToLocal(fp.placement, to);
      return;
    }
  }
  n.position = [to[0], to[1]];
}

/** The footprint of a stand under a point (else its reference footprint). */
function standFootprintAt(project: Project, standId: string, at: Vec2): Footprint | undefined {
  const stand = project.stands.find((s) => s.id === standId);
  if (!stand) return undefined;
  const members = project.footprints.filter((f) => stand.footprintIds.includes(f.id));
  return members.find((f) => containsPoint(footprintShape(project, f), at)) ?? members.find((f) => f.id === stand.referenceFootprintId) ?? members[0];
}

/**
 * A footprint a consumer can belong to on its own: pitches, special structures and loose stage
 * areas (stands and stages are owners via their areas; loose tents are not owners).
 */
export const isOwnerFootprint = (f: Footprint) => f.kind !== 'tent' && !f.standId;

/**
 * Assigns a consumer to an owner – a stand or a pitch (it then moves with it) – or makes it
 * free (`null`). Its position on the map stays where it is.
 */
export function assignConsumer(d: Project, nodeId: string, ownerId: string | null): void {
  const n = d.nodes.find((x) => x.id === nodeId);
  if (n?.type !== 'consumer' || n.foodTruck || n.itemId || n.fromCatalog) return;
  const pos = nodePosition(d, n);
  if (!pos) return;
  if (!ownerId) {
    delete n.anchor;
    n.position = [pos[0], pos[1]];
    return;
  }
  const own = d.footprints.find((f) => f.id === ownerId && isOwnerFootprint(f));
  const fp = own ?? standFootprintAt(d, ownerId, pos);
  if (!fp) return;
  n.anchor = { footprintId: fp.id, local: worldToLocal(fp.placement, pos) };
  delete n.position;
}

/** The stand a consumer belongs to (via its anchor), if any. */
export function consumerStandId(project: Project, n: NetworkNode): string | undefined {
  if (n.type !== 'consumer' || !n.anchor) return undefined;
  return project.footprints.find((f) => f.id === n.anchor!.footprintId)?.standId;
}

/** Owner of a consumer: its stand, or the pitch / special structure / loose stage area it is anchored to. */
export function consumerOwnerId(project: Project, n: NetworkNode): string | undefined {
  if (n.type !== 'consumer' || !n.anchor) return undefined;
  const fp = project.footprints.find((f) => f.id === n.anchor!.footprintId);
  if (!fp) return undefined;
  return fp.standId ?? (isOwnerFootprint(fp) ? fp.id : undefined);
}

/** The owner at a point for placing a consumer: a stand (via its tent) before another footprint. */
export function ownerAt(project: Project, at: Vec2): string | undefined {
  const under = project.footprints.filter((f) => containsPoint(footprintShape(project, f), at));
  return under.find((f) => f.standId)?.standId ?? under.find(isOwnerFootprint)?.id;
}

/**
 * Sets the number of 32 A and 16 A outlets of a source or distributor (water: `count16` outlets).
 * Only free outlets are removed; returns false if that is not enough.
 */
export function setOutletCounts(d: Project, nodeId: string, count32: number, count16: number, newId: () => string): boolean {
  const n = d.nodes.find((x) => x.id === nodeId);
  if (!n || n.type === 'consumer') return false;
  const used = new Set(d.segments.filter((s) => s.from.nodeId === nodeId).map((s) => s.from.outletId));
  const adjust = (rating: CeeRating | undefined, wanted: number): Outlet[] | null => {
    const current = n.outlets.filter((o) => o.rating === rating);
    if (current.length <= wanted) {
      return [...current, ...Array.from({ length: wanted - current.length }, (): Outlet => ({ id: newId(), ...(rating ? { rating } : {}) }))];
    }
    const keep = [...current.filter((o) => used.has(o.id)), ...current.filter((o) => !used.has(o.id))].slice(0, wanted);
    return keep.length < current.filter((o) => used.has(o.id)).length ? null : keep;
  };
  const power = n.medium === 'power';
  const a = power ? adjust(32, count32) : [];
  const b = adjust(power ? 16 : undefined, count16);
  if (!a || !b) return false;
  n.outlets = [...a, ...b];
  return true;
}

/** Outlets for a new source or distributor. */
export function makeOutlets(count32: number, count16: number, power: boolean, newId: () => string): Outlet[] {
  if (!power) return Array.from({ length: count16 }, () => ({ id: newId() }));
  return [
    ...Array.from({ length: count32 }, (): Outlet => ({ id: newId(), rating: 32 })),
    ...Array.from({ length: count16 }, (): Outlet => ({ id: newId(), rating: 16 })),
  ];
}

/** Deletes nodes and cables. Cables at deleted nodes go too; consumers stay unconnected. */
export function deleteNetwork(d: Project, nodeIds: string[], segmentIds: string[]): void {
  const nodes = new Set(nodeIds);
  const segs = new Set(segmentIds);
  // Food-truck consumers belong to their pitch: they can be switched off, not deleted.
  // Item consumers belong to their item and go only with it.
  d.nodes = d.nodes.filter((n) => !nodes.has(n.id) || (n.type === 'consumer' && (!!n.foodTruck || !!n.itemId)));
  d.segments = d.segments.filter((s) => !segs.has(s.id));
}

/**
 * Copies the consumers anchored to copied footprints (e.g. a duplicated food-truck pitch);
 * consumers of items follow their copied item (`itemIdMap`).
 */
export function copyAnchoredConsumers(
  d: Project,
  source: Project,
  footprintIdMap: ReadonlyMap<string, string>,
  newId: () => string,
  itemIdMap: ReadonlyMap<string, string> = new Map(),
): void {
  for (const n of source.nodes) {
    if (n.type !== 'consumer' || !n.anchor) continue;
    const copyFp = footprintIdMap.get(n.anchor.footprintId);
    if (!copyFp) continue;
    const itemId = n.itemId && itemIdMap.get(n.itemId);
    if (n.itemId && !itemId) continue;
    d.nodes.push({
      ...structuredClone(n),
      id: newId(),
      anchor: { footprintId: copyFp, local: [n.anchor.local[0], n.anchor.local[1]] },
      ...(itemId ? { itemId } : {}),
    });
  }
}

/** Moves free nodes and own cable vertices by an offset (moving a selection). */
export function translateNetwork(d: Project, nodeIds: ReadonlySet<string>, segmentIds: ReadonlySet<string>, offset: Vec2): void {
  for (const n of d.nodes) {
    if (!nodeIds.has(n.id) || (n.type === 'consumer' && n.anchor) || !n.position) continue;
    n.position = [n.position[0] + offset[0], n.position[1] + offset[1]];
  }
  for (const s of d.segments) {
    if (!segmentIds.has(s.id)) continue;
    s.vertices = s.vertices.map((v): Vec2 => [v[0] + offset[0], v[1] + offset[1]]);
  }
}

