import { localToWorld, worldToLocal } from '../geometry/rect';
import { closestOnSegment } from '../fences/geometry';
import { containsPoint, projectShapeIndex } from '../footprints/shapes';
import type { Footprint, Project, SafetySymbol, SafetySymbolKind, SymbolAttachment, Vec2 } from '../types';
import { EXTINGUISHERS } from './catalog';

/**
 * Extinguishers snapped to stands, stages, food trucks (pitches) and WC areas (schema 8). An
 * attached sign stores its position in the footprint's frame: it moves, is copied and deleted with
 * the footprint and counts for the stand in the material lists.
 */

/** Footprints an extinguisher can snap to: tents, stage areas, pitches and WC areas. */
export const canCarryExtinguisher = (f: Pick<Footprint, 'kind'>) => f.kind !== 'special';

export const isAttachable = (kind: SafetySymbolKind) => EXTINGUISHERS.has(kind);

/** World position of a sign; null if it is attached to a footprint that is gone. */
export function symbolPosition(project: Pick<Project, 'footprints'>, s: SafetySymbol): Vec2 | null {
  if (s.attached) {
    const fp = project.footprints.find((f) => f.id === s.attached!.footprintId);
    return fp ? localToWorld(fp.placement, s.attached.local) : null;
  }
  return s.position ?? null;
}

/**
 * Where an extinguisher placed at `at` snaps to: the nearest point on the outline of a footprint
 * that carries extinguishers, if the pointer is inside it or within `radius` metres of its outline.
 */
export function attachAt(project: Project, at: Vec2, radius: number): { attachment: SymbolAttachment; position: Vec2 } | null {
  const fps = new Map(project.footprints.map((f) => [f.id, f]));
  let best: { fp: Footprint; point: Vec2; dist: number } | null = null;
  for (const s of projectShapeIndex(project).search([at[0], at[1], at[0], at[1]], radius)) {
    const fp = fps.get(s.id);
    if (!fp || !canCarryExtinguisher(fp)) continue;
    const inside = containsPoint(s, at);
    for (let i = 0; i < s.corners.length; i++) {
      const c = closestOnSegment(at, s.corners[i]!, s.corners[(i + 1) % s.corners.length]!);
      // Inside a footprint its edges win over neighbours the pointer is only near.
      const dist = inside ? c.dist - radius : c.dist;
      if (!inside && c.dist > radius) continue;
      if (!best || dist < best.dist) best = { fp, point: c.point, dist };
    }
  }
  if (!best) return null;
  return { attachment: { footprintId: best.fp.id, local: worldToLocal(best.fp.placement, best.point) }, position: best.point };
}

/** Owner of an attached sign: the stand of its footprint, or the footprint itself. */
export function symbolOwnerId(project: Pick<Project, 'footprints'>, s: SafetySymbol): string | undefined {
  if (!s.attached) return undefined;
  const fp = project.footprints.find((f) => f.id === s.attached!.footprintId);
  return fp ? (fp.standId ?? fp.id) : undefined;
}

/** Drops signs attached to footprints that are gone (after deletes). */
export function pruneAttachedSymbols(project: Project): void {
  if (!project.safety.some((o) => o.type === 'symbol' && o.attached)) return;
  const ids = new Set(project.footprints.map((f) => f.id));
  project.safety = project.safety.filter((o) => o.type !== 'symbol' || !o.attached || ids.has(o.attached.footprintId));
}
