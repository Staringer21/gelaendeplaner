import { create } from 'zustand';
import { useProjectStore } from '../../store/projectStore';
import { useAttachSuggestion } from '../../store/suggestion';
import { FenceTool } from './FenceTool';
import { PlaceTool } from './PlaceTool';
import { SelectTool } from './SelectTool';
import type { Tool, ToolEnv } from './types';

export interface ToolState {
  tool: Tool;
  /** Catalog entry of the active place tool, else null. */
  placeEntryId: string | null;
  /** Bumped whenever the preview or hint should be redrawn. */
  version: number;
  select: () => void;
  place: (entryId: string) => void;
  fence: () => void;
}

const env: ToolEnv = {
  render: () => useTools.setState((s) => ({ version: s.version + 1 })),
  toSelect: () => useTools.getState().select(),
  suggestAttach: (footprintId) => useAttachSuggestion.getState().offer(footprintId),
};

export const useTools = create<ToolState>()((set, get) => ({
  tool: new SelectTool(env),
  placeEntryId: null,
  version: 0,
  select: () => {
    get().tool.cancel();
    set((s) => ({ tool: new SelectTool(env), placeEntryId: null, version: s.version + 1 }));
  },
  place: (entryId) => {
    get().tool.cancel();
    set((s) => ({ tool: new PlaceTool(env, entryId), placeEntryId: entryId, version: s.version + 1 }));
  },
  fence: () => {
    get().tool.cancel();
    set((s) => ({ tool: new FenceTool(env), placeEntryId: null, version: s.version + 1 }));
  },
}));

// Read-only (viewing a cloud project): only selecting; redraw handles and hints on change.
useProjectStore.subscribe((state, prev) => {
  if (state.readOnly === prev.readOnly) return;
  if (state.readOnly && !(useTools.getState().tool instanceof SelectTool)) useTools.getState().select();
  else env.render();
});
