import { describe, expect, it } from 'vitest';
import { MIGRATIONS, MigrationError, migrateDocument, type Migration } from './migrations';
import { SCHEMA_VERSION } from '../domain/project';

describe('migrateDocument', () => {
  const chain: Record<number, Migration> = {
    1: (doc) => ({ ...doc, schemaVersion: 2, a: 'added in 2' }),
    2: (doc) => ({ ...doc, schemaVersion: 3, b: `${String(doc.a)} then 3` }),
  };

  it('runs all steps in order', () => {
    expect(migrateDocument({ schemaVersion: 1 }, chain, 3)).toEqual({
      schemaVersion: 3,
      a: 'added in 2',
      b: 'added in 2 then 3',
    });
  });

  it('starts at the document version', () => {
    expect(migrateDocument({ schemaVersion: 2, a: 'x' }, chain, 3)).toEqual({
      schemaVersion: 3,
      a: 'x',
      b: 'x then 3',
    });
  });

  it('leaves current documents untouched', () => {
    const doc = { schemaVersion: 3 };
    expect(migrateDocument(doc, chain, 3)).toBe(doc);
  });

  it.each([
    [{}, 'missing-version'],
    [{ schemaVersion: '1' }, 'missing-version'],
    [{ schemaVersion: 0 }, 'missing-version'],
    [{ schemaVersion: 4 }, 'newer-version'],
  ])('rejects %j with %s', (doc, reason) => {
    expect(() => migrateDocument(doc, chain, 3)).toThrow(
      expect.objectContaining({ reason }) as unknown as MigrationError,
    );
  });

  it('reports a gap in the chain', () => {
    expect(() => migrateDocument({ schemaVersion: 1 }, { 2: chain[2]! }, 3)).toThrow(MigrationError);
  });

  it('rejects a migration that does not bump the version', () => {
    expect(() => migrateDocument({ schemaVersion: 1 }, { 1: (d) => d }, 2)).toThrow(/did not set/);
  });

  it('has a migration for every version below the current one', () => {
    for (let v = 1; v < SCHEMA_VERSION; v++) expect(MIGRATIONS[v]).toBeTypeOf('function');
  });
});

