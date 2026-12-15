import { NETWORK } from '../../domain/config';
import { checkStart, planCable, type CableEnd, type CablePlan } from '../../domain/network/cables';
import { cableLength, networkIndex, polylineLength } from '../../domain/network/graph';
import { hitNetwork, type NetworkHit } from '../../domain/network/hit';
import type { Project, Vec2 } from '../../domain/types';
import { useCableChoice } from '../../store/cableChoice';
import { connectCable } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import { useSelection } from '../../store/selection';
import { CABLE_ERROR_TEXT, formatDecimal } from '../../ui/names';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

type State =
  | { kind: 'idle'; message?: string }
  | { kind: 'drawing'; start: CableEnd; startAt: Vec2; vertices: Vec2[]; message?: string };

const project = () => useProjectStore.getState().project;

const toEnd = (h: NetworkHit): CableEnd =>
  h.kind === 'node' ? { kind: 'node', nodeId: h.nodeId } : { kind: 'line', segmentId: h.segmentId, at: h.at, point: h.point };

const endPoint = (p: Project, end: CableEnd): Vec2 | undefined =>
  end.kind === 'line' ? end.point : networkIndex(p).positions.get(end.nodeId);

/**
 * Draws a cable (PLAN, "Zeichenregeln des Kabelwerkzeugs").
 * idle --click on outlet block, consumer, distributor or cable--> drawing
 * drawing --click on free map--> drawing (+ vertex) --Backspace--> (− vertex)
 * drawing --click on a fitting end--> idle (cable added) or choice "Verteiler / Parallel"
 * Esc ends drawing, a second Esc leaves the tool.
 */
export class CableTool implements Tool {
  readonly name = 'cable';
  private state: State = { kind: 'idle' };
  private pointer: ToolPointer | null = null;
  private readonly env: ToolEnv;

  constructor(env: ToolEnv) {
    this.env = env;
  }

  private hit(p: Project, e: ToolPointer) {
    return hitNetwork(p, e.coordinate, NETWORK.hitPx * e.resolution);
  }

  /** Plan for ending at the pointer, if the pointer is on something. */
  private planAt(p: Project, e: ToolPointer): { end: CableEnd; plan: CablePlan } | null {
    const s = this.state;
    if (s.kind !== 'drawing') return null;
    const h = this.hit(p, e);
    if (!h) return null;
    const end = toEnd(h);
    return { end, plan: planCable(p, s.start, end, s.vertices) };
  }

  hint() {
    const s = this.state;
    if (s.message) return s.message;
    if (useCableChoice.getState().pending) return 'Kabel endet auf einer Leitung: Verteiler setzen oder parallel führen?';
    if (s.kind === 'idle') return 'Klick auf Steckdose, Verteiler, Verbraucher oder Leitung beginnt ein Kabel · Esc beendet';
    return 'Klick auf freie Fläche setzt einen Stützpunkt · Klick auf das Ziel schließt an · Rücktaste nimmt den letzten Punkt zurück · Esc bricht ab';
  }

  cursor(e: ToolPointer) {
    const p = project();
    return p && this.hit(p, e) ? 'pointer' : 'crosshair';
  }

  down() {
    return false;
  }
  drag() {}
  up() {}

  move(e: ToolPointer) {
    this.pointer = e;
    this.env.render();
  }

  click(e: ToolPointer) {
    const p = project();
    if (!p) return;
    useCableChoice.getState().dismiss();
    const s = this.state;
    if (s.kind === 'idle') {
      const h = this.hit(p, e);
      if (!h) {
        this.state = { kind: 'idle', message: 'Ein Kabel beginnt an einer Steckdose, einem Verteiler, einem Verbraucher oder einer Leitung' };
      } else {
        const start = toEnd(h);
        const err = checkStart(p, start);
        this.state = err
          ? { kind: 'idle', message: CABLE_ERROR_TEXT[err] }
          : { kind: 'drawing', start, startAt: endPoint(p, start) ?? e.coordinate, vertices: [] };
      }
      this.env.render();
      return;
    }
    const target = this.planAt(p, e);
    if (!target) {
      s.vertices.push([e.coordinate[0], e.coordinate[1]]);
      delete s.message;
      this.env.render();
      return;
    }
    if (!target.plan.ok) {
      s.message = CABLE_ERROR_TEXT[target.plan.reason];
      this.env.render();
      return;
    }
    const plan = target.plan.plan;
    this.state = { kind: 'idle' };
    if (plan.kind === 'direct') {
      const id = connectCable(plan);
      if (id) useSelection.getState().set([{ type: 'segment', id }]);
    } else {
      useCableChoice.getState().offer(plan);
    }
    this.env.render();
  }

  dblclick() {
    return true;
  }

  key(e: ToolKey) {
    if (e.key === 'Escape') {
      if (useCableChoice.getState().pending) useCableChoice.getState().dismiss();
      else if (this.state.kind === 'drawing' || this.state.message) this.state = { kind: 'idle' };
      else this.env.toSelect();
      this.env.render();
      return true;
    }
    if (e.key === 'Backspace' && this.state.kind === 'drawing') {
      if (this.state.vertices.length) this.state.vertices.pop();
      else this.state = { kind: 'idle' };
      this.env.render();
      return true;
    }
    return false;
  }

  leave() {
    this.pointer = null;
    this.env.render();
  }

  cancel() {
    this.state = { kind: 'idle' };
    useCableChoice.getState().dismiss();
  }

  preview(): Preview {
    const pv = emptyPreview();
    const p = project();
    if (!p) return pv;
    const pending = useCableChoice.getState().pending;
    if (pending) {
      const target = networkIndex(p).positions.get(pending.plan.target);
      if (target) pv.cables.push({ points: [pending.plan.line.point, ...pending.plan.vertices, target] });
      pv.points.push({ at: pending.plan.line.point, active: true });
      return pv;
    }
    const s = this.state;
    const e = this.pointer;
    if (s.kind !== 'drawing') {
      if (e) {
        const h = this.hit(p, e);
        const at = h && endPoint(p, toEnd(h));
        if (at) pv.points.push({ at, active: true });
      }
      return pv;
    }
    const target = e ? this.planAt(p, e) : null;
    const endAt = target ? endPoint(p, target.end) : e?.coordinate;
    const points = [s.startAt, ...s.vertices, ...(endAt ? [endAt] : [])];
    const error = !!target && !target.plan.ok;
    pv.cables.push({ points, error });
    pv.points.push({ at: s.startAt });
    if (endAt && target) pv.points.push({ at: endAt, active: !error });
    if (endAt) {
      const text = error && target && !target.plan.ok ? CABLE_ERROR_TEXT[target.plan.reason] : `${formatDecimal(cableLength(polylineLength(points)), 1)} m`;
      pv.texts.push({ at: endAt, text });
    }
    return pv;
  }
}
