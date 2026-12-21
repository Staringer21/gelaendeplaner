import { SCHEMA_VERSION } from '../domain/project';
import { foodTruckConsumer } from '../domain/network/editing';
import { emptyPermit } from '../domain/permit/sheet';
import { isColor, nextStandColor } from '../domain/stands/colors';
import { SAFETY } from '../domain/config';
import { closestOnSegment, elementPitch, runEnd } from '../domain/fences/geometry';
import { defaultArrow, snapArrow } from '../domain/safety/exits';
import type { FenceRun, Vec2 } from '../domain/types';
import { ZONE_COLOR } from '../domain/catalog/footprints';
import { nextZoneName } from '../domain/zones/zones';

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
  // Schema 8 (permit plan changes): escape routes and exits become one kind of object. A route
  // becomes an exit with a corridor; a point exit on a fence opens that fence element (two if it
  // was wider than one element), any other point exit gets a short corridor in its escape direction.
  // Fences may be marked as Außenbegrenzung, signs attached to footprints, WC areas join the kinds.
  7: (doc) => {
    const raw = Array.isArray(doc.safety) ? (doc.safety as RawDocument[]) : [];
    const fences = Array.isArray(doc.fences) ? (doc.fences as unknown as FenceRun[]) : [];
    const L = Number((doc.settings as RawDocument | undefined)?.fenceElementLength) || 3.5;
    const safety = raw.map((o) => {
      if (o.type === 'route') {
        const points = (o.points as Vec2[] | undefined) ?? [];
        return { id: o.id, type: 'exit', form: 'corridor', name: o.name ?? '', points, width: o.width, arrow: defaultArrow(points) };
      }
      if (o.type === 'exit' && !('form' in o)) return migrateExit(o, fences, L);
      return o;
    });
    return { ...doc, schemaVersion: 8, safety };
  },
  // Schema 9 (Sonderbereiche): the rectangular WC areas become Toilettenbereiche with an editable
  // outline (their rectangle as four corners, so items keep their places). Every zone is a named
  // stand, so a loose WC area gets a stand of its own and unnamed ones a default name.
  8: (doc) => migrateZones(doc),
  // Schema 10: items in zones may follow slanted edges (`skew`), stands and stages get a Betreiber
  // (`operator`). Both are optional, old documents stay as they are.
  9: (doc) => ({ ...doc, schemaVersion: 10 }),
};

/** Schema 8 → 9: WC footprints get an outline and a named stand. */
function migrateZones(doc: RawDocument): RawDocument {
  const footprints = Array.isArray(doc.footprints) ? (doc.footprints as RawDocument[]) : [];
  const stands = Array.isArray(doc.stands) ? (doc.stands as RawDocument[]).map((s) => ({ ...s })) : [];
  const own = ((doc.catalogs as RawDocument | undefined)?.footprints as RawDocument[] | undefined) ?? [];
  const names = () => stands.map((s) => s.name as string | undefined);
  const migrated = footprints.map((f) => {
    if (f.kind !== 'wc') return f;
    const entry = own.find((e) => e.id === f.catalogId);
    const size = (f.size as { width: number; depth: number } | undefined) ?? {
      width: Number(entry?.width) || 6,
      depth: Number(entry?.depth) || 4,
    };
    const w = size.width / 2;
    const d = size.depth / 2;
    const { size: _size, ...rest } = f;
    void _size;
    const zone: RawDocument = { ...rest, outline: [[-w, -d], [w, -d], [w, d], [-w, d]] };
    if (!zone.standId) {
      const standId = `${String(f.id)}-zone`;
      zone.standId = standId;
      stands.push({ id: standId, kind: 'wc', name: nextZoneName('wc', names()), footprintIds: [f.id], referenceFootprintId: f.id, color: ZONE_COLOR.wc });
    }
    return zone;
  });
  for (const s of stands) if (s.kind === 'wc' && !String(s.name ?? '').trim()) s.name = nextZoneName('wc', names());
  return { ...doc, schemaVersion: 9, footprints: migrated, stands };
}

/** A schema-7 point exit as a fence exit (if it sits on a fence) or as a short corridor. */
function migrateExit(o: RawDocument, fences: FenceRun[], L: number): RawDocument {
  const position = o.position as Vec2;
  const direction = Number(o.direction) || 0;
  const width = Number(o.width) || SAFETY.minWidth;
  let best: { run: FenceRun; along: number; dist: number } | null = null;
  for (const run of fences) {
    const end = runEnd(run, L);
    const c = closestOnSegment(position, run.start, end);
    if (c.dist <= width / 2 + SAFETY.exitOnFence && (!best || c.dist < best.dist)) {
      best = { run, along: c.t * Math.hypot(end[0] - run.start[0], end[1] - run.start[1]), dist: c.dist };
    }
  }
  if (best) {
    const { run } = best;
    const count: 1 | 2 = width > L + 0.01 && run.count > 1 ? 2 : 1;
    const centre = Math.floor(best.along / elementPitch(L));
    const elementIndex = Math.min(run.count - count, Math.max(0, count === 2 ? Math.round(best.along / elementPitch(L)) - 1 : centre));
    const left = run.direction + Math.PI / 2;
    const side = Math.cos(left) * Math.cos(direction) + Math.sin(left) * Math.sin(direction) >= 0 ? 1 : -1;
    return { id: o.id, type: 'exit', form: 'fence', name: o.name ?? '', runId: run.id, elementIndex, count, side };
  }
  const d: Vec2 = [Math.cos(direction), Math.sin(direction)];
  const end: Vec2 = [position[0] + d[0] * SAFETY.migratedCorridor, position[1] + d[1] * SAFETY.migratedCorridor];
  return { id: o.id, type: 'exit', form: 'corridor', name: o.name ?? '', points: [position, end], width, arrow: snapArrow(direction) };
}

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
