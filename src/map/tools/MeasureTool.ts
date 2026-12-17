import { measure, snapDirection } from '../../domain/geometry/measure';
import { degToRad } from '../../domain/geometry/vec';
import type { Vec2 } from '../../domain/types';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

const ANGLE_STEP = degToRad(15);
const metres = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const m = (v: number) => `${metres.format(v)} m`;

/**
 * "Messen": click points, see each segment and the sum live; nothing is stored in the project.
 * States: empty -> measuring (points + live end) -> done (fixed polyline) -> measuring …
 */
export class MeasureTool implements Tool {
  readonly name = 'measure';
  private points: Vec2[] = [];
  private live: Vec2 | null = null;
  private done = false;
  private readonly env: ToolEnv;

  constructor(env: ToolEnv) {
    this.env = env;
  }

  /** The polyline as drawn: fixed points plus the point under the pointer while measuring. */
  private line(): Vec2[] {
    return !this.done && this.live && this.points.length > 0 ? [...this.points, this.live] : this.points;
  }

  hint() {
    const { segments, total } = measure(this.line());
    if (this.done) return `Gesamt ${m(total)} · Klick beginnt eine neue Messung · Esc beendet`;
    if (this.points.length === 0) return 'Messen: Klick setzt den Startpunkt · Esc beendet';
    const last = segments.at(-1) ?? 0;
    const sum = segments.length > 1 ? ` · gesamt ${m(total)}` : '';
    return `Strecke ${m(last)}${sum} · Klick setzt einen Punkt · Umschalt: 15°-Schritte · Doppelklick oder Enter beendet · Esc löscht`;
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
    if (this.done) return;
    this.live = this.aim(e);
    this.env.render();
  }

  click(e: ToolPointer) {
    if (this.done) {
      this.points = [];
      this.done = false;
    }
    const at = this.aim(e);
    const last = this.points.at(-1);
    // The double click that finishes also sends clicks; don't add the same point twice.
    if (!last || last[0] !== at[0] || last[1] !== at[1]) this.points.push(at);
    this.live = at;
    this.env.render();
  }

  dblclick() {
    this.finish();
    return true;
  }

  private finish() {
    if (this.points.length < 2) return;
    this.done = true;
    this.live = null;
    this.env.render();
  }

  key(e: ToolKey) {
    if (e.key === 'Escape') {
      if (this.points.length === 0) this.env.toSelect();
      else this.reset();
      return true;
    }
    if (e.key === 'Enter') {
      this.finish();
      return true;
    }
    if (e.key === 'Backspace' && !this.done && this.points.length > 0) {
      this.points.pop();
      this.env.render();
      return true;
    }
    return false;
  }

  private reset() {
    this.points = [];
    this.live = null;
    this.done = false;
    this.env.render();
  }

  leave() {
    this.live = null;
    this.env.render();
  }

  cancel() {
    this.points = [];
    this.live = null;
    this.done = false;
  }

  preview(): Preview {
    const p = emptyPreview();
    const line = this.line();
    if (line.length === 0) return p;
    const { segments, total } = measure(line);
    p.measure = {
      points: line,
      labels: [
        ...segments.map((len, i) => {
          const a = line[i]!;
          const b = line[i + 1]!;
          return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Vec2, text: m(len) };
        }),
        ...(segments.length > 1 ? [{ at: line.at(-1)!, text: `Σ ${m(total)}`, total: true }] : []),
      ],
    };
    return p;
  }
}
