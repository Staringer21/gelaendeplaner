import type { FenceRun, FenceSide, Project, Vec2 } from '../types';
import { footPoints, runLength } from './geometry';
import { chainRuns, fenceChains, fenceIndex, type FenceChain } from './chains';

export interface FenceMaterial {
  elements: number;
  /** Metres along the fence: (n − 1) · 3.55 m + 3.50 m per run. */
  length: number;
  /** Feet (a foot is the weighted base; "Fuß" and "Gewicht" are the same thing). */
  feet: number;
  clamps: number;
  rollers: number;
}

export const NO_MATERIAL: FenceMaterial = { elements: 0, length: 0, feet: 0, clamps: 0, rollers: 0 };

const hasRoller = (run: FenceRun, elementIndex: number, side: FenceSide) =>
  run.rollers.some((r) => r.elementIndex === elementIndex && r.side === side);

/** Valid rollers of a run: on an existing element, at most one per element. */
export function rollerCount(run: FenceRun): number {
  return new Set(run.rollers.filter((r) => r.elementIndex >= 0 && r.elementIndex < run.count).map((r) => r.elementIndex)).size;
}

/**
 * Feet and clamps at a joint of two element sides.
 * A movable side is never clamped; with wheels on both sides no foot is left (two-leaf gate).
 */
function joint(a: boolean, b: boolean): { feet: number; clamps: number } {
  return { feet: a && b ? 0 : 1, clamps: a || b ? 0 : 1 };
}

/**
 * Material of one run. `prev` is the run whose end its start joins: that joint is counted here,
 * once. `continued` tells whether another run's start joins this run's end (counted there).
 * A wheel at a free end replaces the foot.
 */
export function runMaterial(run: FenceRun, elementLength: number, prev?: FenceRun, continued = false): FenceMaterial {
  const n = run.count;
  let feet = 0;
  let clamps = 0;
  const add = (j: { feet: number; clamps: number }) => {
    feet += j.feet;
    clamps += j.clamps;
  };

  if (prev) add(joint(hasRoller(prev, prev.count - 1, 'end'), hasRoller(run, 0, 'start')));
  else feet += hasRoller(run, 0, 'start') ? 0 : 1;

  for (let i = 0; i < n - 1; i++) add(joint(hasRoller(run, i, 'end'), hasRoller(run, i + 1, 'start')));

  if (!continued) feet += hasRoller(run, n - 1, 'end') ? 0 : 1;

  return { elements: n, length: runLength(n, elementLength), feet, clamps, rollers: rollerCount(run) };
}

export function sumMaterial(list: FenceMaterial[]): FenceMaterial {
  return list.reduce(
    (s, m) => ({
      elements: s.elements + m.elements,
      length: s.length + m.length,
      feet: s.feet + m.feet,
      clamps: s.clamps + m.clamps,
      rollers: s.rollers + m.rollers,
    }),
    NO_MATERIAL,
  );
}

/** Material of a fence chain, joints between its runs included. */
export function chainMaterial(project: Pick<Project, 'fences' | 'settings'>, chain: FenceChain): FenceMaterial {
  const { byId, prev, next } = fenceIndex(project);
  const L = project.settings.fenceElementLength;
  return sumMaterial(
    chainRuns(project, chain).map((r) => {
      const p = prev.get(r.id);
      return runMaterial(r, L, p ? byId.get(p) : undefined, next.has(r.id));
    }),
  );
}

export interface ProjectFenceMaterial {
  total: FenceMaterial;
  chains: { chain: FenceChain; material: FenceMaterial }[];
}

/** Material of all fences, in total and per chain. */
export function fenceMaterial(project: Pick<Project, 'fences' | 'settings'>): ProjectFenceMaterial {
  const chains = fenceChains(project).map((chain) => ({ chain, material: chainMaterial(project, chain) }));
  return { total: sumMaterial(chains.map((c) => c.material)), chains };
}

/**
 * Positions of all feet, counted exactly like `runMaterial`: a shared joint once, no foot where
 * wheels replace it. Used for the GeoJSON export.
 */
export function footPositions(project: Pick<Project, 'fences' | 'settings'>): Vec2[] {
  const { byId, prev, next } = fenceIndex(project);
  const L = project.settings.fenceElementLength;
  const out: Vec2[] = [];
  for (const run of project.fences) {
    const points = footPoints(run, L);
    const p = prev.get(run.id);
    const before = p ? byId.get(p) : undefined;
    const startFoot = before
      ? joint(hasRoller(before, before.count - 1, 'end'), hasRoller(run, 0, 'start')).feet
      : hasRoller(run, 0, 'start')
        ? 0
        : 1;
    if (startFoot) out.push(points[0]!);
    for (let i = 0; i < run.count - 1; i++) {
      if (joint(hasRoller(run, i, 'end'), hasRoller(run, i + 1, 'start')).feet) out.push(points[i + 1]!);
    }
    if (!next.has(run.id) && !hasRoller(run, run.count - 1, 'end')) out.push(points.at(-1)!);
  }
  return out;
}
