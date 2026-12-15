import { snapRadiusMetres } from '../../domain/config';
import { overlaps } from '../../domain/geometry/polygons';
import { add, bbox, distance, length, rotate, sub } from '../../domain/geometry/vec';
import { hitFootprints, projectShapeIndex, shapePolygon, type Shape } from '../../domain/footprints/shapes';
import { centroidOf, snapRotationDelta, snapShapes, transformShapes } from '../../domain/stands/snapping';
import type { Placement, Project, Vec2 } from '../../domain/types';
import { deleteFootprints, duplicateFootprints, setPlacements } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import { sameTarget, selectedFootprintIds, targetForFootprint, useSelection, type Target } from '../../store/selection';
import { ROTATE_STEP } from './PlaceTool';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

/** Pointer travel (px) before a press becomes a drag. */
const DRAG_THRESHOLD_PX = 3;
/** Distance (px) of the rotation handle beyond the selection, and its hit radius. */
const HANDLE_OFFSET_PX = 28;
const HANDLE_HIT_PX = 10;

type State =
  | { kind: 'idle' }
  | { kind: 'pressed'; start: Vec2; originals: Shape[]; moved: Shape[] | null; lines: [Vec2, Vec2][] }
  | { kind: 'rotating'; pivot: Vec2; startAngle: number; originals: Shape[]; rotated: Shape[] }
  | { kind: 'box'; start: Vec2; end: Vec2 };

const project = () => useProjectStore.getState().project;
const targets = () => useSelection.getState().targets;

function selectedShapes(p: Project): Shape[] {
  const index = projectShapeIndex(p);
  return selectedFootprintIds(p, targets())
    .map((id) => index.byId.get(id))
    .filter((s): s is Shape => !!s);
}

const toPlacements = (shapes: Shape[]) => new Map<string, Placement>(shapes.map((s) => [s.id, s.placement]));

/**
 * Selecting, moving and rotating.
 * idle --down on object--> pressed --drag--> (moving with snapping) --up--> idle (one undo step)
 * idle --down on handle--> rotating --up--> idle
 * idle --Shift+down on empty map--> box --up--> idle (selection extended)
 * A click on a tent of a stand selects the stand, a double click the single tent.
 */
export class SelectTool implements Tool {
  readonly name = 'select';
  private state: State = { kind: 'idle' };
  private readonly env: ToolEnv;

  constructor(env: ToolEnv) {
    this.env = env;
  }

  hint() {
    switch (this.state.kind) {
      case 'pressed':
        return 'Ziehen verschiebt · Alt: ohne Fangen · Esc bricht ab';
      case 'rotating':
        return 'Ziehen dreht · Umschalt: 15°-Schritte · Alt: ohne Fangen';
      case 'box':
        return 'Rahmen aufziehen wählt aus';
      default:
        return targets().length
          ? 'Ziehen verschiebt · Griff dreht · R dreht 15° · Entf löscht · Strg+D dupliziert · Doppelklick wählt ein Zelt'
          : 'Klick wählt aus · Umschalt+Klick oder Umschalt+Ziehen wählt mehrere · Ziehen auf freier Fläche verschiebt die Karte';
    }
  }

  cursor(e: ToolPointer) {
    const p = project();
    if (!p) return '';
    if (this.state.kind === 'rotating') return 'grabbing';
    if (this.onHandle(p, e)) return 'grab';
    return hitFootprints(p, e.coordinate).length ? 'move' : '';
  }

  /** Rotation handle above the selection, or null without selection. */
  private handle(p: Project, resolution: number): { at: Vec2; pivot: Vec2 } | null {
    const shapes = selectedShapes(p);
    if (shapes.length === 0) return null;
    const pivot = centroidOf(shapes);
    const radius = Math.max(...shapes.flatMap((s) => s.corners.map((c) => distance(c, pivot))));
    const t = targets();
    const standId = t.length === 1 && t[0]!.type === 'stand' ? t[0]!.id : undefined;
    const refId = standId ? p.stands.find((s) => s.id === standId)?.referenceFootprintId : shapes[0]!.id;
    const ref = shapes.find((s) => s.id === refId) ?? shapes[0]!;
    const at = add(pivot, rotate([0, radius + HANDLE_OFFSET_PX * resolution], ref.placement.rotation));
    return { at, pivot };
  }

  private onHandle(p: Project, e: ToolPointer) {
    const h = this.handle(p, e.resolution);
    return !!h && distance(h.at, e.coordinate) <= HANDLE_HIT_PX * e.resolution;
  }

  down(e: ToolPointer): boolean {
    const p = project();
    if (!p) return false;

    const h = this.handle(p, e.resolution);
    if (h && distance(h.at, e.coordinate) <= HANDLE_HIT_PX * e.resolution) {
      const originals = selectedShapes(p);
      const v = sub(e.coordinate, h.pivot);
      this.state = { kind: 'rotating', pivot: h.pivot, startAngle: Math.atan2(v[1], v[0]), originals, rotated: originals };
      return true;
    }

    const hit = hitFootprints(p, e.coordinate)[0];
    if (hit) {
      const current = targets();
      const tentTarget: Target = { type: 'footprint', id: hit };
      const target = current.some((t) => sameTarget(t, tentTarget)) ? tentTarget : targetForFootprint(p, hit);
      if (e.shift) {
        useSelection.getState().toggle(target);
        this.env.render();
        return true;
      }
      if (!selectedFootprintIds(p, current).includes(hit)) useSelection.getState().set([target]);
      this.state = { kind: 'pressed', start: e.coordinate, originals: selectedShapes(p), moved: null, lines: [] };
      this.env.render();
      return true;
    }

    if (e.shift) {
      this.state = { kind: 'box', start: e.coordinate, end: e.coordinate };
      return true;
    }
    return false;
  }

