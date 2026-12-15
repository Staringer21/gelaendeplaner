import type { Footprint, FootprintCatalogEntry, Project } from '../types';

/**
 * Built-in tent and pitch entries. They cannot be changed or deleted; their ids are stable
 * because projects reference them.
 */
export const BUILTIN_FOOTPRINT_ENTRIES: readonly FootprintCatalogEntry[] = [
  { id: 'builtin:tent-3x3', name: 'Zelt 3 × 3', kind: 'tent', width: 3, depth: 3, color: '#f4a259' },
  { id: 'builtin:tent-6x3', name: 'Zelt 6 × 3', kind: 'tent', width: 6, depth: 3, color: '#e07a5f' },
  { id: 'builtin:tent-1.5x3', name: 'Zelt 1,5 × 3', kind: 'tent', width: 1.5, depth: 3, color: '#f2cc8f' },
  { id: 'builtin:tent-4x8', name: 'Zelt 4 × 8', kind: 'tent', width: 4, depth: 8, color: '#81b29a' },
  { id: 'builtin:pitch-foodtruck', name: 'Stellplatz Foodtruck', kind: 'pitch', width: 7, depth: 3, color: '#5b8fd1', foodTruck: true },
];

export const isBuiltinEntryId = (id: string) => id.startsWith('builtin:');

/** Built-in entries followed by the project's own entries. */
export function footprintEntries(project: Project): FootprintCatalogEntry[] {
  return [...BUILTIN_FOOTPRINT_ENTRIES, ...project.catalogs.footprints];
}

export function findFootprintEntry(project: Project, id: string): FootprintCatalogEntry | undefined {
  return (
    BUILTIN_FOOTPRINT_ENTRIES.find((e) => e.id === id) ?? project.catalogs.footprints.find((e) => e.id === id)
  );
}

/** Fallback for footprints whose catalog entry is missing (e.g. a deleted import). */
const MISSING_ENTRY: FootprintCatalogEntry = {
  id: 'missing',
  name: 'Unbekannter Eintrag',
  kind: 'tent',
  width: 3,
  depth: 3,
  color: '#999999',
};

export function entryOf(project: Project, fp: Footprint): FootprintCatalogEntry {
  return findFootprintEntry(project, fp.catalogId) ?? MISSING_ENTRY;
}

/** Only pitches get per-object sizes in stage 2 (stages and special structures follow in stage 8). */
export const hasIndividualSize = (kind: Footprint['kind']) => kind !== 'tent';

/** Effective size: the per-object override where allowed, else the catalog size. */
export function footprintSize(project: Project, fp: Footprint): { width: number; depth: number } {
  if (fp.size && hasIndividualSize(fp.kind)) return fp.size;
  const e = entryOf(project, fp);
  return { width: e.width, depth: e.depth };
}

export const footprintsUsingEntry = (project: Project, entryId: string) =>
  project.footprints.filter((f) => f.catalogId === entryId);

/** Sensible bounds for catalog and per-object sizes, in metres. */
export const SIZE_LIMITS = { min: 0.1, max: 200 } as const;

export type EntryProblem = 'name' | 'width' | 'depth' | 'color';

/** Checks a catalog entry draft; returns the invalid fields. */
export function validateEntry(e: Pick<FootprintCatalogEntry, 'name' | 'width' | 'depth' | 'color'>): EntryProblem[] {
  const problems: EntryProblem[] = [];
  if (e.name.trim() === '') problems.push('name');
  const sizeOk = (v: number) => Number.isFinite(v) && v >= SIZE_LIMITS.min && v <= SIZE_LIMITS.max;
  if (!sizeOk(e.width)) problems.push('width');
  if (!sizeOk(e.depth)) problems.push('depth');
  if (!/^#[0-9a-f]{6}$/i.test(e.color)) problems.push('color');
  return problems;
}
