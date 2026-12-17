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
      footprints: [
        entry,
        { ...entry, width: -1 },
        { ...entry, kind: 'tower' },
        { ...entry, kind: 'stage', consumers: [{ name: '', medium: 'power' }] },
        'nonsense',
      ],
    });
    expect(parseCatalog(text)).toEqual({ footprints: [entry], skipped: 4 });
  });

  it('keeps stages and special structures with their consumers and symbol', () => {
    const stage = { ...entry, id: 'st', kind: 'stage', consumers: [{ name: ' Ton ', medium: 'power', demandKw: 11, plug: 32 }] };
    const gate = { ...entry, id: 'g', kind: 'special', symbol: 'arrow', foodTruck: true, consumers: [{ name: 'WC', medium: 'water', plug: 16 }] };
    const text = JSON.stringify({ format: 'gelaendeplaner-catalog', version: 1, footprints: [stage, gate] });
    expect(parseCatalog(text).footprints).toEqual([
      { ...entry, id: 'st', kind: 'stage', consumers: [{ name: 'Ton', medium: 'power', demandKw: 11, plug: 32 }] },
      // Fields of other kinds are dropped; water consumers carry no plug.
      { ...entry, id: 'g', kind: 'special', symbol: 'arrow', consumers: [{ name: 'WC', medium: 'water' }] },
    ]);
  });

  it.each([
    ['{', 'invalid-json'],
    ['{"format":"other","version":1,"footprints":[]}', 'not-a-catalog'],
    ['{"format":"gelaendeplaner-catalog","version":99,"footprints":[]}', 'newer-version'],
  ])('rejects %s', (text, reason) => {
    expect(() => parseCatalog(text)).toThrow(expect.objectContaining({ reason }) as unknown as CatalogFileError);
  });
});
