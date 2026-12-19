import type { FenceRun, SafetyObject, Vec2 } from '../../domain/types';

/** MIME type for dragging catalog entries onto the map. */
export const ENTRY_DRAG_TYPE = 'application/x-gelaendeplaner-entry';

/** Pointer event as tools see it: map coordinate plus modifiers. No OpenLayers types. */
export interface ToolPointer {
  coordinate: Vec2;
  /** Map resolution in m/px. */
  resolution: number;
  shift: boolean;
  /** Ctrl (or Cmd) held: adds to the selection. */
  ctrl: boolean;
  /** Alt held: snapping off. */
  alt: boolean;
}

export interface ToolKey {
  key: string;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

export interface PreviewRect {
  corners: Vec2[];
  conflict: boolean;
}

/** What a tool wants drawn on top of the plan. */
export interface Preview {
  rects: PreviewRect[];
  /** Snap lines to highlight. */
  lines: [Vec2, Vec2][];
  /** Selection box (two corners). */
  box?: [Vec2, Vec2];
  /** Rotation handle and its pivot. */
  handle?: { at: Vec2; pivot: Vec2 };
  /** Footprints currently being dragged; drawn faded at their old place. */
  movingIds: string[];
  /** Fence runs in their new geometry (drawing, dragging). */
  fences?: { runs: FenceRun[]; elementLength: number };
  /** Fence runs being changed; drawn faded at their old place. */
  fadedFenceIds: string[];
  /** Draggable points (fence ends and kinks); `active` marks a snap target. */
  points: { at: Vec2; active?: boolean }[];
  /** Info texts next to a point, e.g. the element count while drawing a fence. */
  texts: { at: Vec2; text: string }[];
  /** Cables being drawn or moved; `error` draws them red. */
  cables: { points: Vec2[]; error?: boolean }[];
  /** Network nodes being placed or moved. */
  nodes: { at: Vec2; type: 'source' | 'distributor' | 'consumer'; error?: boolean }[];
  /** Small handles to insert a cable vertex. */
  midpoints: Vec2[];
  /** Safety objects being drawn or moved, in the selection colour. */
  safety?: SafetyObject[];
  /** Measured polyline with its length labels ("Messen"). */
  measure?: { points: Vec2[]; labels: { at: Vec2; text: string; total?: boolean }[] };
}

export const emptyPreview = (): Preview => ({
  rects: [],
  lines: [],
  movingIds: [],
  fadedFenceIds: [],
  points: [],
  texts: [],
  cables: [],
  nodes: [],
  midpoints: [],
});

/**
 * A map tool: a small state machine that turns pointer and key events into store commands.
 * `down` returns true if the tool takes over the gesture (the map does not pan then).
 */
export interface Tool {
  readonly name: 'select' | 'place' | 'fence' | 'node' | 'cable' | 'items' | 'measure' | 'sheet' | 'safety';
  hint(): string;
  cursor(e: ToolPointer): string;
  down(e: ToolPointer): boolean;
  drag(e: ToolPointer): void;
  up(e: ToolPointer): void;
  move(e: ToolPointer): void;
  /** Click without drag. */
  click(e: ToolPointer): void;
  /** Returns true if handled (prevents double-click zoom). */
  dblclick(e: ToolPointer): boolean;
  /** Returns true if handled. */
  key(e: ToolKey): boolean;
  /** Pointer left the map. */
  leave(): void;
  /** Aborts a running gesture. */
  cancel(): void;
  preview(resolution: number): Preview;
}

/** What tools may do besides calling store commands. */
export interface ToolEnv {
  /** Redraw the preview. */
  render(): void;
  /** Switch back to the selection tool. */
  toSelect(): void;
  /** Offer to attach a freshly placed or moved tent to a stand it touches. */
  suggestAttach(footprintId: string): void;
}
