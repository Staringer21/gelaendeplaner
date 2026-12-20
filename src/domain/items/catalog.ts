import type { CeeRating, ItemCatalogEntry, ItemInstance, Project, Stand } from '../types';
import { SIZE_LIMITS } from '../catalog/footprints';

/** Built-in item entries; ids are stable because projects reference them. */
export const BUILTIN_ITEM_ENTRIES: readonly ItemCatalogEntry[] = [
  { id: 'builtin:item-table', name: 'Biertisch', width: 2.2, depth: 0.5, symbol: 'table' },
  { id: 'builtin:item-set', name: 'Bierzeltgarnitur', width: 2.2, depth: 1.5, symbol: 'set' },
  { id: 'builtin:item-fridge', name: 'Kühlschrank', width: 0.6, depth: 0.6, symbol: 'fridge', consumer: { demandKw: 0.5, plug: 16 } },
  { id: 'builtin:item-clearance', name: 'Freiraum', width: 1, depth: 3, symbol: 'clearance', clearance: true },
  // Sanitary items (schema 8): only in Toilettenbereiche and Custom-Bereiche.
  { id: 'builtin:item-wc', name: 'WC-Kabine', width: 1.2, depth: 1.2, symbol: 'wc', wc: true },
  { id: 'builtin:item-wc-accessible', name: 'Barrierefreies WC', width: 1.6, depth: 1.6, symbol: 'wc', wc: true },
  { id: 'builtin:item-urinal', name: 'Urinal', width: 1.2, depth: 1.2, symbol: 'wc', wc: true },
  { id: 'builtin:item-sink', name: 'Handwaschbecken', width: 1, depth: 0.6, symbol: 'wc', wc: true },
];

/** Built-in item entries followed by the project's own ones. */
export function itemEntries(project: Project): ItemCatalogEntry[] {
  return [...BUILTIN_ITEM_ENTRIES, ...project.catalogs.items];
}

export function findItemEntry(project: Pick<Project, 'catalogs'>, id: string): ItemCatalogEntry | undefined {
  return BUILTIN_ITEM_ENTRIES.find((e) => e.id === id) ?? project.catalogs.items.find((e) => e.id === id);
}

const MISSING_ITEM: ItemCatalogEntry = { id: 'missing', name: 'Unbekanntes Item', width: 1, depth: 1, symbol: 'box' };

export function itemEntryOf(project: Pick<Project, 'catalogs'>, item: ItemInstance): ItemCatalogEntry {
  return findItemEntry(project, item.catalogId) ?? MISSING_ITEM;
}

/** Effective size: free areas may have their own, everything else uses the catalog size. */
export function itemSize(project: Pick<Project, 'catalogs'>, item: ItemInstance): { width: number; depth: number } {
  const e = itemEntryOf(project, item);
  if (e.clearance && item.size) return item.size;
  return { width: e.width, depth: e.depth };
}

export const itemsUsingEntry = (project: Project, entryId: string) => project.items.filter((i) => i.catalogId === entryId);

export interface ItemEntryDraft {
  name: string;
  width: number;
  depth: number;
  consumer?: { demandKw: number; plug: CeeRating };
}

export type ItemEntryProblem = 'name' | 'width' | 'depth' | 'demand';

export function validateItemEntry(e: ItemEntryDraft): ItemEntryProblem[] {
  const problems: ItemEntryProblem[] = [];
  if (e.name.trim() === '') problems.push('name');
  const sizeOk = (v: number) => Number.isFinite(v) && v >= SIZE_LIMITS.min && v <= SIZE_LIMITS.max;
  if (!sizeOk(e.width)) problems.push('width');
  if (!sizeOk(e.depth)) problems.push('depth');
  if (e.consumer && !(Number.isFinite(e.consumer.demandKw) && e.consumer.demandKw >= 0 && e.consumer.demandKw <= 500)) problems.push('demand');
  return problems;
}

export const isClearance = (e: ItemCatalogEntry) => !!e.clearance;

/**
 * Which items a stand or zone takes: a Custom-Bereich everything; a Toilettenbereich only sanitary
 * items and free areas; stands and Lagerbereiche everything but sanitary items.
 */
export function itemAllowedIn(entry: ItemCatalogEntry, kind: Stand['kind']): boolean {
  if (kind === 'custom') return true;
  if (kind === 'wc') return !!entry.wc || !!entry.clearance;
  return !entry.wc;
}
