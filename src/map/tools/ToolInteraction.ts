import type MapBrowserEvent from 'ol/MapBrowserEvent';
import PointerInteraction from 'ol/interaction/Pointer';
import type { Vec2 } from '../../domain/types';
import type { Tool, ToolPointer } from './types';

/** Two clicks further apart than this (px) are no double click. */
const DOUBLE_CLICK_TOLERANCE_PX = 6;

function toPointer(e: MapBrowserEvent): ToolPointer {
  const original = e.originalEvent as MouseEvent;
  const [x, y] = e.coordinate;
  return {
    coordinate: [x!, y!] as Vec2,
    resolution: e.map.getView().getResolution() ?? 1,
    shift: !!original.shiftKey,
    ctrl: !!original.ctrlKey || !!original.metaKey,
    alt: !!original.altKey,
  };
}

/**
 * Routes OpenLayers pointer events to the active tool. Added last, so it sees events before the
 * default interactions; when a tool takes a gesture, the map does not pan.
 */
export class ToolInteraction extends PointerInteraction {
  private readonly getTool: () => Tool;
  private readonly onPointer: (p: ToolPointer | null) => void;

  constructor(getTool: () => Tool, onPointer: (p: ToolPointer | null) => void) {
    super({
      handleDownEvent: (e) => {
        // Only the primary button selects and drags.
        if ((e.originalEvent as PointerEvent).button !== 0) return false;
        return getTool().down(toPointer(e));
      },
      handleDragEvent: (e) => getTool().drag(toPointer(e)),
      handleUpEvent: (e) => {
        getTool().up(toPointer(e));
        return false;
      },
      handleMoveEvent: (e) => {
        const p = toPointer(e);
        onPointer(p);
        getTool().move(p);
      },
    });
    this.getTool = getTool;
    this.onPointer = onPointer;
  }

  /**
   * Pixels of the last two clicks. OpenLayers sends "click" for both clicks and then "dblclick"
   * for any two quick clicks, even far apart; only a double click on one spot counts.
   */
  private clicks: number[][] = [];

  override handleEvent(e: MapBrowserEvent): boolean {
    if (e.type === 'click') {
      this.clicks = [...this.clicks.slice(-1), e.pixel];
      this.getTool().click(toPointer(e));
      return true;
    }
    if (e.type === 'dblclick') {
      const [a, b] = this.clicks;
      this.clicks = [];
      const near = !!a && !!b && Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) <= DOUBLE_CLICK_TOLERANCE_PX;
      // Far apart: both clicks were already handled as clicks; no zoom either.
      if (!near) return false;
      // Returning false stops the double-click zoom when the tool used the double click.
      return !this.getTool().dblclick(toPointer(e));
    }
    if (e.type === 'pointermove' && e.dragging) this.onPointer(toPointer(e));
    return super.handleEvent(e);
  }
}
