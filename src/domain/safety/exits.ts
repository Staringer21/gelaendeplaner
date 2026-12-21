import { SAFETY } from '../config';
import { closestOnSegment, elementPitch, elementSegments, runEnd, unit } from '../fences/geometry';
import { degToRad } from '../geometry/vec';
import { planExtent } from '../planExtent';
import type { CorridorExit, FenceExit, FenceRun, Project, SafetyExit, Vec2 } from '../types';

/**
 * Notausgänge (schema 8): a corridor (band with a width, exit sign at the start, arrow at the end)
 * or one or two opened elements of a fence. Both count for the width proof.
 */

const STEP = degToRad(SAFETY.arrowStepDeg);

/** Rounds an angle to the arrow raster (45°) and into [0, 2π). */
export function snapArrow(angle: number): number {
  const a = Math.round(angle / STEP) * STEP;
  const full = 2 * Math.PI;
  const r = ((a % full) + full) % full;
  return Math.abs(r - full) < 1e-9 ? 0 : r;
}

/** Arrow of a new corridor: the direction of its last section, on the 45° raster. */
export function defaultArrow(points: readonly Vec2[]): number {
  const a = points.at(-2);
  const b = points.at(-1);
  if (!a || !b) return 0;
  return snapArrow(Math.atan2(b[1] - a[1], b[0] - a[0]));
}

/** Where an exit is drawn and how wide it is. */
export interface ExitGeometry {
  /** Corridor axis, or the two ends of the fence opening. */
  path: Vec2[];
  /** Clear width (m): the corridor's width or the length of the opened elements. */
  width: number;
  /**
   * Where the Notausgang sign (running figure and door) stands: the start of the corridor, the
   * middle of the fence opening (drawn a little outside the fence).
   */
  sign: Vec2;
  /** Where the direction sign (arrow only) stands: the end of the corridor; none at a fence. */
  arrowAt: Vec2 | null;
  /** Escape direction (radians, counter-clockwise from east): the arrow, and where the figure runs. */
  arrow: number;
  corridor: boolean;
}

/** Ends of the opened elements of a fence exit, or null if the run or the elements are gone. */
export function fenceOpening(project: Pick<Project, 'fences' | 'settings'>, e: FenceExit): { from: Vec2; to: Vec2; run: FenceRun } | null {
  const run = project.fences.find((r) => r.id === e.runId);
  if (!run || e.elementIndex < 0 || e.elementIndex + e.count > run.count) return null;
  const segs = elementSegments(run, project.settings.fenceElementLength);
  return { from: segs[e.elementIndex]![0], to: segs[e.elementIndex + e.count - 1]![1], run };
}

export function exitGeometry(project: Pick<Project, 'fences' | 'settings'>, e: SafetyExit): ExitGeometry | null {
  if (e.form === 'corridor') {
    if (e.points.length === 0) return null;
    return { path: e.points, width: e.width, sign: e.points[0]!, arrowAt: e.points.length > 1 ? e.points.at(-1)! : null, arrow: e.arrow, corridor: true };
  }
  const o = fenceOpening(project, e);
  if (!o) return null;
  const mid: Vec2 = [(o.from[0] + o.to[0]) / 2, (o.from[1] + o.to[1]) / 2];
  return {
    path: [o.from, o.to],
    width: e.count * project.settings.fenceElementLength,
    sign: mid,
    arrowAt: null,
    arrow: o.run.direction + (e.side * Math.PI) / 2,
    corridor: false,
  };
}

/** Clear width of an exit (0 if a fence exit lost its fence). */
export const exitWidth = (project: Pick<Project, 'fences' | 'settings'>, e: SafetyExit) => exitGeometry(project, e)?.width ?? 0;

// ---------------------------------------------------------------------------------------------
// Fence exits

/** A fence element under the pointer and the side away from the middle of the plan. */
export interface ElementHit {
  runId: string;
  elementIndex: number;
  side: 1 | -1;
}

/** The fence element within `radius` metres of `at`, with the outward side, or null. */
export function fenceElementAt(project: Project, at: Vec2, radius: number): ElementHit | null {
  const L = project.settings.fenceElementLength;
  let best: { run: FenceRun; index: number; dist: number } | null = null;
  for (const run of project.fences) {
    const c = closestOnSegment(at, run.start, runEnd(run, L));
    if (c.dist > radius || (best && c.dist >= best.dist)) continue;
    const along = c.t * Math.hypot(runEnd(run, L)[0] - run.start[0], runEnd(run, L)[1] - run.start[1]);
    const index = Math.min(run.count - 1, Math.max(0, Math.floor(along / elementPitch(L))));
    best = { run, index, dist: c.dist };
  }
  if (!best) return null;
  return { runId: best.run.id, elementIndex: best.index, side: outwardSide(project, best.run, best.index) };
}

