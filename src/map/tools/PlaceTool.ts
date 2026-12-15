import { findFootprintEntry } from '../../domain/catalog/footprints';
import { snapRadiusMetres } from '../../domain/config';
import { overlaps } from '../../domain/geometry/polygons';
import { degToRad } from '../../domain/geometry/vec';
import { makeShape, projectShapeIndex, shapePolygon, type Shape } from '../../domain/footprints/shapes';
import { snapShapes } from '../../domain/stands/snapping';
import { fencesCrossingShape } from '../../domain/fences/crossings';
import type { Vec2 } from '../../domain/types';
import { placeFootprint } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import { useSelection } from '../../store/selection';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

export const ROTATE_STEP = degToRad(15);

/**
 * Places catalog entries: the preview follows the pointer and snaps to neighbours, a click places.
 * The tool stays active for the next object until Esc.
 * States: hovering (preview visible) <-> outside (no preview).
 */
export class PlaceTool implements Tool {
  readonly name = 'place';
  private rotation = 0;
  private last: ToolPointer | null = null;
  private current: { shape: Shape; lines: [Vec2, Vec2][]; conflict: boolean } | null = null;
  private readonly env: ToolEnv;
  readonly entryId: string;

  constructor(env: ToolEnv, entryId: string) {
    this.env = env;
    this.entryId = entryId;
  }

  private entry() {
    const p = useProjectStore.getState().project;
    return p ? findFootprintEntry(p, this.entryId) : undefined;
  }

  hint() {
    const name = this.entry()?.name ?? 'Objekt';
    return `Klick setzt „${name}“ · R / Umschalt+R dreht um 15° · Alt: ohne Fangen · Esc beendet`;
  }

  cursor() {
    return 'crosshair';
  }

  private update(e: ToolPointer) {
    this.last = e;
    const p = useProjectStore.getState().project;
    const entry = this.entry();
    if (!p || !entry) {
      this.current = null;
      return;
    }
    const raw = makeShape('preview', { center: e.coordinate, rotation: this.rotation }, entry.width, entry.depth);
    const index = projectShapeIndex(p);
    const result = e.alt
      ? { shapes: [raw], lines: [] as [Vec2, Vec2][] }
      : snapShapes({ moving: [raw], index, radius: snapRadiusMetres(e.resolution), allowRotation: true });
    const shape = result.shapes[0]!;
    const conflict =
      index.search(shape.bbox).some((n) => overlaps(shapePolygon(shape), shapePolygon(n))) ||
      fencesCrossingShape(shape, p.fences, p.settings.fenceElementLength).length > 0;
    this.current = { shape, lines: result.lines, conflict };
  }

  down() {
    return false;
  }
  drag() {}
  up() {}

  move(e: ToolPointer) {
    this.update(e);
    this.env.render();
  }

  click(e: ToolPointer) {
    this.update(e);
    if (!this.current) return;
    const id = placeFootprint(this.entryId, this.current.shape.placement);
    if (!id) return;
    useSelection.getState().set([{ type: 'footprint', id }]);
    this.env.suggestAttach(id);
    // Show the next preview on top of the placed object at once.
    this.update(e);
    this.env.render();
  }

  dblclick() {
    return true;
  }

  key(e: ToolKey) {
    if (e.key === 'Escape') {
      this.env.toSelect();
      return true;
    }
    if (e.key.toLowerCase() === 'r' && !e.ctrl) {
      // Continue from the snapped angle so a 15° step starts at the neighbour's alignment.
      if (this.current) this.rotation = this.current.shape.placement.rotation;
      this.rotation += e.shift ? -ROTATE_STEP : ROTATE_STEP;
      if (this.last) this.update(this.last);
      this.env.render();
      return true;
    }
    return false;
  }

  leave() {
    this.current = null;
    this.env.render();
  }

  cancel() {
    this.current = null;
  }

  preview(_resolution?: number): Preview {
    const pv = emptyPreview();
    if (!this.current) return pv;
    pv.rects.push({ corners: this.current.shape.corners, conflict: this.current.conflict });
    pv.lines = this.current.lines;
    return pv;
  }
}
