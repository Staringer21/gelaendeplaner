import { cleanEntry, validateEntry } from '../domain/catalog/footprints';
import type { ConsumerTemplate, FootprintCatalogEntry } from '../domain/types';

/** Exchange file for own catalog entries (PLAN.md, "Kataloge"). */
export const CATALOG_FORMAT = 'gelaendeplaner-catalog';
export const CATALOG_VERSION = 1;
export const CATALOG_FILE_EXTENSION = '.katalog.json';

interface CatalogFile {
  format: typeof CATALOG_FORMAT;
  version: number;
  footprints: FootprintCatalogEntry[];
}

export class CatalogFileError extends Error {
  readonly reason: 'invalid-json' | 'not-a-catalog' | 'newer-version';
  constructor(reason: CatalogFileError['reason']) {
    super(reason);
    this.name = 'CatalogFileError';
    this.reason = reason;
  }
}

export function serializeCatalog(footprints: FootprintCatalogEntry[]): string {
  const file: CatalogFile = { format: CATALOG_FORMAT, version: CATALOG_VERSION, footprints };
  return JSON.stringify(file, null, 2);
}

/** Parses a catalog file; invalid entries are skipped and counted. */
export function parseCatalog(text: string): { footprints: FootprintCatalogEntry[]; skipped: number } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new CatalogFileError('invalid-json');
  }
  const file = raw as Partial<CatalogFile> | null;
  if (!file || typeof file !== 'object' || file.format !== CATALOG_FORMAT || !Array.isArray(file.footprints)) {
    throw new CatalogFileError('not-a-catalog');
  }
  if (typeof file.version !== 'number' || file.version > CATALOG_VERSION) throw new CatalogFileError('newer-version');

  const footprints: FootprintCatalogEntry[] = [];
  let skipped = 0;
  for (const e of file.footprints as unknown[]) {
    const entry = toEntry(e);
    if (entry) footprints.push(entry);
    else skipped++;
  }
  return { footprints, skipped };
}

function toEntry(e: unknown): FootprintCatalogEntry | null {
  if (!e || typeof e !== 'object') return null;
  const x = e as Record<string, unknown>;
  if (typeof x.id !== 'string' || typeof x.name !== 'string') return null;
  if (x.kind !== 'tent' && x.kind !== 'pitch' && x.kind !== 'stage' && x.kind !== 'special') return null;
  if (typeof x.width !== 'number' || typeof x.depth !== 'number' || typeof x.color !== 'string') return null;
  const isTemplate = (c: unknown) => !!c && typeof c === 'object' && typeof (c as { name?: unknown }).name === 'string';
  if (x.consumers !== undefined && !(Array.isArray(x.consumers) && x.consumers.every(isTemplate))) return null;
  const entry: FootprintCatalogEntry = cleanEntry({
    id: x.id,
    name: x.name,
    kind: x.kind,
    width: x.width,
    depth: x.depth,
    color: x.color,
    ...(x.foodTruck === true ? { foodTruck: true } : {}),
    ...(x.consumers ? { consumers: x.consumers as ConsumerTemplate[] } : {}),
    ...(x.symbol === 'arrow' ? { symbol: 'arrow' as const } : {}),
  });
  return validateEntry(entry).length === 0 ? entry : null;
}
