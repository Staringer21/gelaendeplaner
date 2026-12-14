import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';

enablePatches();

/** One undoable change: forward and inverse patches plus a label for the UI. */
export interface HistoryEntry {
  label: string;
  patches: Patch[];
  inverse: Patch[];
}

export interface History {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

/** Maximum number of undo steps kept in memory (session only). */
export const HISTORY_LIMIT = 200;

/** Values immer can draft (objects, arrays, maps, sets); immer does not export this type. */
type Draftable = Parameters<typeof applyPatches>[0];

export const emptyHistory = (): History => ({ past: [], future: [] });

export interface Snapshot<T extends Draftable> {
  state: T;
  history: History;
}

/**
 * Applies `recipe` to `state` and records it as one undo step.
 * A recipe that changes nothing leaves state and history untouched (same references).
 */
export function applyChange<T extends Draftable>(
  snapshot: Snapshot<T>,
  label: string,
  recipe: (draft: Draft<T>) => void,
): Snapshot<T> {
  const [next, patches, inverse] = produceWithPatches(snapshot.state, recipe);
  if (patches.length === 0) return snapshot;
  const past = [...snapshot.history.past, { label, patches, inverse }];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { state: next, history: { past, future: [] } };
}

/** Reverts the latest change. Returns the input unchanged if there is nothing to undo. */
export function undo<T extends Draftable>(snapshot: Snapshot<T>): Snapshot<T> {
  const entry = snapshot.history.past.at(-1);
  if (!entry) return snapshot;
  return {
    state: applyPatches(snapshot.state, entry.inverse),
    history: {
      past: snapshot.history.past.slice(0, -1),
      future: [entry, ...snapshot.history.future],
    },
  };
}

/** Re-applies the latest undone change. Returns the input unchanged if there is nothing to redo. */
export function redo<T extends Draftable>(snapshot: Snapshot<T>): Snapshot<T> {
  const [entry, ...rest] = snapshot.history.future;
  if (!entry) return snapshot;
  return {
    state: applyPatches(snapshot.state, entry.patches),
    history: { past: [...snapshot.history.past, entry], future: rest },
  };
}
