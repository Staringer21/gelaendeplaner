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
