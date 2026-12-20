import { reverseFenceExits, shiftFenceExits } from '../safety/exits';
import type { FenceRoller, FenceRun, FenceSide, Project, Vec2 } from '../types';
import { chainOf, fenceIndex, type FenceEndRef } from './chains';
import { runEnd, runTowards, transformRun } from './geometry';

/**
 * Geometry of a run: what fence edits change. `shift` tells how far the element numbers moved
 * (the start moved), so fence exits stay on their physical elements like the rollers do.
 */
export type RunGeometry = Pick<FenceRun, 'start' | 'direction' | 'count' | 'rollers'> & { shift?: number };

const flip = (side: FenceSide): FenceSide => (side === 'start' ? 'end' : 'start');

/**
 * Keeps rollers on the same physical elements after a run changed its count. `shift` moves the
 * element indices (used when the start of a run moved); rollers that fall off the run are dropped.
 */
export function adjustRollers(rollers: readonly FenceRoller[], shift: number, count: number): FenceRoller[] {
  return rollers
    .map((r) => ({ elementIndex: r.elementIndex + shift, side: r.side }))
    .filter((r) => r.elementIndex >= 0 && r.elementIndex < count);
}

// ---------------------------------------------------------------------------------------------
// Structural changes on a (draft) project

/**
 * Reverses the chain containing `runId` in place: every run starts at its old end, the order of
 * the runs and the joins flip, rollers stay on their elements. Needed when a fence is continued
 * from its first point, since chains always run from end to start.
 */
export function reverseChain(project: Project, runId: string): void {
  const chain = chainOf(project, runId);
  if (!chain) return;
  const L = project.settings.fenceElementLength;
  const members = new Set(chain.runIds);
  for (const run of project.fences) {
    if (!members.has(run.id)) continue;
    const end = runEnd(run, L);
    const prevId = run.startJoinsFenceId;
    const nextId = run.endJoinsFenceId;
    run.start = [end[0], end[1]];
    run.direction += Math.PI;
    run.rollers = run.rollers.map((r) => ({ elementIndex: run.count - 1 - r.elementIndex, side: flip(r.side) }));
    reverseFenceExits(project, run.id, run.count);
    if (nextId) run.startJoinsFenceId = nextId;
    else delete run.startJoinsFenceId;
    if (prevId) run.endJoinsFenceId = prevId;
    else delete run.endJoinsFenceId;
  }
}

export interface NewRun {
  id: string;
  start: Vec2;
  direction: number;
  count: number;
  /** Free fence end the run starts at (shared foot). */
  from?: FenceEndRef;
  /** Free fence end the run ends at: closes a ring or connects another fence. */
  to?: FenceEndRef;
}

const isFree = (project: Project, ref: FenceEndRef) => {
  const index = fenceIndex(project);
  if (!index.byId.has(ref.runId)) return false;
  const chain = index.chainOfRun.get(ref.runId)!;
  if (chain.closed) return false;
  return ref.side === 'start' ? !index.prev.has(ref.runId) : !index.next.has(ref.runId);
};

/**
 * Adds a run to a (draft) project. Starting at a chain's first point reverses that chain, so the
 * new run continues its end; ending at another chain's last point reverses that one.
 * Ends that are not free (anymore) are ignored.
 */
export function addRun(project: Project, run: NewRun): void {
  let from = run.from && isFree(project, run.from) ? { ...run.from } : undefined;
  let to = run.to && isFree(project, run.to) ? { ...run.to } : undefined;

  if (from?.side === 'start') {
    const reversed = new Set(chainOf(project, from.runId)!.runIds);
    reverseChain(project, from.runId);
    from = { runId: from.runId, side: 'end' };
    if (to && reversed.has(to.runId)) to = { runId: to.runId, side: flip(to.side) };
  }
  if (to?.side === 'end') {
    // Only another chain can offer a free end here; the own chain's end is where we start.
    if (from && chainOf(project, to.runId)?.id === chainOf(project, from.runId)?.id) to = undefined;
    else if (to) {
      reverseChain(project, to.runId);
      to = { runId: to.runId, side: 'start' };
    }
  }

  const created: FenceRun = {
    id: run.id,
    start: [run.start[0], run.start[1]],
    direction: run.direction,
    count: run.count,
    rollers: [],
  };
  if (from) {
    created.startJoinsFenceId = from.runId;
    const prev = project.fences.find((r) => r.id === from.runId)!;
    prev.endJoinsFenceId = run.id;
  }
  if (to) {
    created.endJoinsFenceId = to.runId;
    const next = project.fences.find((r) => r.id === to.runId)!;
    next.startJoinsFenceId = run.id;
  }
  project.fences.push(created);
}

/** Deletes runs; joins to them are separated, so the neighbours count their own feet again. */
export function deleteRuns(project: Project, ids: Iterable<string>): void {
  const gone = new Set(ids);
  project.fences = project.fences.filter((r) => !gone.has(r.id));
  for (const r of project.fences) {
    if (r.startJoinsFenceId && gone.has(r.startJoinsFenceId)) delete r.startJoinsFenceId;
    if (r.endJoinsFenceId && gone.has(r.endJoinsFenceId)) delete r.endJoinsFenceId;
  }
}

