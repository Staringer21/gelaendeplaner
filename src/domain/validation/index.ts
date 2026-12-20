import { fenceGaps } from '../fences/chains';
import { fenceCrossings } from '../fences/crossings';
import { overlaps } from '../geometry/polygons';
import { projectShapeIndex, shapePolygon } from '../footprints/shapes';
import { distributorUtilization, needsAdapter, networkIndex, outletLoads, reachesSource } from '../network/graph';
import { consumerOwnerId } from '../network/editing';
import { standIntegrity } from '../stands/grouping';
import { ITEMS } from '../config';
import { itemAllowedIn, itemEntryOf } from '../items/catalog';
import { fromStand, standFrame, standItems, sticksOut, tentBoxes } from '../items/frame';
import { boxOverlap } from '../items/snapping';
import type { Project, Vec2 } from '../types';
import { SAFETY_LEVEL, safetyIssues, type SafetyIssueCode } from './safety';

export type IssueLevel = 'error' | 'warning' | 'info';

export type IssueCode =
  | 'overlap'
  | 'stand-disconnected'
  | 'stand-not-right-angled'
  | 'stand-unnamed'
  | 'stage-no-power'
  | 'fence-gap'
  | 'fence-crossing'
  | 'consumer-unconnected'
  | 'consumer-no-demand'
  | 'outlet-overload'
  | 'distributor-overload'
  | 'adapter'
  | 'item-outside'
  | 'item-overlap'
  | 'item-wrong-place'
  | SafetyIssueCode;

export interface Issue {
  /** Stable key for lists. */
  key: string;
  code: IssueCode;
  level: IssueLevel;
  /** Footprints the issue is about (for highlighting and zooming). */
  footprintIds: string[];
  standId?: string;
  /** Fence runs the issue is about. */
  fenceRunIds?: string[];
  /** Network nodes and cables the issue is about. */
  nodeIds?: string[];
  segmentIds?: string[];
  /** Items in the stand editor the issue is about (`standId` names the stand). */
  itemIds?: string[];
  /** Safety objects (routes, exits, areas, symbols) the issue is about. */
  safetyIds?: string[];
  /** Points to zoom to, for issues that are not about footprints. */
  points?: Vec2[];
  /** Measured value shown in the text, e.g. the gap in metres. */
  value?: number;
}

const LEVEL: Record<IssueCode, IssueLevel> = {
  overlap: 'warning',
  'stand-disconnected': 'error',
  'stand-not-right-angled': 'error',
  'stand-unnamed': 'warning',
  'stage-no-power': 'error',
  'fence-gap': 'info',
  'fence-crossing': 'error',
  'consumer-unconnected': 'warning',
  'consumer-no-demand': 'warning',
  'outlet-overload': 'error',
  'distributor-overload': 'error',
  adapter: 'info',
  'item-outside': 'warning',
  'item-overlap': 'warning',
  'item-wrong-place': 'warning',
  ...SAFETY_LEVEL,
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

/** Ids of all footprints involved in an overlap with another footprint or a fence. */
export function overlappingIds(project: Project): Set<string> {
  return new Set([...overlapPairs(project).flat(), ...fenceCrossings(project).map(([fp]) => fp)]);
}

/** All rule checks, sorted by severity. */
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
  for (const [fp, run] of fenceCrossings(project)) {
    issues.push({
      key: `fence-crossing:${fp}:${run}`,
      code: 'fence-crossing',
      level: LEVEL['fence-crossing'],
      footprintIds: [fp],
      fenceRunIds: [run],
    });
  }
  for (const j of fenceGaps(project)) {
    issues.push({
      key: `fence-gap:${j.prevId}:${j.nextId}`,
      code: 'fence-gap',
      level: LEVEL['fence-gap'],
      footprintIds: [],
      fenceRunIds: [j.prevId, j.nextId],
      points: [j.point, j.gapTo],
      value: j.gap,
    });
  }
  issues.push(...stageIssues(project));
  issues.push(...networkIssues(project));
  issues.push(...itemIssues(project));
  issues.push(...safetyIssues(project));
  const rank: Record<IssueLevel, number> = { error: 0, warning: 1, info: 2 };
  return issues.sort((x, y) => rank[x.level] - rank[y.level]);
}

/**
 * Every stage (a stage stand, or a loose stage area) needs at least one switched-on power
 * consumer of its own that is connected to a source.
 */
