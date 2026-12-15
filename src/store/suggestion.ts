import { create } from 'zustand';
import { suggestAttach, type AttachSuggestion } from '../domain/stands/grouping';
import { useProjectStore } from './projectStore';

/**
 * "Add to stand?" hint after placing or moving a loose tent (PLAN.md, "Stand bilden").
 * It belongs to one project revision and disappears with the next change.
 */
export interface AttachSuggestionState {
  current: (AttachSuggestion & { footprintId: string; revision: number }) | null;
  offer: (footprintId: string) => void;
  dismiss: () => void;
}

export const useAttachSuggestion = create<AttachSuggestionState>()((set) => ({
  current: null,
  offer: (footprintId) => {
    const { project, revision } = useProjectStore.getState();
    const s = project ? suggestAttach(project, footprintId) : null;
    set({ current: s ? { ...s, footprintId, revision } : null });
  },
  dismiss: () => set({ current: null }),
}));

useProjectStore.subscribe((state) => {
  const c = useAttachSuggestion.getState().current;
  if (c && c.revision !== state.revision) useAttachSuggestion.setState({ current: null });
});
