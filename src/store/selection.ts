import { create } from 'zustand';
import { chainOf, fenceIndex } from '../domain/fences/chains';
import { consumerOwnerId } from '../domain/network/editing';
import type { FenceSide, Project } from '../domain/types';
import { useProjectStore } from './projectStore';

/**
 * A selected object: a whole stand, a single footprint (also one inside a stand), a fence chain
 * (`id` is any run of it), a single fence element (`id` is its run), a network node, a cable or a
 * safety object (area, escape route, exit, sign, dimension, label).
 */
export type Target =
  | { type: 'stand'; id: string }
  | { type: 'footprint'; id: string }
  | { type: 'fence'; id: string }
  | { type: 'fenceElement'; id: string; index: number; side: FenceSide }
  | { type: 'node'; id: string }
  | { type: 'segment'; id: string }
  | { type: 'safety'; id: string };

export interface SelectionState {
  targets: Target[];
  /** "Mehrfachauswahl": every click adds to the selection, dragging on empty map draws a box. */
  multi: boolean;
  set: (targets: Target[]) => void;
  /** Adds the target, or removes it if it is already selected (Shift-click). */
  toggle: (target: Target) => void;
  clear: () => void;
  setMulti: (multi: boolean) => void;
}

export const sameTarget = (a: Target, b: Target) =>
  a.type === b.type && a.id === b.id && (a.type !== 'fenceElement' || (b.type === 'fenceElement' && a.index === b.index));

export const useSelection = create<SelectionState>()((set, get) => ({
  targets: [],
  multi: false,
  set: (targets) => set({ targets: dedupe(targets) }),
  toggle: (target) => {
    const has = get().targets.some((t) => sameTarget(t, target));
    set({ targets: has ? get().targets.filter((t) => !sameTarget(t, target)) : [...get().targets, target] });
  },
  clear: () => set({ targets: [] }),
  setMulti: (multi) => set({ multi }),
}));

function dedupe(targets: Target[]): Target[] {
  return targets.filter((t, i) => targets.findIndex((x) => sameTarget(x, t)) === i);
}

/** The target a click on footprint `id` selects: its stand, unless it is loose. */
export function targetForFootprint(project: Project, id: string): Target {
  const standId = project.footprints.find((f) => f.id === id)?.standId;
  return standId && project.stands.some((s) => s.id === standId) ? { type: 'stand', id: standId } : { type: 'footprint', id };
}

/** Ids of all fence runs whose chain is selected as a whole. */
export function selectedFenceRunIds(project: Project, targets: Target[]): Set<string> {
  const ids = new Set<string>();
  for (const t of targets) {
    if (t.type !== 'fence') continue;
    for (const id of chainOf(project, t.id)?.runIds ?? []) ids.add(id);
  }
  return ids;
}

/** All footprint ids covered by the targets, in project order. */
export function selectedFootprintIds(project: Project, targets: Target[]): string[] {
  const ids = new Set<string>();
  for (const t of targets) {
    if (t.type === 'footprint') ids.add(t.id);
    else if (t.type === 'stand') for (const id of project.stands.find((s) => s.id === t.id)?.footprintIds ?? []) ids.add(id);
  }
  return project.footprints.filter((f) => ids.has(f.id)).map((f) => f.id);
}

/** Drops targets whose objects no longer exist (after undo, delete, merge). */
export function pruneTargets(project: Project, targets: Target[]): Target[] {
  const fps = new Set(project.footprints.map((f) => f.id));
  const stands = new Set(project.stands.map((s) => s.id));
  const runs = fenceIndex(project).byId;
  const nodes = new Set(project.nodes.map((n) => n.id));
  const segments = new Set(project.segments.map((x) => x.id));
  const safety = new Set(project.safety.map((x) => x.id));
  return targets.filter((t) => {
    switch (t.type) {
      case 'stand':
        return stands.has(t.id);
      case 'footprint':
        return fps.has(t.id);
      case 'fence':
        return runs.has(t.id);
      case 'fenceElement': {
        const run = runs.get(t.id);
        return !!run && t.index < run.count;
      }
      case 'node':
        return nodes.has(t.id);
      case 'segment':
        return segments.has(t.id);
      case 'safety':
        return safety.has(t.id);
    }
  });
}

// Keep the selection consistent with the project.
useProjectStore.subscribe((state, prev) => {
  if (!state.project) return;
  if (state.project.id !== prev.project?.id) {
    useSelection.getState().clear();
    return;
  }
  const { targets } = useSelection.getState();
  const pruned = pruneTargets(state.project, targets);
  if (pruned.length !== targets.length) useSelection.setState({ targets: pruned });
});

export const selectedNodeIds = (targets: Target[]) => targets.filter((t) => t.type === 'node').map((t) => t.id);
export const selectedSegmentIds = (targets: Target[]) => targets.filter((t) => t.type === 'segment').map((t) => t.id);
export const selectedSafetyIds = (targets: Target[]) => targets.filter((t) => t.type === 'safety').map((t) => t.id);

/** Consumers belonging to the selected stands and areas (their supply is highlighted). */
export function ownedConsumerIds(project: Project, targets: Target[]): string[] {
  const owners = new Set(targets.filter((t) => t.type === 'stand' || t.type === 'footprint').map((t) => t.id));
  if (owners.size === 0) return [];
  return project.nodes.filter((n) => n.type === 'consumer' && owners.has(consumerOwnerId(project, n) ?? '')).map((n) => n.id);
}
