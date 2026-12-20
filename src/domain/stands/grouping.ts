import { nextStandColor } from './colors';
import { fixedStandColor, isStandKind, standKindOf } from '../catalog/footprints';
import { TOLERANCES } from '../config';
import { polygonDistance } from '../geometry/polygons';
import { angleDiffMod90, isRightAngled } from '../geometry/vec';
import { footprintShape, projectShapeIndex, shapeArea, shapePolygon, ShapeIndex, type Shape } from '../footprints/shapes';
import type { Footprint, Placement, Project, Stand } from '../types';
import { isZoneKind } from '../zones/zones';
import { centroidOf, snapShapes, transformShapes } from './snapping';

/** Rotations count as right-angled to each other within this tolerance (radians, ~0.006°). */
export const RIGHT_ANGLE_EPS = 1e-4;

// ---------------------------------------------------------------------------------------------
// Touch graph and components

/** Adjacency of shapes that touch (outline distance ≤ 2 cm). */
export function touchGraph(shapes: Shape[]): Map<string, Set<string>> {
  const index = new ShapeIndex(shapes);
  const graph = new Map<string, Set<string>>(shapes.map((s) => [s.id, new Set<string>()]));
  for (const s of shapes) {
    for (const n of index.search(s.bbox, TOLERANCES.touchDistance)) {
      if (n.id <= s.id) continue;
      if (polygonDistance(shapePolygon(s), shapePolygon(n)) <= TOLERANCES.touchDistance) {
        graph.get(s.id)!.add(n.id);
        graph.get(n.id)!.add(s.id);
      }
    }
  }
  return graph;
}

/** Connected components of the touch graph, each in input order. */
export function touchComponents(shapes: Shape[]): string[][] {
  const graph = touchGraph(shapes);
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const s of shapes) {
    if (seen.has(s.id)) continue;
    const component = new Set<string>([s.id]);
    const stack = [s.id];
    seen.add(s.id);
    while (stack.length) {
      for (const n of graph.get(stack.pop()!)!) {
        if (seen.has(n)) continue;
        seen.add(n);
        component.add(n);
        stack.push(n);
      }
    }
    out.push(shapes.map((x) => x.id).filter((id) => component.has(id)));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Lookups

const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));

export function standShapes(project: Project, stand: Stand): Shape[] {
  const fps = byId(project.footprints);
  const index = projectShapeIndex(project);
  return stand.footprintIds
    .map((id) => fps.get(id))
    .filter((f): f is Footprint => !!f)
    .map((f) => index.byId.get(f.id) ?? footprintShape(project, f));
}

export const standArea = (shapes: Shape[]) => shapes.reduce((sum, s) => sum + shapeArea(s), 0);

export function standCentroid(project: Project, stand: Stand) {
  return centroidOf(standShapes(project, stand));
}

/** The largest shape (ties: first), used as reference frame of a stand. */
function largest(shapes: Shape[]): Shape | undefined {
  return shapes.reduce<Shape | undefined>((best, s) => (!best || shapeArea(s) > shapeArea(best) ? s : best), undefined);
}

// ---------------------------------------------------------------------------------------------
// Join

export type JoinProblem = 'empty' | 'not-tent' | 'mixed' | 'zone' | 'not-right-angled' | 'not-connected';

export interface JoinPlan {
  /** All tents of the new stand (selected tents plus the full stands they belong to). */
  footprintIds: string[];
  /** Existing stands that will be merged. */
  standIds: string[];
  /** Named stands among them; with two or more the user chooses the name. */
  named: { id: string; name: string }[];
  /** Tents form a stand, stage areas a stage, a zone a stand of its kind. */
  kind: Stand['kind'];
}

export type JoinCheck = { ok: true; plan: JoinPlan } | { ok: false; problem: JoinProblem };

/**
 * Checks whether the selected footprints can form one stand: only tents, all rotations equal
 * modulo 90°, and one connected cluster of touching tents. Stands that contain a selected tent
 * are merged as a whole.
 */
