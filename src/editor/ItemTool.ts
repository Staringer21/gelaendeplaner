import { ITEMS, snapRadiusMetres } from '../domain/config';
import { findItemEntry } from '../domain/items/catalog';
import { boxOf, mod4, standFrame, standItems, tentBoxes, type Box, type StandItem, type Turns } from '../domain/items/frame';
import { boxOverlap, snapItem } from '../domain/items/snapping';
import type { Project, Vec2 } from '../domain/types';
import { emptyPreview, type Preview, type Tool, type ToolKey, type ToolPointer } from '../map/tools/types';
import { addItem, deleteItems, duplicateItems, moveItems, rotateItems } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { useEditor } from './editorStore';

type State =
  | { kind: 'idle' }
  | { kind: 'pressed'; at: Vec2; grabbed: StandItem; moving: StandItem[]; delta: Vec2; started: boolean; lines: [Vec2, Vec2][] };

/** Pointer travel (px) before a press becomes a drag. */
const DRAG_START_PX = 3;

const project = () => useProjectStore.getState().project;
const readOnly = () => useProjectStore.getState().readOnly;
const editor = () => useEditor.getState();

const corners = (b: Box): Vec2[] => [
  [b[0], b[1]],
  [b[2], b[1]],
  [b[2], b[3]],
  [b[0], b[3]],
];

const contains = (b: Box, p: Vec2) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);

/** True if a box at this place would stick out of the tents or overlap an item. */
export function conflicts(box: Box, clearance: boolean, tents: Box[], others: StandItem[]): boolean {
  const t = ITEMS.outsideTolerance;
  const inner: Box = [box[0] + t, box[1] + t, box[2] - t, box[3] - t];
  const covered = tents.reduce((sum, b) => sum + boxOverlap(inner, b), 0);
  if (covered < area(inner) - 1e-6) return true;
  return others.some((o) => !(clearance && o.clearance) && boxOverlap(box, o.box) > ITEMS.overlapArea);
}

/**
 * The stand editor's only tool; pointer coordinates are stand-local metres.
 * idle --entry chosen--> placing (preview at the pointer, click places, R turns, Esc ends)
 * idle --press on an item--> pressed --drag--> moving (snapped) --release--> idle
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
    return { frame, tents: tentBoxes(p, frame).map((t) => t.box), items: standItems(p, frame) };
  }

  /** Topmost item under a point: items before free areas, small before large. */
  private hit(items: StandItem[], at: Vec2): StandItem | undefined {
    return items
      .filter((i) => contains(i.box, at))
      .sort((a, b) => Number(a.clearance) - Number(b.clearance) || area(a.box) - area(b.box))[0];
  }

  /** Placement preview of the chosen entry at the pointer. */
  private placing(p: Project, e: ToolPointer) {
    const placing = editor().placing;
    const entry = placing && findItemEntry(p, placing.entryId);
    const ctx = this.context(p);
    if (!placing || !entry || !ctx) return null;
    const box = boxOf(e.coordinate, entry.width, entry.depth, placing.turns);
    const w = box[2] - box[0];
    const d = box[3] - box[1];
    const snap = e.alt
      ? { center: e.coordinate, lines: [] }
      : snapItem(e.coordinate, w, d, [...ctx.tents, ...ctx.items.map((i) => i.box)], snapRadiusMetres(e.resolution));
    const snapped = boxOf(snap.center, entry.width, entry.depth, placing.turns);
    return { center: snap.center, turns: placing.turns, box: snapped, lines: snap.lines, conflict: conflicts(snapped, !!entry.clearance, ctx.tents, ctx.items) };
  }

  hint() {
    const placing = editor().placing;
    const p = project();
    if (placing && p) {
      const name = findItemEntry(p, placing.entryId)?.name ?? 'Item';
      return `Klick setzt „${name}“ · R dreht um 90° · Alt: ohne Fangen · Esc beendet`;
    }
    if (editor().selected.length) {
      return readOnly()
        ? 'Ansichtsmodus: nur Auswählen'
        : 'Ziehen verschiebt · R dreht · Strg+D dupliziert · Pfeiltasten: 10 cm (Umschalt: 1 m) · Entf löscht';
    }
    return 'Item links wählen und in die Zelte setzen · Klick wählt ein Item · Strg+Klick wählt mehrere';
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
    this.state = { kind: 'pressed', at: e.coordinate, grabbed: hit, moving, delta: [0, 0], started: false, lines: [] };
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
    const snap = e.alt
      ? { center: wanted, lines: [] }
      : snapItem(
          wanted,
          g.box[2] - g.box[0],
          g.box[3] - g.box[1],
          [...ctx.tents, ...ctx.items.filter((i) => !ids.has(i.item.id)).map((i) => i.box)],
          snapRadiusMetres(e.resolution),
        );
    s.delta = [snap.center[0] - g.center[0], snap.center[1] - g.center[1]];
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
      s.moving.map((i) => ({ id: i.item.id, center: [i.center[0] + s.delta[0], i.center[1] + s.delta[1]], turns: i.turns })),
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
      if (at) addItem(this.standId, placing.entryId, at.center, at.turns);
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
      useEditor.setState((s) => ({ placing: s.placing && { ...s.placing, turns: mod4(s.placing.turns + 1) as Turns }, version: s.version + 1 }));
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
        ctx.items.filter((i) => selected.includes(i.item.id)).map((i) => ({ id: i.item.id, center: [i.center[0] + by[0], i.center[1] + by[1]], turns: i.turns })),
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
        const box: Box = [i.box[0] + s.delta[0], i.box[1] + s.delta[1], i.box[2] + s.delta[0], i.box[3] + s.delta[1]];
        pv.rects.push({ corners: corners(box), conflict: conflicts(box, i.clearance, ctx?.tents ?? [], others) });
      }
      pv.movingIds = [...ids];
      pv.lines = s.lines;
      return pv;
    }
    if (editor().placing && this.pointer && !readOnly()) {
      const at = this.placing(p, this.pointer);
      if (at) {
        pv.rects.push({ corners: corners(at.box), conflict: at.conflict });
        pv.lines = at.lines;
      }
    }
    return pv;
  }
}

/** Copies items right below themselves (touching), e.g. the next row of tables; selects the copies. */
export function duplicateBelow(standId: string, ids: string[]): void {
  const p = project();
  const frame = p && standFrame(p, standId);
  if (!p || !frame) return;
  const chosen = standItems(p, frame).filter((i) => ids.includes(i.item.id));
  if (chosen.length === 0) return;
  const minY = Math.min(...chosen.map((i) => i.box[1]));
  const maxY = Math.max(...chosen.map((i) => i.box[3]));
  editor().select(duplicateItems(standId, ids, [0, -(maxY - minY)]));
}
