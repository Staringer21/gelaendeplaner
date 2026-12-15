import { SCHEMA_VERSION } from '../domain/project';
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