export function checkJoin(project: Project, selectedIds: string[]): JoinCheck {
  const fps = byId(project.footprints);
  const selected = selectedIds.map((id) => fps.get(id)).filter((f): f is Footprint => !!f);
  if (selected.length === 0) return { ok: false, problem: 'empty' };
  if (selected.some((f) => !isStandKind(f.kind))) return { ok: false, problem: 'not-tent' };
  if (selected.some((f) => f.kind !== selected[0]!.kind)) return { ok: false, problem: 'mixed' };
  const kind = standKindOf(selected[0]!.kind as Parameters<typeof standKindOf>[0]);

  const stands = byId(project.stands);
  const standIds = [...new Set(selected.map((f) => f.standId).filter((id): id is string => !!id && stands.has(id)))];
  const ids = new Set(selected.map((f) => f.id));
  for (const sid of standIds) for (const id of stands.get(sid)!.footprintIds) ids.add(id);
  const footprintIds = project.footprints.filter((f) => ids.has(f.id)).map((f) => f.id);
  // A zone is a stand of its own: its outline is drawn as large as needed instead.
  if (isZoneKind(kind) && footprintIds.length > 1) return { ok: false, problem: 'zone' };

  const index = projectShapeIndex(project);
  const shapes = footprintIds.map((id) => index.byId.get(id)!);
  const ref = shapes[0]!.placement.rotation;
  if (!shapes.every((s) => isRightAngled(s.placement.rotation, ref, RIGHT_ANGLE_EPS))) {
    return { ok: false, problem: 'not-right-angled' };
  }
  if (touchComponents(shapes).length > 1) return { ok: false, problem: 'not-connected' };

  const named = standIds
    .map((id) => stands.get(id)!)
    .filter((s) => s.name && s.name.trim() !== '')
    .map((s) => ({ id: s.id, name: s.name! }));
  return { ok: true, plan: { footprintIds, standIds, named, kind } };
}

/**
 * Applies a join plan to a (draft) project. The largest existing stand survives with its id;
 * without existing stands a new one with `newStandId` is created. `keepName` decides between
 * several named stands; otherwise the only name is kept.
 */
export function applyJoin(project: Project, plan: JoinPlan, newStandId: string, keepName?: string): string {
  const standsById = byId(project.stands);
  const existing = plan.standIds.map((id) => standsById.get(id)!).filter(Boolean);
  const survivor = existing.reduce<Stand | undefined>(
    (best, s) => (!best || s.footprintIds.length > best.footprintIds.length ? s : best),
    undefined,
  );
  const name = keepName ?? plan.named[0]?.name;

  const dropped = new Set(existing.filter((s) => s !== survivor).map((s) => s.id));
  project.stands = project.stands.filter((s) => !dropped.has(s.id));

  let stand = survivor;
  if (!stand) {
    // Reference is chosen below, once the members are known.
    const color = fixedStandColor(plan.kind) ?? nextStandColor(project.stands);
    stand = { id: newStandId, kind: plan.kind, footprintIds: [], referenceFootprintId: '', color };
    project.stands.push(stand);
  }
  stand.footprintIds = [...plan.footprintIds];
  if (name) stand.name = name;
  else delete stand.name;

  const members = new Set(plan.footprintIds);
  for (const f of project.footprints) if (members.has(f.id)) f.standId = stand.id;
  if (!members.has(stand.referenceFootprintId)) {
    stand.referenceFootprintId = largest(standShapes(project, stand))!.id;
  }
  return stand.id;
}

// ---------------------------------------------------------------------------------------------
// Detach / delete

/**
 * Removes footprints from their stands (draft project). A stand that falls apart keeps its id and
 * name for the largest connected part; every other part becomes an unnamed stand of its own.
 * Stands without tents are deleted. Returns the ids of new stands.
 */
export function applyDetach(project: Project, footprintIds: string[], newStandId: () => string): string[] {
  const detach = new Set(footprintIds);
  const created: string[] = [];
  const affected = project.stands.filter((s) => s.footprintIds.some((id) => detach.has(id)));
  for (const f of project.footprints) if (detach.has(f.id)) delete f.standId;

  for (const stand of affected) {
    stand.footprintIds = stand.footprintIds.filter((id) => !detach.has(id));
    if (stand.footprintIds.length === 0) {
      project.stands = project.stands.filter((s) => s.id !== stand.id);
      continue;
    }
    const shapes = standShapes(project, stand);
    const area = new Map(shapes.map((s) => [s.id, shapeArea(s)]));
    const parts = touchComponents(shapes).sort(
      (a, b) =>
        b.length - a.length ||
        b.reduce((x, id) => x + area.get(id)!, 0) - a.reduce((x, id) => x + area.get(id)!, 0),
    );
    const [keep, ...rest] = parts;
    stand.footprintIds = keep!;
    if (!keep!.includes(stand.referenceFootprintId)) {
      stand.referenceFootprintId = largest(shapes.filter((s) => keep!.includes(s.id)))!.id;
    }
    for (const part of rest) {
      const id = newStandId();
      const partShapes = shapes.filter((s) => part.includes(s.id));
      project.stands.push({
        id,
        kind: stand.kind,
        footprintIds: part,
        referenceFootprintId: largest(partShapes)!.id,
        color: fixedStandColor(stand.kind) ? stand.color : nextStandColor(project.stands),
      });
      for (const f of project.footprints) if (part.includes(f.id)) f.standId = id;
      created.push(id);
    }
  }
  return created;
}

