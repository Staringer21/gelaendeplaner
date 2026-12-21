import { snapRadiusMetres } from '../../domain/config';
import { measure, snapDirection } from '../../domain/geometry/measure';
import { degToRad } from '../../domain/geometry/vec';
import { attachAt, isAttachable } from '../../domain/safety/attach';
import { AREA_LABEL, BOUNDARY_LABEL, EXIT_LABEL, symbolDef } from '../../domain/safety/catalog';
import { snapToFence } from '../../domain/fences/hit';
import { defaultArrow, fenceElementAt, planFenceExit } from '../../domain/safety/exits';
import { polygonArea } from '../../domain/safety/geometry';
import type { Project, SafetyAreaKind, SafetyObject, SafetySymbolKind, Vec2, ZoneKind } from '../../domain/types';
import { isSimpleRing, ZONE_LABEL } from '../../domain/zones/zones';
import { addSafetyObject, addZone, openFenceExit, type SafetyDraft } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import { useSafetyDraft } from '../../store/safetyDraft';
import { useSelection } from '../../store/selection';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

/** What the safety tool creates; picked in the "Sicherheit" panel. */
export type SafetyMode =
  | { type: 'area'; kind: SafetyAreaKind }
  | { type: 'boundary' }
  | { type: 'exit' }
  | { type: 'symbol'; kind: SafetySymbolKind }
  | { type: 'dimension' }
  | { type: 'label' }
  /** Sonderbereich (zone): drawn like an area, becomes a footprint with its own stand. */
  | { type: 'zone'; kind: ZoneKind };

export const sameMode = (a: SafetyMode | null, b: SafetyMode) =>
  !!a && a.type === b.type && (a as { kind?: string }).kind === (b as { kind?: string }).kind;

const ANGLE_STEP = degToRad(15);
const area = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const metres = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PREVIEW_ID = 'preview';

/** Lines need this many points; areas need three, dimensions exactly two. */
const minPoints = (m: SafetyMode) => (m.type === 'area' || m.type === 'zone' ? 3 : 2);
const isLine = (m: SafetyMode) => m.type !== 'symbol' && m.type !== 'label';

const project = (): Project | null => useProjectStore.getState().project;