/** Writes new geometry to runs of a (draft) project; fence exits move with their elements. */
export function applyRunGeometry(project: Project, changes: ReadonlyMap<string, RunGeometry>): void {
  for (const r of project.fences) {
    const g = changes.get(r.id);
    if (!g) continue;
    r.start = [g.start[0], g.start[1]];
    r.direction = g.direction;
    r.count = g.count;
    r.rollers = adjustRollers(g.rollers, 0, g.count);
    shiftFenceExits(project, r.id, g.shift ?? 0, g.count);
  }
}

/** Außenbegrenzung on or off for runs (only these appear on the permit plans). */
export function setBoundary(project: Project, runIds: Iterable<string>, on: boolean): void {
  const ids = new Set(runIds);
  for (const r of project.fences) {
    if (!ids.has(r.id)) continue;
    if (on) r.boundary = true;
    else delete r.boundary;
  }
}

/**
 * Puts a wheel on one end of an element (replacing the element's previous one), or removes the
 * element's wheel with `side` null.
 */
export function setRoller(project: Project, runId: string, elementIndex: number, side: FenceSide | null): void {
  const run = project.fences.find((r) => r.id === runId);
  if (!run || elementIndex < 0 || elementIndex >= run.count) return;
  run.rollers = run.rollers.filter((r) => r.elementIndex !== elementIndex);
  if (side) {
    run.rollers.push({ elementIndex, side });
    run.rollers.sort((a, b) => a.elementIndex - b.elementIndex);
  }
}

/** Copies runs with new ids; joins inside the copied set are kept, others dropped. */
export function copyRuns(runs: readonly FenceRun[], newId: () => string, offset: Vec2): FenceRun[] {
  const ids = new Map(runs.map((r) => [r.id, newId()]));
  return runs.map((r) => {
    const copy: FenceRun = {
      id: ids.get(r.id)!,
      start: [r.start[0] + offset[0], r.start[1] + offset[1]],
      direction: r.direction,
      count: r.count,
      rollers: r.rollers.map((x) => ({ ...x })),
      ...(r.boundary ? { boundary: true } : {}),
    };
    const s = r.startJoinsFenceId && ids.get(r.startJoinsFenceId);
    const e = r.endJoinsFenceId && ids.get(r.endJoinsFenceId);
    if (s) copy.startJoinsFenceId = s;
    if (e) copy.endJoinsFenceId = e;
    return copy;
  });
}

// ---------------------------------------------------------------------------------------------
// Edits as new geometry (pure; used for the live preview and then committed)

const geometryOf = (r: FenceRun): RunGeometry => ({ start: r.start, direction: r.direction, count: r.count, rollers: r.rollers });

/**
 * Drags a free end of a run to `target`. The other end stays; direction and element count follow
 * the pointer, rounded to whole elements.
 */
export function dragFreeEnd(
  run: FenceRun,
  side: FenceSide,
  target: Vec2,
  elementLength: number,
  angleStep?: number,
): RunGeometry {
  if (side === 'end') {
    const t = runTowards(run.start, target, elementLength, angleStep);
    return { start: run.start, direction: t.direction, count: t.count, rollers: adjustRollers(run.rollers, 0, t.count) };
  }
  const end = runEnd(run, elementLength);
  const t = runTowards(end, target, elementLength, angleStep);
  // Elements are numbered from the start, which moved: keep rollers on their elements near the end.
  return {
    start: t.end,
    direction: t.direction + Math.PI,
    count: t.count,
    rollers: adjustRollers(run.rollers, t.count - run.count, t.count),
    shift: t.count - run.count,
  };
}

/**
 * Drags the kink between `prev` (its end) and `next` (its start) to `target`. `prev` keeps its
 * start; `next` starts at prev's new end and keeps aiming at its old end. Both round to whole
 * elements, so next's far end may move by up to half an element.
 */
export function dragKink(
  prev: FenceRun,
  next: FenceRun,
  target: Vec2,
  elementLength: number,
  angleStep?: number,
): Map<string, RunGeometry> {
  const a = runTowards(prev.start, target, elementLength, angleStep);
  const nextEnd = runEnd(next, elementLength);
  const b = runTowards(a.end, nextEnd, elementLength);
  return new Map([
    [prev.id, { start: prev.start, direction: a.direction, count: a.count, rollers: adjustRollers(prev.rollers, 0, a.count) }],
    [
      next.id,
      { start: a.end, direction: b.direction, count: b.count, rollers: adjustRollers(next.rollers, b.count - next.count, b.count), shift: b.count - next.count },
    ],
  ]);
}

/** Rotates runs around `pivot` and moves them by `offset`. */
export function transformRuns(runs: readonly FenceRun[], pivot: Vec2, angle: number, offset: Vec2): Map<string, RunGeometry> {
  return new Map(runs.map((r) => [r.id, { ...geometryOf(r), ...transformRun(r, pivot, angle, offset) }]));
}

/** Runs with pending geometry changes applied, for previews. */
export function withGeometry(runs: readonly FenceRun[], changes: ReadonlyMap<string, RunGeometry>): FenceRun[] {
  return runs.map((r) => {
    const g = changes.get(r.id);
    if (!g) return r;
    const { shift: _shift, ...geometry } = g;
    void _shift;
    return { ...r, ...geometry };
  });
}
