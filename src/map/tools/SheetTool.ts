import { sheetExtent } from '../../domain/permit/sheet';
import type { PlanSheet, Vec2 } from '../../domain/types';
import { updatePlanSheet } from '../../store/commands';
import { activeSheet, usePlans } from '../../store/plans';
import { useProjectStore } from '../../store/projectStore';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

const inside = (sheet: PlanSheet, p: Vec2) => {
  const [x0, y0, x1, y1] = sheetExtent(sheet);
  return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
};

/**
 * Plan frame ("Pläne" tab): dragging inside the open sheet's frame moves its map section; a click
 * into another frame opens that sheet. States: idle -> dragging -> idle.
 */
export class SheetTool implements Tool {
  readonly name = 'sheet';
  private start: { pointer: Vec2; center: Vec2; id: string } | null = null;
  private readonly env: ToolEnv;

  constructor(env: ToolEnv) {
    this.env = env;
  }

  private sheets() {
    const project = useProjectStore.getState().project;
    return { all: project?.permit.sheets ?? [], active: activeSheet(project, usePlans.getState().activeId) };
  }

  hint() {
    const { active } = this.sheets();
    if (!active) return 'Pläne: links ein Planblatt anlegen';
    if (useProjectStore.getState().readOnly) return 'Ansicht: der Planrahmen lässt sich nicht verschieben';
    return 'Planrahmen ziehen verschiebt den Ausschnitt · Klick in einen anderen Rahmen öffnet dieses Blatt · Esc beendet';
  }

  cursor(e: ToolPointer) {
    if (this.start) return 'grabbing';
    const { active } = this.sheets();
    return active && !useProjectStore.getState().readOnly && inside(active, e.coordinate) ? 'grab' : '';
  }

  down(e: ToolPointer) {
    const { active } = this.sheets();
    if (!active || useProjectStore.getState().readOnly || !inside(active, e.coordinate)) return false;
    this.start = { pointer: e.coordinate, center: active.center, id: active.id };
    return true;
  }

  drag(e: ToolPointer) {
    const s = this.start;
    if (!s) return;
    const center: Vec2 = [s.center[0] + e.coordinate[0] - s.pointer[0], s.center[1] + e.coordinate[1] - s.pointer[1]];
    usePlans.getState().setDrag({ id: s.id, center });
  }

  up() {
    const drag = usePlans.getState().drag;
    if (this.start && drag) updatePlanSheet(drag.id, { center: drag.center }, 'Planausschnitt verschieben');
    this.start = null;
    usePlans.getState().setDrag(null);
  }

  move() {}

  click(e: ToolPointer) {
    const { all, active } = this.sheets();
    if (active && inside(active, e.coordinate)) return;
    const other = all.find((s) => inside(s, e.coordinate));
    if (other) usePlans.getState().setActive(other.id);
  }

  dblclick() {
    return false;
  }

  key(e: ToolKey) {
    if (e.key !== 'Escape') return false;
    if (this.start) this.cancel();
    else this.env.toSelect();
    return true;
  }

  leave() {}

  cancel() {
    this.start = null;
    usePlans.getState().setDrag(null);
  }

  preview(): Preview {
    return emptyPreview();
  }
}