  drag(e: ToolPointer) {
    const p = project();
    if (!p) return;
    const s = this.state;
    if (s.kind === 'pressed') {
      const delta = sub(e.coordinate, s.start);
      if (!s.moved && length(delta) < DRAG_THRESHOLD_PX * e.resolution) return;
      const raw = transformShapes(s.originals, [0, 0], 0, delta);
      if (e.alt) {
        s.moved = raw;
        s.lines = [];
      } else {
        const r = snapShapes({
          moving: raw,
          index: projectShapeIndex(p),
          radius: snapRadiusMetres(e.resolution),
          allowRotation: raw.length === 1,
        });
        s.moved = r.shapes;
        s.lines = r.lines;
      }
    } else if (s.kind === 'rotating') {
      const v = sub(e.coordinate, s.pivot);
      let angle = Math.atan2(v[1], v[0]) - s.startAngle;
      if (e.shift) {
        angle = Math.round(angle / ROTATE_STEP) * ROTATE_STEP;
      } else if (!e.alt && s.originals.length === 1) {
        const rotated = transformShapes(s.originals, s.pivot, angle, [0, 0]);
        const radius = snapRadiusMetres(e.resolution);
        const neighbours = projectShapeIndex(p)
          .search(rotated[0]!.bbox, radius)
          .filter((n) => n.id !== rotated[0]!.id);
        angle += snapRotationDelta(rotated[0]!, neighbours, radius);
      }
      s.rotated = transformShapes(s.originals, s.pivot, angle, [0, 0]);
    } else if (s.kind === 'box') {
      s.end = e.coordinate;
    } else {
      return;
    }
    this.env.render();
  }

  up(_e?: ToolPointer) {
    const p = project();
    const s = this.state;
    this.state = { kind: 'idle' };
    if (!p) return;
    if (s.kind === 'pressed' && s.moved) {
      setPlacements(toPlacements(s.moved), 'Verschieben');
      if (s.moved.length === 1) this.env.suggestAttach(s.moved[0]!.id);
    } else if (s.kind === 'rotating' && s.rotated !== s.originals) {
      setPlacements(toPlacements(s.rotated), 'Drehen');
    } else if (s.kind === 'box') {
      const [x0, y0, x1, y1] = bbox([s.start, s.end]);
      const inside = p.footprints.filter((f) => {
        const [x, y] = f.placement.center;
        return x >= x0 && x <= x1 && y >= y0 && y <= y1;
      });
      useSelection.getState().set([...targets(), ...inside.map((f) => targetForFootprint(p, f.id))]);
    }
    this.env.render();
  }

  move() {}

  click(e: ToolPointer) {
    const p = project();
    if (!p || e.shift) return;
    if (hitFootprints(p, e.coordinate).length === 0 && !this.onHandle(p, e)) {
      useSelection.getState().clear();
      this.env.render();
    }
  }

  dblclick(e: ToolPointer) {
    const p = project();
    const hit = p && hitFootprints(p, e.coordinate)[0];
    if (!hit) return false;
    useSelection.getState().set([{ type: 'footprint', id: hit }]);
    this.env.render();
    return true;
  }

  key(e: ToolKey) {
    const p = project();
    if (!p) return false;
    const ids = selectedFootprintIds(p, targets());
    const k = e.key.toLowerCase();

    if (e.key === 'Escape') {
      if (this.state.kind !== 'idle') this.cancel();
      else useSelection.getState().clear();
      this.env.render();
      return true;
    }
    if (ids.length === 0) return false;

    if (e.key === 'Delete' || e.key === 'Backspace') {
      deleteFootprints(ids);
      this.env.render();
      return true;
    }
    if (k === 'r' && !e.ctrl) {
      const shapes = selectedShapes(p);
      const rotated = transformShapes(shapes, centroidOf(shapes), e.shift ? -ROTATE_STEP : ROTATE_STEP, [0, 0]);
      setPlacements(toPlacements(rotated), 'Drehen');
      this.env.render();
      return true;
    }
    if (k === 'd' && e.ctrl) {
      const [x0, , x1] = bbox(selectedShapes(p).flatMap((s) => s.corners));
      const copies = duplicateFootprints(ids, [x1 - x0 + 1, 0]);
      const after = project();
      if (after) useSelection.getState().set(copies.map((id) => targetForFootprint(after, id)));
      this.env.render();
      return true;
    }
    return false;
  }

  leave() {}

  cancel() {
    this.state = { kind: 'idle' };
  }

  preview(resolution: number): Preview {
    const pv = emptyPreview();
    const p = project();
    if (!p) return pv;
    const s = this.state;
    const index = projectShapeIndex(p);
    const conflictRects = (shapes: Shape[]) => {
      const ids = new Set(shapes.map((x) => x.id));
      return shapes.map((sh) => ({
        corners: sh.corners,
        conflict: index
          .search(sh.bbox)
          .some((n) => !ids.has(n.id) && overlaps(shapePolygon(sh), shapePolygon(n))),
      }));
    };
    if (s.kind === 'pressed' && s.moved) {
      pv.rects = conflictRects(s.moved);
      pv.lines = s.lines;
      pv.movingIds = s.moved.map((x) => x.id);
    } else if (s.kind === 'rotating') {
      pv.rects = conflictRects(s.rotated);
      pv.movingIds = s.rotated.map((x) => x.id);
      pv.handle = { at: s.pivot, pivot: s.pivot };
    } else if (s.kind === 'box') {
      pv.box = [s.start, s.end];
    } else {
      pv.handle = this.handle(p, resolution) ?? undefined;
    }
    return pv;
  }
}
