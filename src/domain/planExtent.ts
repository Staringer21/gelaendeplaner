import { footPositions } from './fences/material';
import { projectShapeIndex } from './footprints/shapes';
import { bbox } from './geometry/vec';
import { networkIndex } from './network/graph';
import { safetyPoints } from './safety/geometry';
import type { Project, Vec2 } from './types';

export type Extent = [minX: number, minY: number, maxX: number, maxY: number];

/** Margin around everything in the plan (metres), e.g. for the overview map or offline tiles. */
export const PLAN_MARGIN = 10;

/**
 * Rectangle around everything in the plan (areas, networks, fences, safety objects) plus a margin. Without
 * content: 100 × 100 m around the project's start view.
 */
export function planExtent(project: Project, margin = PLAN_MARGIN): Extent {
  const points: Vec2[] = [];
  for (const shape of projectShapeIndex(project).byId.values()) points.push(...shape.corners);
  const net = networkIndex(project);
  points.push(...net.positions.values());
  for (const route of net.routes.values()) points.push(...route);
  points.push(...footPositions(project));
  for (const o of project.safety) points.push(...safetyPoints(project, o));
  if (points.length === 0) {
    const [cx, cy] = project.settings.homeView.center;
    return [cx - 50 - margin, cy - 50 - margin, cx + 50 + margin, cy + 50 + margin];
  }
  const [x0, y0, x1, y1] = bbox(points);
  return [x0 - margin, y0 - margin, x1 + margin, y1 + margin];
}
