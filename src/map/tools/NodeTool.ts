import type { CeeRating, Vec2 } from '../../domain/types';
import { addConsumer, addDistributor, addSource } from '../../store/commands';
import { useSelection } from '../../store/selection';
import { emptyPreview, type Preview, type Tool, type ToolEnv, type ToolKey, type ToolPointer } from './types';

/** What the node tool places; set in the "Strom" panel. */
export type NodeDraft =
  | { type: 'source'; count32: number; count16: number }
  | { type: 'distributor'; inputRating: CeeRating; count32: number; count16: number }
  | { type: 'consumer'; name: string; demandKw?: number; plug: CeeRating };

const NAMES: Record<NodeDraft['type'], string> = {
  source: 'Steckdose',
  distributor: 'Kabelverteiler',
  consumer: 'Verbraucher',
};

/**
 * Places sources, distributors and consumers. Each click places one with the panel's current
 * values (read at click time); the tool stays active until Esc.
 * States: hovering (preview at the pointer) <-> outside.
 */
export class NodeTool implements Tool {
  readonly name = 'node';
  readonly kind: NodeDraft['type'];
  private readonly read: () => NodeDraft;
  private pointer: Vec2 | null = null;
  private readonly env: ToolEnv;

  constructor(env: ToolEnv, kind: NodeDraft['type'], read: () => NodeDraft) {
    this.env = env;
    this.kind = kind;
    this.read = read;
  }

  hint() {
    const tip = this.kind === 'consumer' ? ' · in einem Zelt gesetzt gehört er zum Stand' : '';
    return `Klick setzt „${NAMES[this.kind]}“${tip} · Esc beendet`;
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
        ? addSource(at, d.count32, d.count16)
        : d.type === 'distributor'
          ? addDistributor(at, d.inputRating, d.count32, d.count16)
          : addConsumer(at, { name: d.name, plug: d.plug, ...(d.demandKw !== undefined ? { demandKw: d.demandKw } : {}) });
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
