import { snapRadiusMetres } from '../../domain/config';
import { measure, snapDirection } from '../../domain/geometry/measure';
import { degToRad } from '../../domain/geometry/vec';
import { AREA_LABEL, EXIT_LABEL, symbolDef } from '../../domain/safety/catalog';
import { polygonArea } from '../../domain/safety/geometry';
import { placeExit } from '../../domain/safety/placement';
import type { ExitKind, SafetyAreaKind, SafetyObject, SafetySymbolKind, Vec2 } from '../../domain/types';
import { addSafetyObject, type SafetyDraft } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import { useSafetyDraft } from '../../store/safetyDraft';
import { useSelection } from '../../store/selection';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

/** What the safety tool creates; picked in the "Sicherheit" panel. */
export type SafetyMode =
  | { type: 'area'; kind: SafetyAreaKind }
  | { type: 'route' }
  | { type: 'exit'; kind: ExitKind }
  | { type: 'symbol'; kind: SafetySymbolKind }
  | { type: 'dimension' }
  | { type: 'label' };

export const sameMode = (a: SafetyMode | null, b: SafetyMode) =>
  !!a && a.type === b.type && (a as { kind?: string }).kind === (b as { kind?: string }).kind;

const ANGLE_STEP = degToRad(15);
const area = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const metres = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PREVIEW_ID = 'preview';

/** Lines need this many points; areas need three, dimensions exactly two. */
const minPoints = (m: SafetyMode) => (m.type === 'area' ? 3 : 2);
const isLine = (m: SafetyMode) => m.type === 'area' || m.type === 'route' || m.type === 'dimension';

/**
 * Draws areas and escape routes (click per corner, double click or Enter finishes), dimensions
 * (two clicks) and places exits, signs and labels (one click each). Stays active until Esc;
 * every new object is selected so its properties show on the right.
 * States: idle -> drawing (points + live point) -> idle.
 */
export class SafetyTool implements Tool {
  readonly name = 'safety';
  readonly mode: SafetyMode;
  private points: Vec2[] = [];
  private live: Vec2 | null = null;
  private resolution = 1;
  private readonly env: ToolEnv;

  constructor(env: ToolEnv, mode: SafetyMode) {
    this.env = env;
    this.mode = mode;
  }

  private what(): string {
    const m = this.mode;
    switch (m.type) {
      case 'area':
        return AREA_LABEL[m.kind];
      case 'route':
        return 'Rettungsweg';
      case 'exit':
        return EXIT_LABEL[m.kind];
      case 'symbol':
        return symbolDef(m.kind).label;
      case 'dimension':
        return 'Bemaßung';
      case 'label':
        return 'Beschriftung';
    }
  }

  hint() {
    const m = this.mode;
    if (!isLine(m)) {
      const tip = m.type === 'exit' ? ' · auf einen Zaun gesetzt öffnet er den Zaun, der Pfeil zeigt nach außen' : '';
      return `Klick setzt „${this.what()}“${tip} · Esc beendet`;
    }
    if (this.points.length === 0) return `${this.what()}: Klick setzt den ersten Punkt · Esc beendet`;
    if (m.type === 'dimension') return 'Klick setzt den Endpunkt · Umschalt: 15°-Schritte · Esc bricht ab';
    const finish = this.points.length + 1 >= minPoints(m) ? ' · Doppelklick oder Enter beendet' : '';
    return `Klick setzt einen Punkt · Umschalt: 15°-Schritte${finish} · Rücktaste nimmt den letzten zurück · Esc bricht ab`;
  }

  cursor() {
    return 'crosshair';
  }

  down() {
    return false;
  }
  drag() {}
  up() {}

  private aim(e: ToolPointer): Vec2 {
    const from = this.points.at(-1);
    return from && e.shift ? snapDirection(from, e.coordinate, ANGLE_STEP) : e.coordinate;
  }

  move(e: ToolPointer) {
    this.resolution = e.resolution;
    this.live = isLine(this.mode) ? this.aim(e) : e.coordinate;
    this.env.render();
  }

