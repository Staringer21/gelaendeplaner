import { ITEMS, snapRadiusMetres } from '../domain/config';
import { findItemEntry } from '../domain/items/catalog';
import {
  itemEdges,
  rectContains,
  rectCorners,
  rectOverlap,
  roomEdges,
  standFrame,
  standItems,
  sticksOut,
  tentBoxes,
  type ItemRect,
  type StandItem,
  type TentBox,
} from '../domain/items/frame';
import { snapRect } from '../domain/items/snapping';
import { rotate } from '../domain/geometry/vec';
import type { Project, Vec2 } from '../domain/types';
import { emptyPreview, type Preview, type Tool, type ToolKey, type ToolPointer } from '../map/tools/types';
import { addItem, deleteItems, duplicateItems, moveItems, rotateItems } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { useEditor } from './editorStore';

type State =
  | { kind: 'idle' }
  | {
      kind: 'pressed';
      at: Vec2;
      grabbed: StandItem;
      moving: StandItem[];
      delta: Vec2;
      /** Turn of a single dragged item after it aligned to an edge. */
      angle: number;
      started: boolean;
      lines: [Vec2, Vec2][];
    };

/** Pointer travel (px) before a press becomes a drag. */
const DRAG_START_PX = 3;

const project = () => useProjectStore.getState().project;
const readOnly = () => useProjectStore.getState().readOnly;
const editor = () => useEditor.getState();

/** True if an item at this place would stick out of the tents (or zone) or overlap an item. */
export function conflicts(rect: ItemRect, clearance: boolean, rooms: readonly TentBox[], others: StandItem[]): boolean {
  if (sticksOut(rect, rooms)) return true;
  return others.some((o) => !(clearance && o.clearance) && rectOverlap(rect, o) > ITEMS.overlapArea);
}

/**
 * The stand editor's only tool; pointer coordinates are stand-local metres.
 * idle --entry chosen--> placing (preview at the pointer, click places, R turns, Esc ends)
 * idle --press on an item--> pressed --drag--> moving (snapped) --release--> idle
 * Near a wall or edge a placed or single dragged item turns parallel to it (zones with slanted
 * edges); R then turns it by 90°.
 * Keys: R turns, Entf deletes, Strg+D duplicates, arrows move by 10 cm (Shift: 1 m).
 */
export class ItemTool implements Tool {
  readonly name = 'items';
  private state: State = { kind: 'idle' };
  private pointer: ToolPointer | null = null;
  private suppressClick = false;
  private readonly standId: string;

  constructor(standId: string) {
    this.standId = standId;
  }

  private context(p: Project) {
    const frame = standFrame(p, this.standId);
    if (!frame) return null;
    const rooms = tentBoxes(p, frame);
    return { frame, rooms, edges: roomEdges(rooms), items: standItems(p, frame) };
  }

  /** Topmost item under a point: items before free areas, small before large. */
  private hit(items: StandItem[], at: Vec2): StandItem | undefined {
    return items
      .filter((i) => rectContains(i, at))
      .sort((a, b) => Number(a.clearance) - Number(b.clearance) || a.width * a.depth - b.width * b.depth)[0];
  }

  /** Placement preview of the chosen entry at the pointer. */
  private placing(p: Project, e: ToolPointer) {
    const placing = editor().placing;
    const entry = placing && findItemEntry(p, placing.entryId);
    const ctx = this.context(p);
    if (!placing || !entry || !ctx) return null;
    const rect: ItemRect = { center: e.coordinate, width: entry.width, depth: entry.depth, angle: placing.angle };
    const snap = e.alt
      ? { center: e.coordinate, angle: placing.angle, lines: [] }
      : snapRect(rect, [...ctx.edges, ...itemEdges(ctx.items)], snapRadiusMetres(e.resolution), true);
    const snapped: ItemRect = { ...rect, center: snap.center, angle: snap.angle };
    return { ...snapped, lines: snap.lines, conflict: conflicts(snapped, !!entry.clearance, ctx.rooms, ctx.items) };
  }

