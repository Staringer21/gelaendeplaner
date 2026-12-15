import { TOLERANCES } from '../config';
import { distance } from '../geometry/vec';
import type { FenceRun, FenceSide, Project, Vec2 } from '../types';
import { runEnd } from './geometry';

/** A fence chain ("Zaunzug"): runs joined end to start, in drawing order. */
export interface FenceChain {
  /** Id of the first run; stable as long as the chain keeps its head. */
  id: string;
  runIds: string[];
  /** Ring: the last run's end joins the first run's start. */
  closed: boolean;
}

/** One end of a run. */
export interface FenceEndRef {
  runId: string;
  side: FenceSide;
}

export interface FreeEnd extends FenceEndRef {
  point: Vec2;
}

interface ChainIndex {
  byId: Map<string, FenceRun>;
  /** Run → run whose start joins its end. */
  next: Map<string, string>;
  /** Run → run whose end its start joins (only if that run exists). */
  prev: Map<string, string>;
  chains: FenceChain[];
  chainOfRun: Map<string, FenceChain>;
}

/**
 * Chains of the project, derived from `startJoinsFenceId` only (the side that owns a joint).
 * Not cached: editing functions change joins in place (also inside Immer drafts), and a few
 * hundred runs index in microseconds.
 */
export function fenceIndex(project: Pick<Project, 'fences'>): ChainIndex {
  const byId = new Map(project.fences.map((r) => [r.id, r]));
  const next = new Map<string, string>();
  const prev = new Map<string, string>();
  for (const r of project.fences) {
    const p = r.startJoinsFenceId;
    // A run can only be continued once; later claims are ignored.
    if (p && p !== r.id && byId.has(p) && !next.has(p)) {
      next.set(p, r.id);
      prev.set(r.id, p);
    }
  }
  const chains: FenceChain[] = [];
  const chainOfRun = new Map<string, FenceChain>();
  const visited = new Set<string>();
  const walk = (headId: string, ring: boolean) => {
    const runIds: string[] = [];
    let id: string | undefined = headId;
    while (id !== undefined && !visited.has(id)) {
      runIds.push(id);
      visited.add(id);
      id = next.get(id);
    }
    const chain: FenceChain = { id: headId, runIds, closed: ring };
    for (const r of runIds) chainOfRun.set(r, chain);
    chains.push(chain);
  };
  // Every run has at most one predecessor, so a walk from a head never enters a ring.
  for (const r of project.fences) if (!prev.has(r.id)) walk(r.id, false);
  // What is left are rings.
  for (const r of project.fences) if (!visited.has(r.id)) walk(r.id, true);

  return { byId, next, prev, chains, chainOfRun };
}

export const fenceChains = (project: Pick<Project, 'fences'>) => fenceIndex(project).chains;

export function chainOf(project: Pick<Project, 'fences'>, runId: string): FenceChain | undefined {
  return fenceIndex(project).chainOfRun.get(runId);
}

/** Runs of a chain, in order. */
export function chainRuns(project: Pick<Project, 'fences'>, chain: FenceChain): FenceRun[] {
  const { byId } = fenceIndex(project);
  return chain.runIds.map((id) => byId.get(id)!);
}

/** Start of the head and end of the tail of every open chain. */
export function freeEnds(project: Pick<Project, 'fences' | 'settings'>): FreeEnd[] {
  const L = project.settings.fenceElementLength;
  const { byId } = fenceIndex(project);
  const ends: FreeEnd[] = [];
  for (const c of fenceChains(project)) {
    if (c.closed) continue;
    const head = byId.get(c.runIds[0]!)!;
    const tail = byId.get(c.runIds[c.runIds.length - 1]!)!;
    ends.push({ runId: head.id, side: 'start', point: head.start });
    ends.push({ runId: tail.id, side: 'end', point: runEnd(tail, L) });
  }
  return ends;
}

/** The free end closest to `point` within `radius`, optionally skipping some runs' chains. */
export function nearestFreeEnd(
  project: Pick<Project, 'fences' | 'settings'>,
  point: Vec2,
  radius: number,
  accept: (e: FreeEnd) => boolean = () => true,
): FreeEnd | null {
  let best: FreeEnd | null = null;
  let bestDist = radius;
  for (const e of freeEnds(project)) {
    const d = distance(e.point, point);
    if (d <= bestDist && accept(e)) {
      best = e;
      bestDist = d;
    }
  }
  return best;
}

/** A joint between two runs: the end of `prevId` and the start of `nextId`. */
export interface FenceJoint {
  prevId: string;
  nextId: string;
  /** Where the joint is drawn: the end of the previous run. */
  point: Vec2;
  /** Distance between the two run ends; > 0 where whole elements cannot close the fence exactly. */
  gap: number;
  gapTo: Vec2;
}

/** All joints of the project, including ring closures. */
export function fenceJoints(project: Pick<Project, 'fences' | 'settings'>): FenceJoint[] {
  const L = project.settings.fenceElementLength;
  const { byId, prev } = fenceIndex(project);
  const joints: FenceJoint[] = [];
  for (const [nextId, prevId] of prev) {
    const a = byId.get(prevId)!;
    const b = byId.get(nextId)!;
    const point = runEnd(a, L);
    joints.push({ prevId, nextId, point, gap: distance(point, b.start), gapTo: b.start });
  }
  return joints;
}

/** Joints whose ends are visibly apart. */
export const fenceGaps = (project: Pick<Project, 'fences' | 'settings'>) =>
  fenceJoints(project).filter((j) => j.gap > TOLERANCES.touchDistance);

/** All boundary points of a chain, for zooming and bounding boxes. */
export function chainPoints(project: Pick<Project, 'fences' | 'settings'>, chain: FenceChain): Vec2[] {
  const L = project.settings.fenceElementLength;
  return chainRuns(project, chain).flatMap((r) => [r.start, runEnd(r, L)]);
}