/**
 * Draws areas, zones, boundaries and exit corridors (click per corner, double click or Enter finishes),
 * dimensions (two clicks) and places signs and labels (one click each). With the exit tool, a first
 * click on a fence opens that element as Notausgang instead (a neighbouring one-element exit grows
 * to two elements). Extinguishers snap to stands, stages, pitches and zones. Stays active until
 * Esc; every new object is selected so its properties show on the right.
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
      case 'boundary':
        return BOUNDARY_LABEL;
      case 'exit':
        return EXIT_LABEL;
      case 'symbol':
        return symbolDef(m.kind).label;
      case 'dimension':
        return 'Bemaßung';
      case 'label':
        return 'Beschriftung';
      case 'zone':
        return ZONE_LABEL[m.kind];
    }
  }

  hint() {
    const m = this.mode;
    if (!isLine(m)) {
      const tip = m.type === 'symbol' && isAttachable(m.kind) ? ' · an Stand, Bühne, Stellplatz oder Sonderbereich rastet er ein' : '';
      return `Klick setzt „${this.what()}“${tip} · Esc beendet`;
    }
    if (this.points.length === 0 && m.type === 'exit') {
      return 'Notausgang: Klick auf einen Zaun öffnet das Element (Nachbar-Element: wird breiter, höchstens 2) · sonst Klick setzt den Start des Korridors · Esc beendet';
    }
    if (m.type === 'zone' && this.points.length === 0) return `${this.what()}: Klick setzt die erste Ecke · die erste Kante gibt die Richtung der Items vor · Esc beendet`;
    if (m.type === 'zone' && this.points.length >= 3 && !isSimpleRing(this.points)) return 'Die Kanten kreuzen sich · Rücktaste nimmt die letzte Ecke zurück · Esc bricht ab';
    if (m.type === 'boundary') {
      const finish = this.points.length >= 1 ? ' · Doppelklick oder Enter beendet · Rücktaste nimmt den letzten zurück' : '';
      return `${this.what()}: Klick setzt einen Punkt, an Zäunen rastet er ein (Alt: ohne Fangen) · Umschalt: 15°-Schritte${finish} · Esc bricht ab`;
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
    if (from && e.shift) return snapDirection(from, e.coordinate, ANGLE_STEP);
    // A Begrenzung runs along fences: its points land on fence feet or the fence line.
    const p = project();
    if (this.mode.type === 'boundary' && p && !e.alt) return snapToFence(p, e.coordinate, snapRadiusMetres(e.resolution)) ?? e.coordinate;
    return e.coordinate;
  }

  move(e: ToolPointer) {
    this.resolution = e.resolution;
    this.live = isLine(this.mode) ? this.aim(e) : e.coordinate;
    this.env.render();
  }

  /** The fence element a first exit click would open, if any. */
  private fenceHit(e: Pick<ToolPointer, 'coordinate' | 'resolution'>) {
    const p = project();
    if (!p || this.mode.type !== 'exit' || this.points.length > 0) return null;
    return fenceElementAt(p, e.coordinate, snapRadiusMetres(e.resolution));
  }

  click(e: ToolPointer) {
    if (useProjectStore.getState().readOnly) return;
    const m = this.mode;
    if (!isLine(m)) {
      this.create(this.single(e));
      return;
    }
    const hit = this.fenceHit(e);
    if (hit) {
      const id = openFenceExit(hit);
      if (id) useSelection.getState().set([{ type: 'safety', id }]);
      this.env.render();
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

  /** The object a single click creates at the pointer (`forPreview`: attached signs as free ones). */
  private single(e: Pick<ToolPointer, 'coordinate' | 'resolution'>, forPreview = false): SafetyDraft {
    const m = this.mode;
    const draft = useSafetyDraft.getState();
    if (m.type === 'symbol') {
      const p = project();
      const snap = p && isAttachable(m.kind) ? attachAt(p, e.coordinate, snapRadiusMetres(e.resolution)) : null;
      if (snap && !forPreview) return { type: 'symbol', kind: m.kind, attached: snap.attachment, note: '' };
      return { type: 'symbol', kind: m.kind, position: snap?.position ?? e.coordinate, note: '' };
    }
    return { type: 'label', position: e.coordinate, text: draft.labelText.trim() || 'Beschriftung', size: draft.labelSize, rotation: 0 };
  }

  /** The line or area drawn so far (with the live point), or null. */
  private drawn(withLive: boolean): SafetyDraft | null {
    const pts = withLive && this.live && this.points.length > 0 ? [...this.points, this.live] : this.points;
    const m = this.mode;
    if (pts.length === 0) return null;
    if (m.type === 'area') return { type: 'area', kind: m.kind, name: '', points: pts };
    if (m.type === 'boundary') return { type: 'boundary', points: pts };
    if (m.type === 'exit') return { type: 'exit', form: 'corridor', name: '', points: pts, width: useSafetyDraft.getState().routeWidth, arrow: defaultArrow(pts) };
    if (m.type === 'dimension' && pts.length >= 2) return { type: 'dimension', from: pts[0]!, to: pts[1]! };
    return null;
  }

  /** Corners drawn so far, with the live point. */
  private corners(withLive: boolean): Vec2[] {
    return withLive && this.live && this.points.length > 0 ? [...this.points, this.live] : this.points;
  }

  private create(draft: SafetyDraft) {
    const id = addSafetyObject(draft);
    if (id) useSelection.getState().set([{ type: 'safety', id }]);
    this.env.render();
  }

  private finish() {
    if (this.mode.type === 'zone') {
      const corners = this.points;
      // A polygon that crosses itself stays open so the last corners can be taken back.
      if (corners.length >= 3 && !isSimpleRing(corners)) return;
      this.points = [];
      this.live = null;
      const standId = corners.length >= 3 ? addZone(this.mode.kind, corners) : null;
      if (standId) useSelection.getState().set([{ type: 'stand', id: standId }]);
      this.env.render();
      return;
    }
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
        pv.safety = [{ ...this.single({ coordinate: this.live, resolution: this.resolution }, true), id: PREVIEW_ID } as SafetyObject];
      }
      return pv;
    }
    // Exit tool over a fence: show the opening the click would make.
    const hit = this.live && !useProjectStore.getState().readOnly ? this.fenceHit({ coordinate: this.live, resolution: this.resolution }) : null;
    const p = project();
    if (hit && p) {
      const plan = planFenceExit(p, hit);
      if (plan.type === 'new') {
        pv.safety = [{ id: PREVIEW_ID, type: 'exit', form: 'fence', name: EXIT_LABEL, runId: plan.runId, elementIndex: plan.elementIndex, count: 1, side: plan.side }];
      } else if (plan.type === 'extend') {
        const e = p.safety.find((o) => o.id === plan.id);
        if (e) pv.safety = [{ ...e, id: PREVIEW_ID, elementIndex: plan.elementIndex, count: 2 } as SafetyObject];
      }
      return pv;
    }
    if (m.type === 'zone') {
      const pts = this.corners(true);
      if (pts.length >= 3) pv.rects = [{ corners: pts, conflict: !isSimpleRing(pts) }];
      else if (pts.length > 0) pv.cables = [{ points: pts }];
    }
    const draft = m.type === 'zone' ? null : this.drawn(true);
    if (draft) {
      if (draft.type === 'area' && draft.points.length < 3) pv.cables = [{ points: draft.points }];
      else pv.safety = [{ ...draft, id: PREVIEW_ID } as SafetyObject];
    }
    pv.points = this.points.map((at) => ({ at }));
    const pts = this.live && this.points.length ? [...this.points, this.live] : this.points;
    if (this.live && this.points.length > 0) {
      const { total, segments } = measure(pts);
      const text =
        (m.type === 'area' || m.type === 'zone') && pts.length >= 3
          ? `${area.format(polygonArea(pts))} m²`
          : m.type === 'dimension'
            ? `${metres.format(segments.at(-1) ?? 0)} m`
            : `${metres.format(total)} m`;
      pv.texts = [{ at: this.live, text }];
    }
    return pv;
  }
}
