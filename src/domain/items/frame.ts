import { footprintShape } from '../footprints/shapes';
import { localToWorld, worldToLocal } from '../geometry/rect';
import { angleDiffMod90, normalizeAngle } from '../geometry/vec';
import type { Footprint, ItemInstance, Placement, Project, Stand, Vec2 } from '../types';
import { ITEMS } from '../config';
import { areaInConvex } from '../zones/zones';
import { itemEntryOf, itemSize } from './catalog';

/**
 * The stand editor works in stand-local metres: origin in the centre of the reference tent,
 * axes along its sides (PLAN, "Stand-Detaileditor"). All tents of a stand are at right angles
 * to each other, so every tent and every item in a tent is axis-parallel there. In a zone items may
 * follow a slanted edge: they carry an extra turn (`skew`, schema 10).
 */
export type Turns = 0 | 1 | 2 | 3;
/** Axis-parallel rectangle [minX, minY, maxX, maxY] in stand-local metres. */
export type Box = [number, number, number, number];

export interface StandFrame {
  standId: string;
  placement: Placement;
}

export function standFrame(project: Project, standId: string): StandFrame | null {
  const stand = project.stands.find((s) => s.id === standId);
  const ref = stand && project.footprints.find((f) => f.id === stand.referenceFootprintId);
  if (!stand || !ref) return null;
  return { standId, placement: ref.placement };
}

export const toStand = (frame: StandFrame, world: Vec2): Vec2 => worldToLocal(frame.placement, world);
export const fromStand = (frame: StandFrame, local: Vec2): Vec2 => localToWorld(frame.placement, local);

export const mod4 = (n: number): Turns => (((n % 4) + 4) % 4) as Turns;

/** Quarter turns of a tent relative to the stand frame. */
export function tentTurns(frame: StandFrame, tent: Footprint): Turns {
  return mod4(Math.round(normalizeAngle(tent.placement.rotation - frame.placement.rotation) / (Math.PI / 2)));
}

/** An item's rectangle in stand-local metres: centre, own size and its turn (radians). */
export interface ItemRect {
  center: Vec2;
  width: number;
  depth: number;
  angle: number;
}

/** Corners of an item rectangle, counter-clockwise. */
export function rectCorners(r: ItemRect): Vec2[] {
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  const hw = r.width / 2;
  const hd = r.depth / 2;
  const local: Vec2[] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([x, y]) => [r.center[0] + x * c - y * s, r.center[1] + x * s + y * c]);
}

/** Bounding box of points. */
export function boxAround(points: readonly Vec2[]): Box {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const rectOfBox = (b: Box): ItemRect => ({ center: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], width: b[2] - b[0], depth: b[3] - b[1], angle: 0 });

/** Splits a turn into quarter turns and the rest within ±45° (rounded, 0 when tiny). */
export function splitTurn(angle: number): { turns: Turns; skew: number } {
  const skew = angleDiffMod90(angle, 0);
  const turns = mod4(Math.round((angle - skew) / (Math.PI / 2)));
  const rounded = Math.round(skew * 1e6) / 1e6;
  return { turns, skew: Math.abs(rounded) < 1e-6 ? 0 : rounded };
}

/** True if a point lies inside an item rectangle. */
export function rectContains(r: ItemRect, p: Vec2): boolean {
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  const dx = p[0] - r.center[0];
  const dy = p[1] - r.center[1];
  return Math.abs(dx * c + dy * s) <= r.width / 2 + 1e-9 && Math.abs(-dx * s + dy * c) <= r.depth / 2 + 1e-9;
}

/** Overlap area of two item rectangles. */
export function rectOverlap(a: ItemRect, b: ItemRect): number {
  return areaInConvex(rectCorners(a), rectCorners(b));
}

export function standTents(project: Project, stand: Stand): Footprint[] {
  return project.footprints.filter((f) => f.standId === stand.id);
}

export interface TentBox {
  id: string;
  /** Bounding box in stand-local metres (the tent itself for rectangles). */
  box: Box;
  turns: Turns;
  /** Corners in stand-local metres: four for a tent, the polygon for a zone. */
  polygon: Vec2[];
  /** True for a zone polygon. */
  zone: boolean;
}

/** The stand's tents as boxes in stand-local metres. */
export function tentBoxes(project: Project, frame: StandFrame): TentBox[] {
  const stand = project.stands.find((s) => s.id === frame.standId);
  if (!stand) return [];
  return standTents(project, stand).map((f) => {
    const shape = footprintShape(project, f);
    const corners = shape.corners.map((c) => toStand(frame, c));
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    return {
      id: f.id,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      turns: tentTurns(frame, f),
      polygon: corners,
      zone: !!shape.outline,
    };
  });
}