  hint() {
    const placing = editor().placing;
    const p = project();
    if (placing && p) {
      const name = findItemEntry(p, placing.entryId)?.name ?? 'Item';
      return `Klick setzt „${name}“ · an einer Kante richtet es sich parallel aus · R dreht um 90° · Alt: ohne Fangen · Esc beendet`;
    }
    if (editor().selected.length) {
      return readOnly()
        ? 'Ansichtsmodus: nur Auswählen'
        : 'Ziehen verschiebt · R dreht · Strg+D dupliziert · Pfeiltasten: 10 cm (Umschalt: 1 m) · Entf löscht';
    }
    return 'Item links wählen und in die Fläche setzen · Klick wählt ein Item · Strg+Klick wählt mehrere';
  }

  cursor(e: ToolPointer) {
    if (editor().placing) return 'crosshair';
    if (this.state.kind === 'pressed' && this.state.started) return 'grabbing';
    const p = project();
    const ctx = p && this.context(p);
    return ctx && this.hit(ctx.items, e.coordinate) ? (readOnly() ? 'pointer' : 'move') : '';
  }

  down(e: ToolPointer) {
    const p = project();
    if (!p || readOnly()) return false;
    if (editor().placing) return true;
    const ctx = this.context(p);
    const hit = ctx && this.hit(ctx.items, e.coordinate);
    if (!ctx || !hit) return false;
    let selected = editor().selected;
    if (!selected.includes(hit.item.id) && !e.ctrl) {
      selected = [hit.item.id];
      editor().select(selected);
    }
    const moving = ctx.items.filter((i) => selected.includes(i.item.id));
    if (!moving.some((i) => i.item.id === hit.item.id)) return true;
    this.state = { kind: 'pressed', at: e.coordinate, grabbed: hit, moving, delta: [0, 0], angle: hit.angle, started: false, lines: [] };
    return true;
  }

  drag(e: ToolPointer) {
    const s = this.state;
    const p = project();
    if (s.kind !== 'pressed' || !p) return;
    const raw: Vec2 = [e.coordinate[0] - s.at[0], e.coordinate[1] - s.at[1]];
    if (!s.started && Math.hypot(raw[0], raw[1]) < DRAG_START_PX * e.resolution) return;
    s.started = true;
    const ctx = this.context(p);
    if (!ctx) return;
    const ids = new Set(s.moving.map((i) => i.item.id));
    const g = s.grabbed;
    const wanted: Vec2 = [g.center[0] + raw[0], g.center[1] + raw[1]];
    // A single item may turn to follow an edge; a group only moves.
    const single = s.moving.length === 1;
    const snap = e.alt
      ? { center: wanted, angle: g.angle, lines: [] }
      : snapRect(
          { ...g, center: wanted },
          [...ctx.edges, ...itemEdges(ctx.items.filter((i) => !ids.has(i.item.id)))],
          snapRadiusMetres(e.resolution),
          single,
        );
    s.delta = [snap.center[0] - g.center[0], snap.center[1] - g.center[1]];
    s.angle = single ? snap.angle : g.angle;
    s.lines = snap.lines;
    editor().render();
  }

  up() {
    const s = this.state;
    this.state = { kind: 'idle' };
    if (s.kind !== 'pressed' || !s.started) return;
    this.suppressClick = true;
    moveItems(
      this.standId,
      s.moving.map((i) => ({ id: i.item.id, center: [i.center[0] + s.delta[0], i.center[1] + s.delta[1]], angle: s.moving.length === 1 ? s.angle : i.angle })),
    );
    editor().render();
  }

  move(e: ToolPointer) {
    this.pointer = e;
    if (editor().placing) editor().render();
  }

