import { SAFETY, TOLERANCES } from '../config';
import { runEnd } from '../fences/geometry';
import { projectShapeIndex, shapePolygon } from '../footprints/shapes';
import { distance } from '../geometry/vec';
import { networkIndex } from '../network/graph';
import { symbolPosition } from '../safety/attach';
import { EXTINGUISHERS, FIRE_SOURCES } from '../safety/catalog';
import { personCount, widthProof } from '../safety/capacity';
import { corridorOpenings, exitGeometry, fenceOpening } from '../safety/exits';
import { areaGeometry, corridorBandGeometry, overlapArea, polylineCrossings, safetyAnchor } from '../safety/geometry';
import type { CorridorExit, Project, SafetyArea, SafetyExit, SafetySymbol, Vec2 } from '../types';
import type { Issue, IssueCode, IssueLevel } from './index';

/** Rules for emergency exits, keep-clear areas and fire safety (stage 12 and its follow-up). */

export type SafetyIssueCode =
  | 'exit-narrow'
  | 'exit-blocked'
  | 'exit-fence'
  | 'area-blocked'
  | 'exits-few'
  | 'exit-capacity'
  | 'cable-exit'
  | 'fire-no-extinguisher';

export const SAFETY_LEVEL: Record<SafetyIssueCode, IssueLevel> = {
  'exit-narrow': 'error',
  'exit-blocked': 'error',
  'exit-fence': 'error',
  'area-blocked': 'warning',
  'exits-few': 'warning',
  'exit-capacity': 'error',
  'cable-exit': 'warning',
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
  const exits = project.safety.filter((o): o is SafetyExit => o.type === 'exit');
  const corridors = exits.filter((o): o is CorridorExit => o.form === 'corridor' && o.points.length > 1);
  const areas = project.safety.filter((o): o is SafetyArea => o.type === 'area' && o.kind === 'freihalte' && o.points.length >= 3);
  const symbols = project.safety.filter((o): o is SafetySymbol => o.type === 'symbol');
  const shapes = projectShapeIndex(project);
  const L = project.settings.fenceElementLength;

  for (const e of exits) {
    const g = exitGeometry(project, e);
    if (g && g.width < SAFETY.minWidth - 1e-9) {
      issues.push(issue('exit-narrow', `exit-narrow:${e.id}`, { safetyIds: [e.id], points: [g.sign], value: g.width }));
    }
  }

  for (const c of corridors) {
    // Areas (tents, stages, pitches) standing in the corridor.
    const band = corridorBandGeometry(c);
    const env = band.getEnvelopeInternal();
    for (const s of shapes.search([env.getMinX(), env.getMinY(), env.getMaxX(), env.getMaxY()])) {
      if (overlapArea(shapePolygon(s), band) > TOLERANCES.overlapArea) {
        issues.push(issue('exit-blocked', `exit-blocked:${c.id}:${s.id}`, { footprintIds: [s.id], safetyIds: [c.id] }));
      }
    }
    // Fences across the corridor need a fence exit where they cross.
    const openings = corridorOpenings(project, c)
      .map((f) => fenceOpening(project, f))
      .filter((o): o is NonNullable<typeof o> => !!o);
    for (const run of project.fences) {
      for (const x of polylineCrossings(c.points, [run.start, runEnd(run, L)])) {
        const open = openings.some((o) => o.run.id === run.id && withinOpening(x, o.from, o.to));
        if (!open) {
          issues.push(
            issue('exit-fence', `exit-fence:${c.id}:${run.id}:${x[0].toFixed(1)}:${x[1].toFixed(1)}`, {
              safetyIds: [c.id],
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

  // Exits and their width: as soon as the plan deals with escape (exits or visitors).
  const persons = personCount(project);
  if (exits.length > 0 || persons.visitors !== undefined) {
    const proof = widthProof(project);
    const points = exits.flatMap((e) => {
      const g = exitGeometry(project, e);
      return g ? [g.sign] : [];
    });
    if (!proof.enoughExits) {
      issues.push(issue('exits-few', 'exits-few', { safetyIds: exits.map((e) => e.id), points, value: proof.rows.length }));
    }
    if (exits.length > 0 && !proof.enoughCapacity) {
      issues.push(issue('exit-capacity', 'exit-capacity', { safetyIds: exits.map((e) => e.id), points, value: proof.persons - proof.capacity }));
    }
  }

  // Cables and hoses across exit corridors need a cable bridge.
  if (corridors.length > 0) {
    const ix = networkIndex(project);
    const bridges = symbols
      .filter((s) => s.kind === 'cableBridge')
      .map((s) => symbolPosition(project, s))
      .filter((p): p is Vec2 => !!p);
    for (const [segId, cable] of ix.routes) {
      if (cable.length < 2) continue;
      for (const c of corridors) {
        const open = polylineCrossings(cable, c.points).filter((x) => !bridges.some((b) => distance(b, x) <= SAFETY.cableBridgeRadius));
        if (open.length > 0) {
          issues.push(issue('cable-exit', `cable-exit:${segId}:${c.id}`, { segmentIds: [segId], safetyIds: [c.id], points: open }));
        }
      }
    }
  }

  // Fireplaces and gas bottles need an extinguisher nearby.
  const extinguishers = symbols
    .filter((s) => EXTINGUISHERS.has(s.kind))
    .map((s) => symbolPosition(project, s))
    .filter((p): p is Vec2 => !!p);
  for (const s of symbols) {
    if (!FIRE_SOURCES.has(s.kind)) continue;
    const at = symbolPosition(project, s);
    if (at && !extinguishers.some((p) => distance(p, at) <= SAFETY.extinguisherRadius)) {
      issues.push(issue('fire-no-extinguisher', `fire-no-extinguisher:${s.id}`, { safetyIds: [s.id], points: [at] }));
    }
  }
  return issues;
}

/** Whether a crossing point lies in the opening from–to (with a little slack at its ends). */
function withinOpening(x: Vec2, from: Vec2, to: Vec2): boolean {
  const len = distance(from, to);
  return distance(x, from) <= len + SAFETY.exitOnFence && distance(x, to) <= len + SAFETY.exitOnFence;
}

/** Points to show for an issue about safety objects (their anchors if the issue has none). */
export function safetyIssuePoints(project: Project, issue: Issue): Vec2[] {
  if (issue.points?.length) return issue.points;
  return project.safety
    .filter((o) => issue.safetyIds?.includes(o.id))
    .map((o) => safetyAnchor(project, o))
    .filter((p): p is Vec2 => !!p);
}
