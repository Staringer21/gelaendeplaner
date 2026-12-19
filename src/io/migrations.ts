import { SCHEMA_VERSION } from '../domain/project';
import { foodTruckConsumer } from '../domain/network/editing';
import { emptyPermit } from '../domain/permit/sheet';
import { isColor, nextStandColor } from '../domain/stands/colors';

export type RawDocument = Record<string, unknown>;

/** Upgrades a document from version `n` (the key) to `n + 1`. */
export type Migration = (doc: RawDocument) => RawDocument;

/**
 * Migration chain. Add an entry for every schema change, keyed by the version it upgrades from:
 *   1: (doc) => ({ ...doc, schemaVersion: 2, newField: ... }),
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  // Schema 2 (stage 4 changes): stands get a colour (tents are grey unless in a stand) and an
  // optional position lock.
  1: (doc) => {
    const stands: { color: string }[] = [];
    const raw = Array.isArray(doc.stands) ? (doc.stands as RawDocument[]) : [];
    for (const s of raw) stands.push({ ...s, color: isColor(s.color) ? s.color : nextStandColor(stands) } as { color: string });
    return { ...doc, schemaVersion: 2, stands };
  },
  // Schema 3 (stage 5, power network): consumers can be anchored to a footprint, cables can follow
  // other cables, pitch entries can be food-truck pitches. Existing food-truck pitches get their
  // automatic CEE 16 A consumer; older documents have no network objects yet.
  2: (doc) => {
    const footprints = Array.isArray(doc.footprints) ? (doc.footprints as RawDocument[]) : [];
    const nodes = Array.isArray(doc.nodes) ? [...(doc.nodes as RawDocument[])] : [];
    const catalogs = (doc.catalogs ?? {}) as { footprints?: RawDocument[] };
    const truckEntries = new Set(['builtin:pitch-foodtruck', ...(catalogs.footprints ?? []).filter((e) => e.foodTruck).map((e) => e.id)]);
    for (const f of footprints) {
      if (f.kind !== 'pitch' || !truckEntries.has(f.catalogId as string)) continue;
      nodes.push({ ...foodTruckConsumer(crypto.randomUUID(), f.id as string) });
    }
    return { ...doc, schemaVersion: 3, nodes };
  },
  // Schema 4 (stage 7): item consumers link to their item via `node.itemId` only, so the unused
  // `item.consumerNodeId` goes; free areas may carry a per-object `size`. Nothing else changes.
  3: (doc) => {
    const items = Array.isArray(doc.items) ? (doc.items as RawDocument[]) : [];
    return {
      ...doc,
      schemaVersion: 4,
      items: items.map((i) => {
        const { consumerNodeId: _drop, ...rest } = i;
        void _drop;
        return rest;
      }),
    };
  },
  // Schema 5 (stage 8): stages and special structures join the footprint catalog (the separate,
  // never used `stages`/`specials` catalogs go); the item display threshold became a per-device
  // setting. Entries may bring consumers, consumers may come from the catalog, fences can be locked.
  4: (doc) => {
    const { stages: _stages, specials: _specials, ...catalogs } = (doc.catalogs ?? {}) as RawDocument;
    const { itemMinZoomResolution: _zoom, ...settings } = (doc.settings ?? {}) as RawDocument;
    void _stages;
    void _specials;
    void _zoom;
    return { ...doc, schemaVersion: 5, catalogs, settings };
  },
  // Schema 6 (stage 11, permit plans): title block data and plan sheets; older documents start
  // with an empty title block and no sheets.
  5: (doc) => ({ ...doc, schemaVersion: 6, permit: emptyPermit() }),
  // Schema 7 (stage 12, safety objects): no safety objects yet; stands and areas may carry staff.
  // The former `permit.info.staff` (all Mitwirkende) stays as the "further Mitwirkende" surcharge,
  // so the printed total does not change.
  6: (doc) => ({ ...doc, schemaVersion: 7, safety: [] }),
};

export type MigrationErrorReason = 'missing-version' | 'newer-version' | 'missing-migration';

export class MigrationError extends Error {
  readonly reason: MigrationErrorReason;
  readonly version: unknown;

  constructor(reason: MigrationErrorReason, version: unknown) {
    super(`Cannot migrate project document (${reason}, version ${String(version)})`);
    this.name = 'MigrationError';
    this.reason = reason;
    this.version = version;
  }
}

/** Runs migrations step by step until the document has the target schema version. */
export function migrateDocument(
  doc: RawDocument,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  target: number = SCHEMA_VERSION,
): RawDocument {
  let current = doc;
  const initial = current.schemaVersion;
  if (typeof initial !== 'number' || !Number.isInteger(initial) || initial < 1) {
    throw new MigrationError('missing-version', initial);
  }
  let version = initial;
  if (version > target) throw new MigrationError('newer-version', version);

  while (version < target) {
    const step = migrations[version];
    if (!step) throw new MigrationError('missing-migration', version);
    current = step(current);
    if (current.schemaVersion !== version + 1) {
      throw new Error(`Migration from version ${version} did not set schemaVersion ${version + 1}`);
    }
    version += 1;
  }
  return current;
}
