import { snapRadiusMetres } from '../../domain/config';
import { chainOf, fenceIndex, freeEnds, nearestFreeEnd, type FenceEndRef, type FreeEnd } from '../../domain/fences/chains';
import { runLength, runTowards, type RunTowards } from '../../domain/fences/geometry';
import { degToRad, distance } from '../../domain/geometry/vec';
import type { Vec2 } from '../../domain/types';
import { addFenceRun } from '../../store/commands';
import { useProjectStore } from '../../store/projectStore';
import { useSelection } from '../../store/selection';
import { formatFixed } from '../../ui/names';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

/** Shift: direction in 15° steps. */
const ANGLE_STEP = degToRad(15);
/**
 * A click closer than this (px) to the previous click adds nothing: it is the second click of a
 * double click. (The run end itself may lie up to half an element away from the click.)
 */
const SAME_SPOT_PX = 6;

type State =
  | { kind: 'idle' }
  /** A run is being drawn from `start`; `from` is the fence end it continues (shared foot). */
  | { kind: 'drawing'; start: Vec2; from?: FenceEndRef; lastClick: Vec2 };

const project = () => useProjectStore.getState().project;
const sameEnd = (a: FenceEndRef | undefined, b: FenceEndRef) => !!a && a.runId === b.runId && a.side === b.side;

const elementsText = (n: number) => `${n} ${n === 1 ? 'Element' : 'Elemente'}`;
const signed = (v: number) => `${v < 0 ? '−' : '+'}${formatFixed(Math.abs(v), 1)}`;

/**
 * Draws construction fences, snapped live to whole elements.
 * idle --click (on a free fence end: continue it)--> drawing
 * drawing --click--> drawing (run committed, one undo step; the next run starts at its end)
 * drawing --click on a free fence end--> idle (joined: closes a ring or connects another fence)
 * drawing --Enter / double click--> idle;  drawing --Esc--> idle (running run discarded)
 * idle --Esc--> selection tool
 */
export class FenceTool implements Tool {
  readonly name = 'fence';
  private state: State = { kind: 'idle' };
  private pointer: ToolPointer | null = null;
  private readonly env: ToolEnv;

  constructor(env: ToolEnv) {
    this.env = env;
  }

  hint() {
    return this.state.kind === 'drawing'
      ? 'Klick bestätigt den Abschnitt · Umschalt: 15°-Schritte · Klick auf ein freies Zaunende schließt an · Enter oder Doppelklick beendet · Esc verwirft den Abschnitt'
      : 'Klick setzt den Startpunkt · an einem freien Zaunende wird angeschlossen · Alt: ohne Fangen · Esc beendet';
  }

  cursor() {
    return 'crosshair';
  }

  /** Drops a drawing state whose fence end vanished (undo, delete). */
  private validate() {
    const p = project();
    const s = this.state;
    if (!p || s.kind !== 'drawing' || !s.from) return;
    if (!fenceIndex(p).byId.has(s.from.runId)) this.state = { kind: 'idle' };
  }

  /** Free end the pointer snaps to, if any. */
  private snapTarget(e: ToolPointer): FreeEnd | null {
    const p = project();
    if (!p || e.alt) return null;
    const s = this.state;
    const from = s.kind === 'drawing' ? s.from : undefined;
    return nearestFreeEnd(p, e.coordinate, snapRadiusMetres(e.resolution), (end) => !sameEnd(from, end));
  }

  /** The running run towards the pointer (or towards the snapped fence end). */
  private running(e: ToolPointer): { run: RunTowards; target: FreeEnd | null } | null {
    const p = project();
    const s = this.state;
    if (!p || s.kind !== 'drawing') return null;
    const target = this.snapTarget(e);
    const aim = target ? target.point : e.coordinate;
    const run = runTowards(s.start, aim, p.settings.fenceElementLength, e.shift && !target ? ANGLE_STEP : undefined);
    return { run, target };
  }

  down() {
    return false;
  }
  drag() {}
  up() {}

  move(e: ToolPointer) {
    this.pointer = e;
    this.validate();
    this.env.render();
  }

  click(e: ToolPointer) {
    this.pointer = e;
    this.validate();
    const p = project();
    if (!p) return;
    const s = this.state;
    if (s.kind === 'idle') {
      const end = this.snapTarget(e);
      this.state = end
        ? { kind: 'drawing', start: end.point, from: { runId: end.runId, side: end.side }, lastClick: e.coordinate }
        : { kind: 'drawing', start: e.coordinate, lastClick: e.coordinate };
      this.env.render();
      return;
    }
    const tolerance = SAME_SPOT_PX * e.resolution;
    if (distance(e.coordinate, s.lastClick) < tolerance || distance(e.coordinate, s.start) < tolerance) return;
    const r = this.running(e);
    if (!r) return;
    const id = addFenceRun({
      start: s.start,
      direction: r.run.direction,
      count: r.run.count,
      ...(s.from ? { from: s.from } : {}),
      ...(r.target ? { to: { runId: r.target.runId, side: r.target.side } } : {}),
    });
    const after = project();
    const chain = after && chainOf(after, id);
    if (chain) useSelection.getState().set([{ type: 'fence', id: chain.id }]);
    this.state = r.target
      ? { kind: 'idle' }
      : { kind: 'drawing', start: r.run.end, from: { runId: id, side: 'end' }, lastClick: e.coordinate };
    this.env.render();
  }

  dblclick(_e?: ToolPointer) {
    this.finish();
    return true;
  }

  private finish() {
    this.state = { kind: 'idle' };
    this.env.render();
  }

  key(e: ToolKey) {
    if (e.key === 'Escape') {
      if (this.state.kind === 'drawing') this.finish();
      else this.env.toSelect();
      return true;
    }
    if (e.key === 'Enter' && this.state.kind === 'drawing') {
      this.finish();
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
  }

  preview(): Preview {
    const pv = emptyPreview();
    const p = project();
    const e = this.pointer;
    if (!p) return pv;
    const L = p.settings.fenceElementLength;
    const s = this.state;
    const from = s.kind === 'drawing' ? s.from : undefined;
    const target = e ? this.snapTarget(e) : null;
    pv.points = freeEnds(p)
      .filter((end) => !sameEnd(from, end))
      .map((end) => ({ at: end.point, active: !!target && sameEnd(target, end) }));
    if (s.kind === 'drawing') pv.points.push({ at: s.start, active: true });
    const r = e && this.running(e);
    if (r) {
      pv.fences = {
        runs: [{ id: 'preview', start: s.kind === 'drawing' ? s.start : [0, 0], direction: r.run.direction, count: r.run.count, rollers: [] }],
        elementLength: L,
      };
      const parts = [elementsText(r.run.count), `${formatFixed(runLength(r.run.count, L), 2)} m`];
      parts.push(r.target ? 'schließt an' : `Maus ${signed(r.run.rest)} m`);
      pv.texts = [{ at: e.coordinate, text: parts.join(' · ') }];
    }
    return pv;
  }
}
