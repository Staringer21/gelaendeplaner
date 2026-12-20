import type { ConsumerTemplate, Footprint, FootprintCatalogEntry, Project, Stand, Vec2, ZoneKind } from '../types';
import { isZoneKind, pointsBox } from '../zones/zones';

/** Default colour of stages (loose stage areas and new stages). */
export const STAGE_COLOR = '#8e44ad';

/** Fixed colours of the zones (Sonderbereiche). */
export const ZONE_COLOR: Record<ZoneKind, string> = { wc: '#5c9ead', storage: '#a68a64', custom: '#9a8fb8' };
export const WC_COLOR = ZONE_COLOR.wc;

/** Catalog entry of each zone kind; zones are drawn, not placed, so these never show in the catalog. */
export const ZONE_ENTRY_ID: Record<ZoneKind, string> = { wc: 'builtin:wc-area', storage: 'builtin:zone-storage', custom: 'builtin:zone-custom' };

/**
 * Built-in tent, pitch, stage and special-structure entries. They cannot be changed or deleted; their ids are stable
 * because projects reference them.
 */
export const BUILTIN_FOOTPRINT_ENTRIES: readonly FootprintCatalogEntry[] = [
  { id: 'builtin:tent-3x3', name: 'Zelt 3 × 3', kind: 'tent', width: 3, depth: 3, color: '#f4a259' },
  { id: 'builtin:tent-6x3', name: 'Zelt 6 × 3', kind: 'tent', width: 6, depth: 3, color: '#e07a5f' },
  { id: 'builtin:tent-1.5x3', name: 'Zelt 1,5 × 3', kind: 'tent', width: 1.5, depth: 3, color: '#f2cc8f' },
  { id: 'builtin:tent-4x8', name: 'Zelt 4 × 8', kind: 'tent', width: 4, depth: 8, color: '#81b29a' },
  { id: 'builtin:pitch-foodtruck', name: 'Stellplatz Foodtruck', kind: 'pitch', width: 7, depth: 3, color: '#5b8fd1', foodTruck: true },
  {
    id: 'builtin:stage-8x6',
    name: 'Bühne 8 × 6',
    kind: 'stage',
    width: 8,
    depth: 6,
    color: STAGE_COLOR,
    consumers: [
      { name: 'Ton', medium: 'power', demandKw: 11, plug: 32 },
      { name: 'Licht', medium: 'power', demandKw: 22, plug: 32 },
    ],
  },
  { id: 'builtin:stage-riser-2x1', name: 'Bühnenpodest 2 × 1', kind: 'stage', width: 2, depth: 1, color: STAGE_COLOR },
  { id: 'builtin:special-entrance', name: 'Eingangsschleuse', kind: 'special', width: 4, depth: 2, color: '#26a69a', symbol: 'arrow' },
  {
    id: 'builtin:special-cooling-trailer',
    name: 'Kühlanhänger',
    kind: 'special',
    width: 6,
    depth: 2.5,
    color: '#4fc3f7',
    consumers: [{ name: 'Kühlanhänger', medium: 'power', demandKw: 3, plug: 16 }],
  },
  {
    id: 'builtin:special-toilet-trailer',
    name: 'Toilettenwagen',
    kind: 'special',
    width: 6,
    depth: 2.5,
    color: '#a1887f',
    consumers: [
      { name: 'Toilettenwagen', medium: 'power', demandKw: 2, plug: 16 },
      { name: 'Toilettenwagen', medium: 'water' },
    ],
  },
  // Zones (schema 9). The id of the Toilettenbereich dates from the WC-Bereich of schema 8.
  { id: ZONE_ENTRY_ID.wc, name: 'Toilettenbereich', kind: 'wc', width: 6, depth: 4, color: ZONE_COLOR.wc },
  { id: ZONE_ENTRY_ID.storage, name: 'Lagerbereich', kind: 'storage', width: 6, depth: 4, color: ZONE_COLOR.storage },
  { id: ZONE_ENTRY_ID.custom, name: 'Custom-Bereich', kind: 'custom', width: 6, depth: 4, color: ZONE_COLOR.custom },
];

/** Kinds that belong to stands; tents and stage areas join with their own kind, a zone is a stand of its own. */
export const isStandKind = (kind: Footprint['kind']): kind is 'tent' | 'stage' | ZoneKind => kind === 'tent' || kind === 'stage' || isZoneKind(kind);

