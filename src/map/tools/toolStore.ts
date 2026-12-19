import { create } from 'zustand';
import { useProjectStore } from '../../store/projectStore';
import { useCableChoice } from '../../store/cableChoice';
import { useAttachSuggestion } from '../../store/suggestion';
import { CableTool } from './CableTool';
import { FenceTool } from './FenceTool';
import { MeasureTool } from './MeasureTool';
import { NodeTool, type NodeDraft } from './NodeTool';
import { PlaceTool } from './PlaceTool';
import { SafetyTool, type SafetyMode } from './SafetyTool';
import { SelectTool } from './SelectTool';
import { SheetTool } from './SheetTool';
import type { Medium } from '../../domain/types';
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
  /** Node tool for one kind; `read` gives the panel's current values at each click. */
  node: (kind: NodeDraft['type'], read: () => NodeDraft, medium?: Medium) => void;
  cable: (medium?: Medium) => void;
  /** "Messen": measure distances; works in view mode too. */
  measure: () => void;
  /** Plan frame of the permit plans ("Pläne" tab). */
  sheet: () => void;
  /** Draws or places one kind of safety object ("Sicherheit" tab). */
  safety: (mode: SafetyMode) => void;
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
  node: (kind, read, medium = 'power') => {
    get().tool.cancel();
    set((s) => ({ tool: new NodeTool(env, kind, read, medium), placeEntryId: null, version: s.version + 1 }));
  },
  cable: (medium = 'power') => {
    get().tool.cancel();
    set((s) => ({ tool: new CableTool(env, medium), placeEntryId: null, version: s.version + 1 }));
  },
  measure: () => {
    get().tool.cancel();
    set((s) => ({ tool: new MeasureTool(env), placeEntryId: null, version: s.version + 1 }));
  },
  sheet: () => {
    get().tool.cancel();
    set((s) => ({ tool: new SheetTool(env), placeEntryId: null, version: s.version + 1 }));
  },
  safety: (mode) => {
    get().tool.cancel();
    set((s) => ({ tool: new SafetyTool(env, mode), placeEntryId: null, version: s.version + 1 }));
  },
}));

// Read-only (viewing a cloud project): only selecting, measuring and the plan frames (which stay
// put); redraw handles and hints on change.
useProjectStore.subscribe((state, prev) => {
  if (state.readOnly === prev.readOnly) return;
  const tool = useTools.getState().tool;
  if (state.readOnly && !(tool instanceof SelectTool) && !(tool instanceof MeasureTool) && !(tool instanceof SheetTool)) useTools.getState().select();
  else env.render();
});

// The cable tool's hint depends on a pending "Verteiler / Parallel" choice.
useCableChoice.subscribe(() => env.render());
