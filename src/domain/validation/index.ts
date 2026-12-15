import { overlaps } from '../geometry/polygons';
import { projectShapeIndex, shapePolygon } from '../footprints/shapes';
import { standIntegrity } from '../stands/grouping';
import type { Project } from '../types';

export type IssueLevel = 'error' | 'warning' | 'info';

export type IssueCode = 'overlap' | 'stand-disconnected' | 'stand-not-right-angled' | 'stand-unnamed';

export interface Issue {
  /** Stable key for lists. */
  key: string;
  code: IssueCode;
  level: IssueLevel;
  /** Footprints the issue is about (for highlighting and zooming). */
  footprintIds: string[];
  standId?: string;
}

const LEVEL: Record<IssueCode, IssueLevel> = {
  overlap: 'warning',
  'stand-disconnected': 'error',
  'stand-not-right-angled': 'error',
  'stand-unnamed': 'info',
};

const overlapCache = new WeakMap<object, [string, string][]>();

/** Pairs of footprints whose intersection exceeds the overlap tolerance. Cached per shape index. */
export function overlapPairs(project: Project): [string, string][] {
  const index = projectShapeIndex(project);
  const hit = overlapCache.get(index);
  if (hit) return hit;
  const pairs: [string, string][] = [];
  for (const s of index.all()) {
    for (const n of index.search(s.bbox)) {
      if (n.id <= s.id) continue;
      if (overlaps(shapePolygon(s), shapePolygon(n))) pairs.push([s.id, n.id]);
    }
  }
  overlapCache.set(index, pairs);
  return pairs;
}

/** Ids of all footprints involved in an overlap. */
export function overlappingIds(project: Project): Set<string> {
  return new Set(overlapPairs(project).flat());
}

/** All rule checks of stage 2, sorted by severity. */
export function validateProject(project: Project): Issue[] {
  const issues: Issue[] = [];
  for (const [a, b] of overlapPairs(project)) {
    issues.push({ key: `overlap:${a}:${b}`, code: 'overlap', level: LEVEL.overlap, footprintIds: [a, b] });
  }
  for (const stand of project.stands) {
    const { connected, rightAngled } = standIntegrity(project, stand);
    const base = { footprintIds: stand.footprintIds, standId: stand.id };
    if (!connected) {
      issues.push({ key: `disconnected:${stand.id}`, code: 'stand-disconnected', level: LEVEL['stand-disconnected'], ...base });
    }
    if (!rightAngled) {
      issues.push({ key: `angle:${stand.id}`, code: 'stand-not-right-angled', level: LEVEL['stand-not-right-angled'], ...base });
    }
    if (!stand.name?.trim()) {
      issues.push({ key: `unnamed:${stand.id}`, code: 'stand-unnamed', level: LEVEL['stand-unnamed'], ...base });
    }
  }
  const rank: Record<IssueLevel, number> = { error: 0, warning: 1, info: 2 };
  return issues.sort((x, y) => rank[x.level] - rank[y.level]);
}
