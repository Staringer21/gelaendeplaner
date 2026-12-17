import { chainOf, chainPoints } from '../domain/fences/chains';
import { projectShapeIndex } from '../domain/footprints/shapes';
import { networkIndex } from '../domain/network/graph';
import type { RowRef } from '../domain/reports/table';
import type { Project, Vec2 } from '../domain/types';
import { targetForFootprint, type Target } from '../store/selection';

/** Something in the plan a list row or search hit points to. */
export type PlanRef = RowRef;

/** Map target and points of a report row or search hit, for "Auf der Karte zeigen". */
export function locate(project: Project, ref: PlanRef): { target: Target; points: Vec2[] } | null {
  const shapes = projectShapeIndex(project);
  switch (ref.type) {
    case 'stand': {
      const stand = project.stands.find((s) => s.id === ref.id);
      if (!stand) return null;
      return { target: { type: 'stand', id: stand.id }, points: stand.footprintIds.flatMap((id) => shapes.byId.get(id)?.corners ?? []) };
    }
    case 'footprint':
      return { target: targetForFootprint(project, ref.id), points: shapes.byId.get(ref.id)?.corners ?? [] };
    case 'node': {
      const at = networkIndex(project).positions.get(ref.id);
      return { target: { type: 'node', id: ref.id }, points: at ? [at] : [] };
    }
    case 'segment':
      return { target: { type: 'segment', id: ref.id }, points: networkIndex(project).routes.get(ref.id) ?? [] };
    case 'fence': {
      const chain = chainOf(project, ref.id);
      return chain ? { target: { type: 'fence', id: chain.id }, points: chainPoints(project, chain) } : null;
    }
  }
}