export function stageIssues(project: Project): Issue[] {
  const ix = networkIndex(project);
  const powered = new Set<string>();
  for (const n of project.nodes) {
    if (n.type !== 'consumer' || n.medium !== 'power' || n.off || !reachesSource(ix, n.id)) continue;
    const owner = consumerOwnerId(project, n);
    if (owner) powered.add(owner);
  }
  const issues: Issue[] = [];
  const add = (ownerId: string, footprintIds: string[], standId?: string) => {
    if (powered.has(ownerId)) return;
    issues.push({
      key: `stage-no-power:${ownerId}`,
      code: 'stage-no-power',
      level: LEVEL['stage-no-power'],
      footprintIds,
      ...(standId ? { standId } : {}),
    });
  };
  for (const s of project.stands) if (s.kind === 'stage') add(s.id, s.footprintIds, s.id);
  for (const f of project.footprints) if (f.kind === 'stage' && !f.standId) add(f.id, [f.id]);
  return issues;
}

/** Power network rules: unconnected consumers, missing demand, overloads, adapters. */
function networkIssues(project: Project): Issue[] {
  const ix = networkIndex(project);
  const issues: Issue[] = [];
  const at = (id: string) => {
    const p = ix.positions.get(id);
    return p ? [p] : [];
  };
  const base = (code: IssueCode, key: string, nodeIds: string[], extra: Partial<Issue> = {}): Issue => ({
    key,
    code,
    level: LEVEL[code],
    footprintIds: [],
    nodeIds,
    points: nodeIds.flatMap(at),
    ...extra,
  });
  for (const n of project.nodes) {
    if (n.type === 'consumer') {
      if (n.off) continue;
      if (!reachesSource(ix, n.id)) issues.push(base('consumer-unconnected', `unconnected:${n.id}`, [n.id]));
      if (n.medium === 'power' && !(n.demandKw && n.demandKw > 0)) issues.push(base('consumer-no-demand', `no-demand:${n.id}`, [n.id]));
      continue;
    }
    if (n.medium !== 'power') continue;
    for (const o of outletLoads(ix, n.id)) {
      if (o.utilization !== undefined && o.utilization > 1) {
        issues.push(
          base('outlet-overload', `outlet-overload:${n.id}:${o.outlet.id}`, [n.id], {
            ...(o.segment ? { segmentIds: [o.segment.id] } : {}),
            value: o.utilization,
          }),
        );
      }
    }
    const u = distributorUtilization(ix, n.id);
    if (u !== undefined && u > 1) issues.push(base('distributor-overload', `distributor-overload:${n.id}`, [n.id], { value: u }));
  }
  for (const s of project.segments) {
    if (needsAdapter(ix, s)) issues.push(base('adapter', `adapter:${s.id}`, [s.to.nodeId], { segmentIds: [s.id] }));
  }
  return issues;
}

/** Items sticking out of their stand's tents or zone, in the wrong kind of place, and overlapping items (free areas count as items). */
export function itemIssues(project: Project): Issue[] {
  const issues: Issue[] = [];
  if (project.items.length === 0) return issues;
  for (const stand of project.stands) {
    const frame = standFrame(project, stand.id);
    if (!frame) continue;
    const items = standItems(project, frame);
    if (items.length === 0) continue;
    const rooms = tentBoxes(project, frame);
    const base = (code: IssueCode, key: string, ids: string[]): Issue => ({
      key,
      code,
      level: LEVEL[code],
      footprintIds: [],
      standId: stand.id,
      itemIds: ids,
      points: items.filter((i) => ids.includes(i.item.id)).map((i) => fromStand(frame, i.center)),
    });
    for (const it of items) {
      if (sticksOut(it.box, rooms)) issues.push(base('item-outside', `item-outside:${it.item.id}`, [it.item.id]));
      if (!itemAllowedIn(itemEntryOf(project, it.item), stand.kind)) issues.push(base('item-wrong-place', `item-wrong-place:${it.item.id}`, [it.item.id]));
    }
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i]!;
        const b = items[j]!;
        if (a.clearance && b.clearance) continue;
        if (boxOverlap(a.box, b.box) > ITEMS.overlapArea) {
          issues.push(base('item-overlap', `item-overlap:${a.item.id}:${b.item.id}`, [a.item.id, b.item.id]));
        }
      }
    }
  }
  return issues;
}
