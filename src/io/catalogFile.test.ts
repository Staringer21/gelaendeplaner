import { describe, expect, it } from 'vitest';
import { CatalogFileError, parseCatalog, serializeCatalog } from './catalogFile';

const entry = { id: 'e1', name: 'Pagode 5 × 5', kind: 'tent' as const, width: 5, depth: 5, color: '#ffffff' };

describe('catalog file', () => {
  it('round-trips entries', () => {
    expect(parseCatalog(serializeCatalog([entry]))).toEqual({ footprints: [entry], skipped: 0 });
  });

  it('skips invalid entries', () => {
    const text = JSON.stringify({
      format: 'gelaendeplaner-catalog',
      version: 1,
      footprints: [entry, { ...entry, width: -1 }, { ...entry, kind: 'stage' }, 'nonsense'],
    });
    expect(parseCatalog(text)).toEqual({ footprints: [entry], skipped: 3 });
  });

  it.each([
    ['{', 'invalid-json'],
    ['{"format":"other","version":1,"footprints":[]}', 'not-a-catalog'],
    ['{"format":"gelaendeplaner-catalog","version":99,"footprints":[]}', 'newer-version'],
  ])('rejects %s', (text, reason) => {
    expect(() => parseCatalog(text)).toThrow(expect.objectContaining({ reason }) as unknown as CatalogFileError);
  });
});