  click(e: ToolPointer) {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    const p = project();
    if (!p) return;
    const placing = editor().placing;
    if (placing) {
      if (readOnly()) return;
      const at = this.placing(p, e);
      if (at) {
        addItem(this.standId, placing.entryId, at.center, at.angle);
        // The next one starts in the same direction (a row along a slanted edge).
        useEditor.setState((s) => ({ placing: s.placing && { ...s.placing, angle: at.angle } }));
      }
      editor().render();
      return;
    }
    const ctx = this.context(p);
    const hit = ctx && this.hit(ctx.items, e.coordinate);
    const selected = editor().selected;
    if (!hit) {
      if (!e.ctrl) editor().select([]);
      return;
    }
    const id = hit.item.id;
    if (e.ctrl || e.shift) editor().select(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
    else editor().select([id]);
  }

  dblclick() {
    return true;
  }

  key(e: ToolKey) {
    const p = project();
    if (!p) return false;
    const key = e.key.toLowerCase();
    const placing = editor().placing;
    if (key === 'escape') {
      if (placing) editor().place(null);
      else editor().select([]);
      return true;
    }
    if (key === 'r' && !e.ctrl && placing) {
      useEditor.setState((s) => ({ placing: s.placing && { ...s.placing, angle: s.placing.angle + Math.PI / 2 }, version: s.version + 1 }));
      return true;
    }
    const selected = editor().selected;
    if (selected.length === 0 || readOnly()) return false;
    if (key === 'r' && !e.ctrl) {
      rotateItems(this.standId, selected);
      return true;
    }
    if (key === 'delete' || key === 'backspace') {
      deleteItems(selected);
      editor().select([]);
      return true;
    }
    if (key === 'd' && e.ctrl) {
      duplicateBelow(this.standId, selected);
      return true;
    }
    const step = e.shift ? 1 : ITEMS.grid;
    const arrows: Record<string, Vec2> = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, step], arrowdown: [0, -step] };
    const by = arrows[key];
    if (by) {
      const ctx = this.context(p);
      if (!ctx) return false;
      moveItems(
        this.standId,
        ctx.items.filter((i) => selected.includes(i.item.id)).map((i) => ({ id: i.item.id, center: [i.center[0] + by[0], i.center[1] + by[1]], angle: i.angle })),
      );
      return true;
    }
    return false;
  }


  leave() {
    this.pointer = null;
    editor().render();
  }

  cancel() {
    this.state = { kind: 'idle' };
  }

  preview(): Preview {
    const pv = emptyPreview();
    const p = project();
    if (!p) return pv;
    const s = this.state;
    if (s.kind === 'pressed' && s.started) {
      const ctx = this.context(p);
      const ids = new Set(s.moving.map((i) => i.item.id));
      const others = ctx?.items.filter((i) => !ids.has(i.item.id)) ?? [];
      for (const i of s.moving) {
        const rect: ItemRect = { ...i, center: [i.center[0] + s.delta[0], i.center[1] + s.delta[1]], angle: s.moving.length === 1 ? s.angle : i.angle };
        pv.rects.push({ corners: rectCorners(rect), conflict: conflicts(rect, i.clearance, ctx?.rooms ?? [], others) });
      }
      pv.movingIds = [...ids];
      pv.lines = s.lines;
      return pv;
    }
    if (editor().placing && this.pointer && !readOnly()) {
      const at = this.placing(p, this.pointer);
      if (at) {
        pv.rects.push({ corners: rectCorners(at), conflict: at.conflict });
        pv.lines = at.lines;
      }
    }
    return pv;
  }
}

/**
 * Copies items right below themselves (touching), e.g. the next row of tables; selects the copies.
 * "Below" follows the skew of the first item, so rows along a slanted edge continue parallel.
 */
export function duplicateBelow(standId: string, ids: string[]): void {
  const p = project();
  const frame = p && standFrame(p, standId);
  if (!p || !frame) return;
  const chosen = standItems(p, frame).filter((i) => ids.includes(i.item.id));
  if (chosen.length === 0) return;
  const skew = chosen[0]!.angle - (chosen[0]!.turns * Math.PI) / 2;
  const ys = chosen.flatMap((i) => i.corners.map((c) => rotate(c, -skew)[1]));
  editor().select(duplicateItems(standId, ids, rotate([0, -(Math.max(...ys) - Math.min(...ys))], skew)));
}