/** True if an item rectangle (or a box) sticks out of the tents or zone polygons (beyond the tolerance). */
export function sticksOut(shape: ItemRect | Box, rooms: readonly TentBox[]): boolean {
  const r = Array.isArray(shape) ? rectOfBox(shape as Box) : (shape as ItemRect);
  const t = ITEMS.outsideTolerance;
  const inner: ItemRect = { ...r, width: Math.max(0, r.width - 2 * t), depth: Math.max(0, r.depth - 2 * t) };
  const covered = rooms.reduce((sum, room) => sum + areaInConvex(room.polygon, rectCorners(inner)), 0);
  return covered < inner.width * inner.depth - 1e-6;
}

/** A straight edge in stand-local metres. */
export type Edge = [Vec2, Vec2];

const ringEdges = (ring: readonly Vec2[]): Edge[] => ring.map((a, i) => [a, ring[(i + 1) % ring.length]!]);

/** All walls of the tents and edges of the zone polygons: items snap and align to them. */
export function roomEdges(rooms: readonly TentBox[]): Edge[] {
  return rooms.flatMap((r) => ringEdges(r.polygon));
}

/** The four sides of each item. */
export function itemEdges(items: readonly ItemRect[]): Edge[] {
  return items.flatMap((i) => ringEdges(rectCorners(i)));
}

/** An item as the editor sees it. */
export interface StandItem extends ItemRect {
  item: ItemInstance;
  /** Centre in stand-local metres. */
  center: Vec2;
  /** Quarter turns relative to the stand frame (the rest of `angle` is the item's skew). */
  turns: Turns;
  corners: Vec2[];
  /** Bounding box of the corners. */
  box: Box;
  clearance: boolean;
}

/** Items standing in the stand's tents, in stand-local terms. */
export function standItems(project: Project, frame: StandFrame): StandItem[] {
  const tents = new Map(project.footprints.filter((f) => f.standId === frame.standId).map((f) => [f.id, f]));
  const result: StandItem[] = [];
  for (const item of project.items) {
    const tent = tents.get(item.footprintId);
    if (!tent) continue;
    const center = toStand(frame, localToWorld(tent.placement, item.local));
    const turns = mod4(item.quarterTurns + tentTurns(frame, tent));
    const angle = (turns * Math.PI) / 2 + (item.skew ?? 0);
    const { width, depth } = itemSize(project, item);
    const corners = rectCorners({ center, width, depth, angle });
    result.push({ item, center, turns, angle, width, depth, corners, box: boxAround(corners), clearance: !!itemEntryOf(project, item).clearance });
  }
  return result;
}

/**
 * Tent and tent-local data for an item at a stand-local position and turn (radians): the item
 * belongs to the tent its centre lies in (else the nearest tent of the stand). Only zones keep a
 * skew; in tents the turn is rounded to quarter turns.
 */
export function itemPlacementIn(
  project: Project,
  frame: StandFrame,
  center: Vec2,
  angle: number,
): Pick<ItemInstance, 'footprintId' | 'local' | 'quarterTurns' | 'skew'> | null {
  const boxes = tentBoxes(project, frame);
  if (boxes.length === 0) return null;
  const dist = (b: Box) => Math.hypot(Math.max(b[0] - center[0], 0, center[0] - b[2]), Math.max(b[1] - center[1], 0, center[1] - b[3]));
  const best = boxes.reduce((a, b) => (dist(b.box) < dist(a.box) ? b : a));
  const tent = project.footprints.find((f) => f.id === best.id)!;
  const local = worldToLocal(tent.placement, fromStand(frame, center));
  const round = (v: number) => Math.round(v * 10000) / 10000;
  const { turns, skew } = splitTurn(angle - (best.turns * Math.PI) / 2);
  const at = { footprintId: tent.id, local: [round(local[0]), round(local[1])] as Vec2, quarterTurns: turns };
  return best.zone && skew !== 0 ? { ...at, skew } : at;
}

/** World placement of an item (centre and rotation), or null if its tent is gone. */
export function itemWorldPlacement(project: Pick<Project, 'footprints'>, item: ItemInstance): Placement | null {
  const tent = project.footprints.find((f) => f.id === item.footprintId);
  if (!tent) return null;
  return {
    center: localToWorld(tent.placement, item.local),
    rotation: tent.placement.rotation + (item.quarterTurns * Math.PI) / 2 + (item.skew ?? 0),
  };
}
