import type { CeeRating, Medium, Vec2 } from '../../domain/types';
import { addConsumer, addDistributor, addSource } from '../../store/commands';
import { useSelection } from '../../store/selection';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

/** What the node tool places; set in the "Strom" panel. */
export type NodeDraft =
  | { type: 'source'; count32: number; count16: number }
  | { type: 'distributor'; inputRating: CeeRating; count32: number; count16: number }
  | { type: 'consumer'; name: string; demandKw?: number; plug: CeeRating };

const NAMES: Record<Medium, Record<NodeDraft['type'], string>> = {
  power: { source: 'Steckdose', distributor: 'Kabelverteiler', consumer: 'Verbraucher' },
  water: { source: 'Zapfstelle', distributor: 'Wasserverteiler', consumer: 'Wasser-Verbraucher' },
};

/**
 * Places sources, distributors and consumers. Each click places one with the panel's current
 * values (read at click time); the tool stays active until Esc.
 * States: hovering (preview at the pointer) <-> outside.
 */
export class NodeTool implements Tool {
  readonly name = 'node';
  readonly kind: NodeDraft['type'];
  readonly medium: Medium;
  private readonly read: () => NodeDraft;
  private pointer: Vec2 | null = null;
  private readonly env: ToolEnv;

  constructor(env: ToolEnv, kind: NodeDraft['type'], read: () => NodeDraft, medium: Medium = 'power') {
    this.env = env;
    this.kind = kind;
    this.read = read;
    this.medium = medium;
  }

  hint() {
    const tip = this.kind === 'consumer' ? ' · in einem Stand, einer Bühne, auf einem Stellplatz oder Sonderbau gesetzt gehört er dazu' : '';
    return `Klick setzt „${NAMES[this.medium][this.kind]}“${tip} · Esc beendet`;
  }

  cursor() {
    return 'crosshair';
  }

  down() {
    return false;
  }
  drag() {}
  up() {}

  move(e: ToolPointer) {
    this.pointer = e.coordinate;
    this.env.render();
  }

  click(e: ToolPointer) {
    const d = this.read();
    const at = e.coordinate;
    const id =
      d.type === 'source'
        ? addSource(at, d.count32, d.count16, this.medium)
        : d.type === 'distributor'
          ? addDistributor(at, d.inputRating, d.count32, d.count16, this.medium)
          : addConsumer(at, { name: d.name, plug: d.plug, ...(d.demandKw !== undefined ? { demandKw: d.demandKw } : {}) }, this.medium);
    useSelection.getState().set([{ type: 'node', id }]);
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
    return false;
  }

  leave() {
    this.pointer = null;
    this.env.render();
  }

  cancel() {
    this.pointer = null;
  }

  preview(): Preview {
    const pv = emptyPreview();
    if (this.pointer) pv.nodes.push({ at: this.pointer, type: this.kind });
    return pv;
  }
}