/** The side of an element that faces away from the middle of the plan (escape goes outwards). */
export function outwardSide(project: Project, run: FenceRun, elementIndex: number): 1 | -1 {
  const [x0, y0, x1, y1] = planExtent(project, 0);
  const seg = elementSegments(run, project.settings.fenceElementLength)[elementIndex] ?? [run.start, run.start];
  const mid: Vec2 = [(seg[0][0] + seg[1][0]) / 2, (seg[0][1] + seg[1][1]) / 2];
  const away: Vec2 = [mid[0] - (x0 + x1) / 2, mid[1] - (y0 + y1) / 2];
  const left = unit(run.direction + Math.PI / 2);
  return left[0] * away[0] + left[1] * away[1] >= 0 ? 1 : -1;
}

const fenceExits = (project: Pick<Project, 'safety'>) => project.safety.filter((o): o is FenceExit => o.type === 'exit' && o.form === 'fence');

/** The fence exit that opens this element, if any. */
export function fenceExitAt(project: Pick<Project, 'safety'>, runId: string, elementIndex: number): FenceExit | undefined {
  return fenceExits(project).find((e) => e.runId === runId && elementIndex >= e.elementIndex && elementIndex < e.elementIndex + e.count);
}

/**
 * What a click on a fence element does: nothing new if it is open already; joins a single-element
 * exit next to it (at most two elements per exit); otherwise opens a new exit.
 */
export type FenceExitPlan =
  | { type: 'existing'; id: string }
  | { type: 'extend'; id: string; elementIndex: number }
  | { type: 'new'; runId: string; elementIndex: number; side: 1 | -1 };

export function planFenceExit(project: Project, hit: ElementHit): FenceExitPlan {
  const own = fenceExitAt(project, hit.runId, hit.elementIndex);
  if (own) return { type: 'existing', id: own.id };
  for (const n of [hit.elementIndex - 1, hit.elementIndex + 1]) {
    const e = fenceExitAt(project, hit.runId, n);
    if (e && e.count === 1) return { type: 'extend', id: e.id, elementIndex: Math.min(e.elementIndex, hit.elementIndex) };
  }
  return { type: 'new', runId: hit.runId, elementIndex: hit.elementIndex, side: hit.side };
}

/**
 * Keeps fence exits on their physical elements after runs changed (`shift` moves the indices when a
 * run's start moved). Elements that fell off are dropped, and an exit without elements goes.
 */
export function shiftFenceExits(project: Project, runId: string, shift: number, count: number): void {
  project.safety = project.safety.filter((o) => {
    if (o.type !== 'exit' || o.form !== 'fence' || o.runId !== runId) return true;
    const kept = Array.from({ length: o.count }, (_, i) => o.elementIndex + i + shift).filter((i) => i >= 0 && i < count);
    if (kept.length === 0) return false;
    o.elementIndex = kept[0]!;
    o.count = kept.length as 1 | 2;
    return true;
  });
}

/** A reversed run: elements are numbered from the other end and left becomes right. */
export function reverseFenceExits(project: Project, runId: string, count: number): void {
  for (const o of fenceExits(project)) {
    if (o.runId !== runId) continue;
    o.elementIndex = count - o.elementIndex - o.count;
    o.side = o.side === 1 ? -1 : 1;
  }
}

/** Drops fence exits whose run or elements are gone (after deletes and other edits). */
export function pruneFenceExits(project: Project): void {
  if (!project.safety.some((o) => o.type === 'exit' && o.form === 'fence')) return;
  const runs = new Map(project.fences.map((r) => [r.id, r]));
  project.safety = project.safety.filter((o) => {
    if (o.type !== 'exit' || o.form !== 'fence') return true;
    const run = runs.get(o.runId);
    return !!run && o.elementIndex >= 0 && o.elementIndex + o.count <= run.count;
  });
}

// ---------------------------------------------------------------------------------------------
// Corridors crossing fences

/** Fence exits whose opening a corridor passes through (they are the same way out). */
export function corridorOpenings(project: Pick<Project, 'fences' | 'settings' | 'safety'>, c: CorridorExit): FenceExit[] {
  const out: FenceExit[] = [];
  for (const e of fenceExits(project)) {
    const o = fenceOpening(project, e);
    if (!o) continue;
    if (crossesWithin(c.points, o.from, o.to, SAFETY.exitOnFence)) out.push(e);
  }
  return out;
}

/** Whether a polyline crosses segment ab, allowing `slack` metres beyond its ends. */
function crossesWithin(points: readonly Vec2[], a: Vec2, b: Vec2, slack: number): boolean {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const A: Vec2 = [a[0] - u[0] * slack, a[1] - u[1] * slack];
  const B: Vec2 = [b[0] + u[0] * slack, b[1] + u[1] * slack];
  for (let i = 1; i < points.length; i++) if (segmentsCross(points[i - 1]!, points[i]!, A, B)) return true;
  return false;
}

function segmentsCross(p: Vec2, q: Vec2, a: Vec2, b: Vec2): boolean {
  const r: Vec2 = [q[0] - p[0], q[1] - p[1]];
  const s: Vec2 = [b[0] - a[0], b[1] - a[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return false;
  const t = ((a[0] - p[0]) * s[1] - (a[1] - p[1]) * s[0]) / den;
  const v = ((a[0] - p[0]) * r[1] - (a[1] - p[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && v >= 0 && v <= 1;
}
