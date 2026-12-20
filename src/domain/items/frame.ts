import { footprintShape } from '../footprints/shapes';
import { localToWorld, worldToLocal } from '../geometry/rect';
import { normalizeAngle } from '../geometry/vec';
import type { Footprint, ItemInstance, Placement, Project, Stand, Vec2 } from '../types';
import { ITEMS } from '../config';
import { areaInBox } from '../zones/zones';
import { itemEntryOf, itemSize } from './catalog';

/**
 * The stand editor works in stand-local metres: origin in the centre of the reference tent,
 * axes along its sides (PLAN, "Stand-Detaileditor"). All tents of a stand are at right angles
 * to each other, so every tent and item is axis-parallel there.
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

export function boxOf(center: Vec2, width: number, depth: number, turns: Turns): Box {
  const [w, d] = turns % 2 ? [depth, width] : [width, depth];
  return [center[0] - w / 2, center[1] - d / 2, center[0] + w / 2, center[1] + d / 2];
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

const boxArea = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

/** True if a box (stand-local) sticks out of the tents or zone polygons (beyond the tolerance). */
export function sticksOut(box: Box, rooms: readonly TentBox[]): boolean {
  const t = ITEMS.outsideTolerance;
  const inner: Box = [box[0] + t, box[1] + t, box[2] - t, box[3] - t];
  const covered = rooms.reduce((sum, r) => sum + areaInBox(r.polygon, inner), 0);
  return covered < boxArea(inner) - 1e-6;
}

/**
 * Snap targets of the rooms: a tent's box; for a zone, its axis-parallel edges as flat boxes
 * (slanted edges give no target).
 */
export function roomSnapTargets(rooms: readonly TentBox[]): Box[] {
  const out: Box[] = [];
  for (const r of rooms) {
    if (!r.zone) {
      out.push(r.box);
      continue;
    }
    const n = r.polygon.length;
    for (let i = 0; i < n; i++) {
      const a = r.polygon[i]!;
      const b = r.polygon[(i + 1) % n]!;
      if (Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6) {
        out.push([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
      }
    }
  }
  return out;
}

/** An item as the editor sees it. */
export interface StandItem {
  item: ItemInstance;
  /** Centre in stand-local metres. */
  center: Vec2;
  /** Quarter turns relative to the stand frame. */
  turns: Turns;
  width: number;
  depth: number;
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
    const { width, depth } = itemSize(project, item);
    result.push({ item, center, turns, width, depth, box: boxOf(center, width, depth, turns), clearance: !!itemEntryOf(project, item).clearance });
  }
  return result;
}

/**
 * Tent and tent-local data for an item at a stand-local position: the item belongs to the tent
 * its centre lies in (else the nearest tent of the stand).
 */
export function itemPlacementIn(
  project: Project,
  frame: StandFrame,
  center: Vec2,
  turns: Turns,
): Pick<ItemInstance, 'footprintId' | 'local' | 'quarterTurns'> | null {
  const boxes = tentBoxes(project, frame);
  if (boxes.length === 0) return null;
  const dist = (b: Box) => Math.hypot(Math.max(b[0] - center[0], 0, center[0] - b[2]), Math.max(b[1] - center[1], 0, center[1] - b[3]));
  const best = boxes.reduce((a, b) => (dist(b.box) < dist(a.box) ? b : a));
  const tent = project.footprints.find((f) => f.id === best.id)!;
  const local = worldToLocal(tent.placement, fromStand(frame, center));
  const round = (v: number) => Math.round(v * 10000) / 10000;
  return { footprintId: tent.id, local: [round(local[0]), round(local[1])], quarterTurns: mod4(turns - best.turns) };
}

/** World placement of an item (centre and rotation), or null if its tent is gone. */
export function itemWorldPlacement(project: Pick<Project, 'footprints'>, item: ItemInstance): Placement | null {
  const tent = project.footprints.find((f) => f.id === item.footprintId);
  if (!tent) return null;
  return {
    center: localToWorld(tent.placement, item.local),
    rotation: tent.placement.rotation + (item.quarterTurns * Math.PI) / 2,
  };
}
