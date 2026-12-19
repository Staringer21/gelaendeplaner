import { closestOnSegment, runEnd } from '../fences/geometry';
import { planExtent } from '../planExtent';
import type { Project, Vec2 } from '../types';

/**
 * Where a new exit goes: onto the nearest fence within `radius` metres (the fence opens there),
 * with the escape arrow across the fence pointing away from the middle of the plan. Away from
 * fences it stays at the pointer and points outwards as well.
 */
export function placeExit(project: Project, at: Vec2, radius: number): { position: Vec2; direction: number; onFence: boolean } {
  const L = project.settings.fenceElementLength;
  let best: { point: Vec2; dist: number; direction: number } | null = null;
  for (const run of project.fences) {
    const c = closestOnSegment(at, run.start, runEnd(run, L));
    if (c.dist <= radius && (!best || c.dist < best.dist)) best = { point: c.point, dist: c.dist, direction: run.direction };
  }
  const [x0, y0, x1, y1] = planExtent(project, 0);
  const centre: Vec2 = [(x0 + x1) / 2, (y0 + y1) / 2];
  const position = best?.point ?? at;
  const away: Vec2 = [position[0] - centre[0], position[1] - centre[1]];
  if (best) {
    const normal = best.direction + Math.PI / 2;
    const out = Math.cos(normal) * away[0] + Math.sin(normal) * away[1] >= 0;
    return { position, direction: out ? normal : normal + Math.PI, onFence: true };
  }
  const direction = Math.hypot(away[0], away[1]) > 1e-6 ? Math.atan2(away[1], away[0]) : -Math.PI / 2;
  return { position, direction, onFence: false };
}