/** Deletes footprints (draft project), detaching them from their stands first. */
export function applyDelete(project: Project, footprintIds: string[], newStandId: () => string): void {
  applyDetach(project, footprintIds, newStandId);
  const del = new Set(footprintIds);
  project.footprints = project.footprints.filter((f) => !del.has(f.id));
}

// ---------------------------------------------------------------------------------------------
// Integrity and suggestions

export interface StandIntegrity {
  connected: boolean;
  rightAngled: boolean;
}

export function standIntegrity(project: Project, stand: Stand): StandIntegrity {
  const shapes = standShapes(project, stand);
  const ref = shapes.find((s) => s.id === stand.referenceFootprintId) ?? shapes[0];
  return {
    connected: shapes.length <= 1 || touchComponents(shapes).length === 1,
    rightAngled: !ref || shapes.every((s) => isRightAngled(s.placement.rotation, ref.placement.rotation, RIGHT_ANGLE_EPS)),
  };
}

export interface AttachSuggestion {
  standId: string;
  /** Rotation that makes the tent right-angled to the stand; 0 if it already is. */
  rotationDelta: number;
}

/**
 * Suggestion after placing or moving a loose tent: it touches an existing stand and could join it.
 * Returns the touching stand with the largest shared contact (first found on ties), or null.
 */
export function suggestAttach(project: Project, footprintId: string): AttachSuggestion | null {
  const fp = project.footprints.find((f) => f.id === footprintId);
  if (!fp || !isStandKind(fp.kind) || isZoneKind(fp.kind) || fp.standId) return null;
  const index = projectShapeIndex(project);
  const shape = index.byId.get(fp.id);
  if (!shape) return null;
  const fpsById = byId(project.footprints);
  for (const n of index.search(shape.bbox, TOLERANCES.touchDistance)) {
    const standId = fpsById.get(n.id)?.standId;
    if (!standId || n.id === fp.id) continue;
    if (polygonDistance(shapePolygon(shape), shapePolygon(n)) > TOLERANCES.touchDistance) continue;
    const stand = project.stands.find((s) => s.id === standId);
    if (!stand || stand.kind !== standKindOf(fp.kind)) continue;
    const ref = index.byId.get(stand.referenceFootprintId) ?? n;
    const delta = angleDiffMod90(ref.placement.rotation, shape.placement.rotation);
    return { standId, rotationDelta: Math.abs(delta) <= RIGHT_ANGLE_EPS ? 0 : delta };
  }
  return null;
}

/**
 * Placement for "rotate and add": the tent turned onto the stand's angle around its centre and
 * snapped back against the stand (generous radius, the rotation may open a small gap).
 */
export function alignToStand(project: Project, footprintId: string, standId: string, rotationDelta: number): Placement | null {
  const index = projectShapeIndex(project);
  const shape = index.byId.get(footprintId);
  const stand = project.stands.find((s) => s.id === standId);
  if (!shape || !stand) return null;
  const rotated = transformShapes([shape], shape.placement.center, rotationDelta, [0, 0]);
  const neighbours = new ShapeIndex(standShapes(project, stand));
  const radius = Math.max(1, shape.width, shape.depth) / 2;
  return snapShapes({ moving: rotated, index: neighbours, radius }).shapes[0]!.placement;
}

/** True if any of the footprints belongs to a stand with position lock. */
export function hasLockedPosition(project: Project, footprintIds: Iterable<string>): boolean {
  const locked = new Set(project.stands.filter((s) => s.locked).map((s) => s.id));
  if (locked.size === 0) return false;
  const ids = new Set(footprintIds);
  return project.footprints.some((f) => ids.has(f.id) && !!f.standId && locked.has(f.standId));
}