/** Tents form a stand, stage areas a stage, a zone a stand of its kind. */
export const standKindOf = (kind: 'tent' | 'stage' | ZoneKind): Stand['kind'] => (kind === 'tent' ? 'stand' : kind);

/** Stages and zones keep their fixed colour; stands get the next free one. */
export const fixedStandColor = (kind: Stand['kind']): string | undefined =>
  kind === 'stage' ? STAGE_COLOR : kind === 'stand' ? undefined : ZONE_COLOR[kind];

/** Stands and zones are fitted out with items in the stand editor. */
export const isFittable = (kind: Stand['kind']) => kind !== 'stage';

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

/** Pitches, stages and special structures get per-object sizes; tents keep their catalog size, zones their outline. */
export const hasIndividualSize = (kind: Footprint['kind']) => kind !== 'tent' && !isZoneKind(kind);

/** Effective size: a zone's outline box, the per-object override where allowed, else the catalog size. */
export function footprintSize(project: Project, fp: Footprint): { width: number; depth: number } {
  if (fp.outline && fp.outline.length >= 3) {
    const [x0, y0, x1, y1] = pointsBox(fp.outline);
    return { width: x1 - x0, depth: y1 - y0 };
  }
  if (fp.size && hasIndividualSize(fp.kind)) return fp.size;
  const e = entryOf(project, fp);
  return { width: e.width, depth: e.depth };
}

export const footprintsUsingEntry = (project: Project, entryId: string) =>
  project.footprints.filter((f) => f.catalogId === entryId);

/** Sensible bounds for catalog and per-object sizes, in metres. */
export const SIZE_LIMITS = { min: 0.1, max: 200 } as const;

export type EntryProblem = 'name' | 'width' | 'depth' | 'color' | 'consumers';

/** Checks a catalog entry draft; returns the invalid fields. */
export function validateEntry(e: Pick<FootprintCatalogEntry, 'name' | 'width' | 'depth' | 'color' | 'consumers'>): EntryProblem[] {
  const problems: EntryProblem[] = [];
  if (e.name.trim() === '') problems.push('name');
  const sizeOk = (v: number) => Number.isFinite(v) && v >= SIZE_LIMITS.min && v <= SIZE_LIMITS.max;
  if (!sizeOk(e.width)) problems.push('width');
  if (!sizeOk(e.depth)) problems.push('depth');
  if (!/^#[0-9a-f]{6}$/i.test(e.color)) problems.push('color');
  if (e.consumers?.some((c) => !validConsumerTemplate(c))) problems.push('consumers');
  return problems;
}

export function validConsumerTemplate(c: ConsumerTemplate): boolean {
  if (typeof c.name !== 'string' || c.name.trim() === '') return false;
  if (c.medium === 'water') return c.demandKw === undefined && c.plug === undefined;
  if (c.medium !== 'power') return false;
  if (c.demandKw !== undefined && !(Number.isFinite(c.demandKw) && c.demandKw >= 0 && c.demandKw <= 1000)) return false;
  return c.plug === undefined || c.plug === 16 || c.plug === 32;
}

/** Keeps only the fields that belong to the entry's kind (drafts, imports). */
export function cleanEntry<T extends Omit<FootprintCatalogEntry, 'id'>>(e: T): T {
  const out: T = { ...e, name: e.name.trim() };
  if (e.kind !== 'pitch' || !e.foodTruck) delete out.foodTruck;
  const consumers = e.kind === 'stage' || e.kind === 'special' ? (e.consumers ?? []) : [];
  if (consumers.length) {
    out.consumers = consumers.map((c) =>
      c.medium === 'water'
        ? { name: c.name.trim(), medium: 'water' }
        : {
            name: c.name.trim(),
            medium: 'power',
            ...(c.demandKw !== undefined ? { demandKw: c.demandKw } : {}),
            ...(c.plug ? { plug: c.plug } : {}),
          },
    );
  } else delete out.consumers;
  if (e.kind !== 'special' || e.symbol !== 'arrow') delete out.symbol;
  return out;
}

/**
 * Local positions of the catalog consumers of a footprint: spread along its back edge (local +y
 * is the front, so the back is -y), slightly inside.
 */
export function templatePositions(width: number, depth: number, count: number): Vec2[] {
  const inset = Math.min(0.3, depth / 4);
  return Array.from({ length: count }, (_, i) => [-width / 2 + (width * (i + 1)) / (count + 1), -depth / 2 + inset] as Vec2);
}
