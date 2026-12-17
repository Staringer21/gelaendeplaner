import type { ConsumerNode, ItemInstance, Project } from '../types';
import { findItemEntry } from './catalog';

/**
 * Keeps items consistent with the rest of the document after any change:
 * - items whose tent is gone are removed (they stood in it),
 * - every item whose catalog entry is a consumer has exactly one power consumer; it is anchored
 *   at the item, so its position on the map follows the item and the tent,
 * - consumers of removed items or of entries without consumer go.
 * Runs before `normalizeNetwork`, which then drops cables to removed consumers.
 */
export function normalizeItems(d: Project, newId: () => string): void {
  const fps = new Set(d.footprints.map((f) => f.id));
  if (d.items.some((i) => !fps.has(i.footprintId))) d.items = d.items.filter((i) => fps.has(i.footprintId));

  const items = new Map(d.items.map((i) => [i.id, i]));
  const served = new Set<string>();
  const kept = d.nodes.filter((n) => {
    if (n.type !== 'consumer' || !n.itemId) return true;
    const item = items.get(n.itemId);
    if (!item || !findItemEntry(d, item.catalogId)?.consumer || served.has(item.id)) return false;
    served.add(item.id);
    const a = n.anchor;
    if (!a || a.footprintId !== item.footprintId || a.local[0] !== item.local[0] || a.local[1] !== item.local[1]) {
      n.anchor = { footprintId: item.footprintId, local: [item.local[0], item.local[1]] };
    }
    if (n.position) delete n.position;
    return true;
  });
  if (kept.length !== d.nodes.length) d.nodes = kept;

  for (const item of d.items) {
    if (served.has(item.id)) continue;
    const entry = findItemEntry(d, item.catalogId);
    if (!entry?.consumer) continue;
    d.nodes.push(itemConsumer(newId(), item, entry.name, entry.consumer.demandKw, entry.consumer.plug));
  }
}

export function itemConsumer(id: string, item: ItemInstance, name: string, demandKw: number, plug: ConsumerNode['plug']): ConsumerNode {
  return {
    id,
    medium: 'power',
    type: 'consumer',
    name,
    anchor: { footprintId: item.footprintId, local: [item.local[0], item.local[1]] },
    demandKw,
    ...(plug ? { plug } : {}),
    itemId: item.id,
  };
}

/** Copies the items standing in copied tents. Returns old → new item ids. */
export function copyItems(d: Project, source: Project, footprintIdMap: ReadonlyMap<string, string>, newId: () => string): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of source.items) {
    const fp = footprintIdMap.get(item.footprintId);
    if (!fp) continue;
    const id = newId();
    map.set(item.id, id);
    d.items.push({ ...structuredClone(item), id, footprintId: fp });
  }
  return map;
}
