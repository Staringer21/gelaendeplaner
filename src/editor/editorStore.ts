import { create } from 'zustand';
import type { Turns } from '../domain/items/frame';

/** State of the stand editor besides the document: selection and the item being placed. */
interface EditorState {
  selected: string[];
  placing: { entryId: string; turns: Turns } | null;
  /** Bumped to redraw the editor map and hints. */
  version: number;
  /** Status bar hint of the editor tool. */
  hint: () => string;
  select: (ids: string[]) => void;
  place: (entryId: string | null) => void;
  render: () => void;
  reset: () => void;
}

export const useEditor = create<EditorState>((set) => ({
  selected: [],
  placing: null,
  version: 0,
  hint: () => '',
  select: (ids) => set((s) => ({ selected: ids, version: s.version + 1 })),
  place: (entryId) =>
    set((s) => ({
      placing: entryId ? { entryId, turns: s.placing?.turns ?? 0 } : null,
      selected: entryId ? [] : s.selected,
      version: s.version + 1,
    })),
  render: () => set((s) => ({ version: s.version + 1 })),
  reset: () => set((s) => ({ selected: [], placing: null, version: s.version + 1 })),
}));
