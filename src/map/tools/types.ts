import type { Vec2 } from '../../domain/types';

/** MIME type for dragging catalog entries onto the map. */
export const ENTRY_DRAG_TYPE = 'application/x-gelaendeplaner-entry';

/** Pointer event as tools see it: map coordinate plus modifiers. No OpenLayers types. */
export interface ToolPointer {
  coordinate: Vec2;
  /** Map resolution in m/px. */
  resolution: number;
  shift: boolean;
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
}

export const emptyPreview = (): Preview => ({ rects: [], lines: [], movingIds: [] });

/**
 * A map tool: a small state machine that turns pointer and key events into store commands.
 * `down` returns true if the tool takes over the gesture (the map does not pan then).
 */
export interface Tool {
  readonly name: 'select' | 'place';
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