  click(e: ToolPointer) {
    if (useProjectStore.getState().readOnly) return;
    const m = this.mode;
    if (!isLine(m)) {
      this.create(this.single(e));
      return;
    }
    const at = this.aim(e);
    const last = this.points.at(-1);
    // The double click that finishes also sends clicks; don't add the same point twice.
    if (!last || Math.hypot(last[0] - at[0], last[1] - at[1]) > 1e-6) this.points.push(at);
    this.live = at;
    if (m.type === 'dimension' && this.points.length === 2) this.finish();
    this.env.render();
  }

  /** The object a single click creates at the pointer. */
  private single(e: ToolPointer): SafetyDraft {
    const m = this.mode;
    const draft = useSafetyDraft.getState();
    if (m.type === 'exit') {
      const p = useProjectStore.getState().project;
      const placed = p ? placeExit(p, e.coordinate, snapRadiusMetres(e.resolution)) : { position: e.coordinate, direction: 0 };
      return { type: 'exit', kind: m.kind, name: '', position: placed.position, direction: placed.direction, width: draft.exitWidth };
    }
    if (m.type === 'symbol') return { type: 'symbol', kind: m.kind, position: e.coordinate, note: '' };
    return { type: 'label', position: e.coordinate, text: draft.labelText.trim() || 'Beschriftung', size: draft.labelSize, rotation: 0 };
  }

  /** The line or area drawn so far (with the live point), or null. */
  private drawn(withLive: boolean): SafetyDraft | null {
    const pts = withLive && this.live && this.points.length > 0 ? [...this.points, this.live] : this.points;
    const m = this.mode;
    if (pts.length === 0) return null;
    if (m.type === 'area') return { type: 'area', kind: m.kind, name: '', points: pts };
    if (m.type === 'route') return { type: 'route', name: '', points: pts, width: useSafetyDraft.getState().routeWidth };
    if (m.type === 'dimension' && pts.length >= 2) return { type: 'dimension', from: pts[0]!, to: pts[1]! };
    return null;
  }

  private create(draft: SafetyDraft) {
    const id = addSafetyObject(draft);
    if (id) useSelection.getState().set([{ type: 'safety', id }]);
    this.env.render();
  }

  private finish() {
    const draft = this.points.length >= minPoints(this.mode) ? this.drawn(false) : null;
    this.points = [];
    this.live = null;
    if (draft) this.create(draft);
    else this.env.render();
  }

  dblclick() {
    if (isLine(this.mode)) this.finish();
    return true;
  }

  key(e: ToolKey) {
    if (e.key === 'Escape') {
      if (this.points.length === 0) this.env.toSelect();
      else this.cancel();
      this.env.render();
      return true;
    }
    if (e.key === 'Enter' && isLine(this.mode)) {
      this.finish();
      return true;
    }
    if (e.key === 'Backspace' && this.points.length > 0) {
      this.points.pop();
      this.env.render();
      return true;
    }
    return false;
  }

  leave() {
    this.live = null;
    this.env.render();
  }

  cancel() {
    this.points = [];
    this.live = null;
  }

  preview(): Preview {
    const pv = emptyPreview();
    const m = this.mode;
    if (!isLine(m)) {
      if (this.live && !useProjectStore.getState().readOnly) {
        const at = this.live;
        const fake: ToolPointer = { coordinate: at, resolution: this.resolution, shift: false, ctrl: false, alt: false };
        pv.safety = [{ ...this.single(fake), id: PREVIEW_ID } as SafetyObject];
      }
      return pv;
    }
    const draft = this.drawn(true);
    if (draft) {
      if (draft.type === 'area' && draft.points.length < 3) pv.cables = [{ points: draft.points }];
      else pv.safety = [{ ...draft, id: PREVIEW_ID } as SafetyObject];
    }
    pv.points = this.points.map((at) => ({ at }));
    const pts = this.live && this.points.length ? [...this.points, this.live] : this.points;
    if (this.live && this.points.length > 0) {
      const { total, segments } = measure(pts);
      const text =
        m.type === 'area' && pts.length >= 3
          ? `${area.format(polygonArea(pts))} m²`
          : m.type === 'dimension'
            ? `${metres.format(segments.at(-1) ?? 0)} m`
            : `${metres.format(total)} m`;
      pv.texts = [{ at: this.live, text }];
    }
    return pv;
  }
}
