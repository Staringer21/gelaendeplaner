import { SAFETY, TOLERANCES } from '../config';
import { runEnd } from '../fences/geometry';
import { projectShapeIndex, shapePolygon } from '../footprints/shapes';
import { distance } from '../geometry/vec';
import { networkIndex } from '../network/graph';
import { EXTINGUISHERS, FIRE_SOURCES } from '../safety/catalog';
import { personCount, widthProof } from '../safety/capacity';
import { areaGeometry, overlapArea, polylineCrossings, routeBandGeometry, safetyAnchor } from '../safety/geometry';
import type { EscapeRoute, Project, SafetyArea, SafetyExit, SafetySymbol, Vec2 } from '../types';
import type { Issue, IssueCode, IssueLevel } from './index';

/** Rules for escape routes, exits and fire safety (stage 12). */

export type SafetyIssueCode =
  | 'route-narrow'
  | 'route-blocked'
  | 'route-fence'
  | 'area-blocked'
  | 'exit-narrow'
  | 'exits-few'
  | 'exit-capacity'
  | 'cable-route'
  | 'fire-no-extinguisher';

export const SAFETY_LEVEL: Record<SafetyIssueCode, IssueLevel> = {
  'route-narrow': 'error',
  'route-blocked': 'error',
  'route-fence': 'error',
  'area-blocked': 'warning',
  'exit-narrow': 'error',
  'exits-few': 'warning',
  'exit-capacity': 'error',
  'cable-route': 'warning',
  'fire-no-extinguisher': 'warning',
};

const issue = (code: SafetyIssueCode, key: string, extra: Partial<Issue>): Issue => ({
  key,
  code: code as IssueCode,
  level: SAFETY_LEVEL[code],
  footprintIds: [],
  ...extra,
});

export function safetyIssues(project: Project): Issue[] {
  const issues: Issue[] = [];
  const routes = project.safety.filter((o): o is EscapeRoute => o.type === 'route' && o.points.length > 1);
  const areas = project.safety.filter((o): o is SafetyArea => o.type === 'area' && o.kind === 'freihalte' && o.points.length >= 3);
  const exits = project.safety.filter((o): o is SafetyExit => o.type === 'exit');
  const symbols = project.safety.filter((o): o is SafetySymbol => o.type === 'symbol');
  const shapes = projectShapeIndex(project);

  for (const r of routes) {
    if (r.width < SAFETY.minWidth - 1e-9) {
      issues.push(issue('route-narrow', `route-narrow:${r.id}`, { safetyIds: [r.id], points: r.points, value: r.width }));
    }
    // Areas (tents, stages, pitches) standing in the route.
    const band = routeBandGeometry(r);
    const env = band.getEnvelopeInternal();
    for (const s of shapes.search([env.getMinX(), env.getMinY(), env.getMaxX(), env.getMaxY()])) {
      if (overlapArea(shapePolygon(s), band) > TOLERANCES.overlapArea) {
        issues.push(issue('route-blocked', `route-blocked:${r.id}:${s.id}`, { footprintIds: [s.id], safetyIds: [r.id] }));
      }
    }
    // Fences across the route need an exit (gate) where they cross.
    const L = project.settings.fenceElementLength;
    for (const run of project.fences) {
      for (const x of polylineCrossings(r.points, [run.start, runEnd(run, L)])) {
        const open = exits.some((e) => distance(e.position, x) <= e.width / 2 + SAFETY.exitOnFence);
        if (!open) {
          issues.push(
            issue('route-fence', `route-fence:${r.id}:${run.id}:${x[0].toFixed(1)}:${x[1].toFixed(1)}`, {
              safetyIds: [r.id],
              fenceRunIds: [run.id],
              points: [x],
            }),
          );
        }
      }
    }
  }

  for (const a of areas) {
    const g = areaGeometry(a);
    const env = g.getEnvelopeInternal();
    for (const s of shapes.search([env.getMinX(), env.getMinY(), env.getMaxX(), env.getMaxY()])) {
      if (overlapArea(shapePolygon(s), g) > TOLERANCES.overlapArea) {
        issues.push(issue('area-blocked', `area-blocked:${a.id}:${s.id}`, { footprintIds: [s.id], safetyIds: [a.id] }));
      }
    }
  }

  for (const e of exits) {
    if (e.width < SAFETY.minWidth - 1e-9) {
      issues.push(issue('exit-narrow', `exit-narrow:${e.id}`, { safetyIds: [e.id], points: [e.position], value: e.width }));
    }
  }

  // Exits and their width: as soon as the plan deals with escape (exits, routes or visitors).
  const persons = personCount(project);
  if (exits.length > 0 || routes.length > 0 || persons.visitors !== undefined) {
    const proof = widthProof(project);
    if (!proof.enoughExits) {
      issues.push(
        issue('exits-few', 'exits-few', { safetyIds: exits.map((e) => e.id), points: exits.map((e) => e.position), value: exits.length }),
      );
    }
    if (exits.length > 0 && !proof.enoughCapacity) {
      issues.push(
        issue('exit-capacity', 'exit-capacity', {
          safetyIds: exits.map((e) => e.id),
          points: exits.map((e) => e.position),
          value: proof.persons - proof.capacity,
        }),
      );
    }
  }

  // Cables and hoses across escape routes need a cable bridge.
  if (routes.length > 0) {
    const ix = networkIndex(project);
    const bridges = symbols.filter((s) => s.kind === 'cableBridge').map((s) => s.position);
    for (const [segId, cable] of ix.routes) {
      if (cable.length < 2) continue;
      for (const r of routes) {
        const open = polylineCrossings(cable, r.points).filter((x) => !bridges.some((b) => distance(b, x) <= SAFETY.cableBridgeRadius));
        if (open.length > 0) {
          issues.push(issue('cable-route', `cable-route:${segId}:${r.id}`, { segmentIds: [segId], safetyIds: [r.id], points: open }));
        }
      }
    }
  }

  // Fireplaces and gas bottles need an extinguisher nearby.
  const extinguishers = symbols.filter((s) => EXTINGUISHERS.has(s.kind)).map((s) => s.position);
  for (const s of symbols) {
    if (!FIRE_SOURCES.has(s.kind)) continue;
    if (!extinguishers.some((p) => distance(p, s.position) <= SAFETY.extinguisherRadius)) {
      issues.push(issue('fire-no-extinguisher', `fire-no-extinguisher:${s.id}`, { safetyIds: [s.id], points: [s.position] }));
    }
  }
  return issues;
}

/** Points to show for an issue about safety objects (their anchors if the issue has none). */
export function safetyIssuePoints(project: Project, issue: Issue): Vec2[] {
  if (issue.points?.length) return issue.points;
  return project.safety.filter((o) => issue.safetyIds?.includes(o.id)).map(safetyAnchor);
}