describe('migration 1 → 2', () => {
  it('gives every stand a distinct palette colour and keeps valid ones', () => {
    const doc = MIGRATIONS[1]!({
      schemaVersion: 1,
      stands: [{ id: 'a' }, { id: 'b', color: '#123456' }, { id: 'c', color: 'rot' }],
    });
    const stands = doc.stands as { id: string; color: string }[];
    expect(doc.schemaVersion).toBe(2);
    expect(stands[1]!.color).toBe('#123456');
    expect(stands[0]!.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(stands[2]!.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(stands[2]!.color).not.toBe(stands[0]!.color);
  });
});

describe('migration 2 → 3', () => {
  it('gives food-truck pitches their automatic consumer', () => {
    const doc = MIGRATIONS[2]!({
      schemaVersion: 2,
      catalogs: { footprints: [{ id: 'own', kind: 'pitch', foodTruck: true }] },
      footprints: [
        { id: 'p1', kind: 'pitch', catalogId: 'builtin:pitch-foodtruck' },
        { id: 'p2', kind: 'pitch', catalogId: 'own' },
        { id: 't1', kind: 'tent', catalogId: 'builtin:tent-3x3' },
      ],
      nodes: [],
    });
    expect(doc.schemaVersion).toBe(3);
    expect(doc.nodes).toMatchObject([
      { type: 'consumer', foodTruck: true, plug: 16, anchor: { footprintId: 'p1', local: [0, 0] } },
      { type: 'consumer', foodTruck: true, anchor: { footprintId: 'p2' } },
    ]);
  });
});

describe('migration 3 → 4', () => {
  it('drops the unused item link to its consumer', () => {
    const doc = MIGRATIONS[3]!({ schemaVersion: 3, items: [{ id: 'i1', catalogId: 'x', consumerNodeId: 'n1' }] });
    expect(doc).toEqual({ schemaVersion: 4, items: [{ id: 'i1', catalogId: 'x' }] });
  });
});

describe('migration 4 → 5', () => {
  it('drops the separate stage/special catalogs and the item zoom setting', () => {
    const doc = MIGRATIONS[4]!({
      schemaVersion: 4,
      catalogs: { footprints: [{ id: 'e' }], items: [], stages: [], specials: [] },
      settings: { fenceElementLength: 3.5, itemMinZoomResolution: 0.05, homeView: { center: [0, 0], resolution: 1 } },
    });
    expect(doc).toEqual({
      schemaVersion: 5,
      catalogs: { footprints: [{ id: 'e' }], items: [] },
      settings: { fenceElementLength: 3.5, homeView: { center: [0, 0], resolution: 1 } },
    });
  });
});

describe('migration 5 → 6', () => {
  it('adds an empty title block and no plan sheets', () => {
    const doc = MIGRATIONS[5]!({ schemaVersion: 5, name: 'Fest' });
    expect(doc.schemaVersion).toBe(6);
    expect(doc.name).toBe('Fest');
    expect(doc.permit).toEqual({
      info: expect.objectContaining({ eventName: '', parcel: '', authorEmail: '', fenceHeight: 2 }),
      sheets: [],
    });
  });
});

describe('migration 6 → 7', () => {
  it('adds an empty list of safety objects and keeps the staff count as surcharge', () => {
    const permit = { info: { staff: 40 }, sheets: [] };
    const doc = MIGRATIONS[6]!({ schemaVersion: 6, name: 'Fest', permit });
    expect(doc).toEqual({ schemaVersion: 7, name: 'Fest', permit, safety: [] });
  });
});

describe('migration 7 → 8', () => {
  const settings = { fenceElementLength: 3.5, homeView: { center: [0, 0], resolution: 1 } };
  const fences = [{ id: 'f', start: [0, 0], direction: 0, count: 6, rollers: [] }];

  it('turns escape routes into exits with a corridor', () => {
    const route = { id: 'r', type: 'route', name: 'Weg Nord', points: [[0, 5], [0, 20]], width: 3 };
    const doc = MIGRATIONS[7]!({ schemaVersion: 7, settings, fences, safety: [route] });
    expect(doc.schemaVersion).toBe(8);
    expect(doc.safety).toEqual([{ id: 'r', type: 'exit', form: 'corridor', name: 'Weg Nord', points: [[0, 5], [0, 20]], width: 3, arrow: Math.PI / 2 }]);
  });

  it('opens the fence under a point exit, two elements if it was wider than one', () => {
    const exits = [
      { id: 'a', type: 'exit', kind: 'notausgang', name: 'Notausgang 1', position: [5, 0.3], direction: -Math.PI / 2, width: 2.4 },
      { id: 'b', type: 'exit', kind: 'tor', name: 'Tor 1', position: [17.5, 0], direction: Math.PI / 2, width: 5 },
    ];
    const doc = MIGRATIONS[7]!({ schemaVersion: 7, settings, fences, safety: exits });
    expect(doc.safety).toEqual([
      { id: 'a', type: 'exit', form: 'fence', name: 'Notausgang 1', runId: 'f', elementIndex: 1, count: 1, side: -1 },
      { id: 'b', type: 'exit', form: 'fence', name: 'Tor 1', runId: 'f', elementIndex: 4, count: 2, side: 1 },
    ]);
  });

  it('gives a point exit away from fences a short corridor in its escape direction', () => {
    const exit = { id: 'e', type: 'exit', kind: 'notausgang', name: '', position: [50, 50], direction: 0, width: 2.4 };
    const symbol = { id: 's', type: 'symbol', kind: 'firstAid', position: [1, 1], note: '' };
    const doc = MIGRATIONS[7]!({ schemaVersion: 7, settings, fences, safety: [exit, symbol] });
    expect(doc.safety).toEqual([{ id: 'e', type: 'exit', form: 'corridor', name: '', points: [[50, 50], [53, 50]], width: 2.4, arrow: 0 }, symbol]);
  });
});

describe('migration 8 → 9', () => {
  it('turns WC areas into Toilettenbereiche with their rectangle as outline and a named stand', () => {
    const footprints = [
      { id: 'w', kind: 'wc', catalogId: 'builtin:wc-area', placement: { center: [10, 10], rotation: 0 } },
      { id: 'v', kind: 'wc', catalogId: 'builtin:wc-area', size: { width: 4, depth: 2 }, placement: { center: [30, 10], rotation: 0 }, standId: 's' },
      { id: 't', kind: 'tent', catalogId: 'builtin:tent-3x3', placement: { center: [0, 0], rotation: 0 } },
    ];
    const stands = [{ id: 's', kind: 'wc', footprintIds: ['v'], referenceFootprintId: 'v', color: '#5c9ead' }];
    const doc = MIGRATIONS[8]!({ schemaVersion: 8, footprints, stands, catalogs: { footprints: [], items: [] } });
    expect(doc.schemaVersion).toBe(9);
    const [w, v, t] = doc.footprints as Record<string, unknown>[];
    expect(w).toMatchObject({ outline: [[-3, -2], [3, -2], [3, 2], [-3, 2]], standId: 'w-zone' });
    expect(v).toMatchObject({ outline: [[-2, -1], [2, -1], [2, 1], [-2, 1]], standId: 's' });
    expect(v).not.toHaveProperty('size');
    expect(t).toEqual(footprints[2]);
    expect(doc.stands).toEqual([
      { ...stands[0], name: 'Toilettenbereich 2' },
      { id: 'w-zone', kind: 'wc', name: 'Toilettenbereich 1', footprintIds: ['w'], referenceFootprintId: 'w', color: '#5c9ead' },
    ]);
  });
});

describe('migration 9 → 10', () => {
  it('only raises the version: skew and operator are optional', () => {
    const doc = { schemaVersion: 9, stands: [{ id: 's', kind: 'stand' }], items: [{ id: 'i', quarterTurns: 1 }] };
    expect(MIGRATIONS[9]!(doc)).toEqual({ ...doc, schemaVersion: 10 });
  });
});
