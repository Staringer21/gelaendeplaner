import { describe, expect, it } from 'vitest';
import { projectWith, tent } from '../testUtils';
import { BUILTIN_FOOTPRINT_ENTRIES, findFootprintEntry, footprintEntries, footprintSize, validateEntry } from './footprints';

describe('footprint catalog', () => {
  it('has the built-in entries from the plan', () => {
    expect(BUILTIN_FOOTPRINT_ENTRIES.map((e) => [e.name, e.kind, e.width, e.depth])).toEqual([
      ['Zelt 3 × 3', 'tent', 3, 3],
      ['Zelt 6 × 3', 'tent', 6, 3],
      ['Zelt 1,5 × 3', 'tent', 1.5, 3],
      ['Zelt 4 × 8', 'tent', 4, 8],
      ['Stellplatz Foodtruck', 'pitch', 7, 3],
      ['Bühne 8 × 6', 'stage', 8, 6],
      ['Bühnenpodest 2 × 1', 'stage', 2, 1],
      ['Eingangsschleuse', 'special', 4, 2],
      ['Kühlanhänger', 'special', 6, 2.5],
      ['Toilettenwagen', 'special', 6, 2.5],
      ['Toilettenbereich', 'wc', 6, 4],
      ['Lagerbereich', 'storage', 6, 4],
      ['Custom-Bereich', 'custom', 6, 4],
    ]);
    const stage = BUILTIN_FOOTPRINT_ENTRIES.find((e) => e.id === 'builtin:stage-8x6')!;
    expect(stage.consumers).toEqual([
      { name: 'Ton', medium: 'power', demandKw: 11, plug: 32 },
      { name: 'Licht', medium: 'power', demandKw: 22, plug: 32 },
    ]);
    expect(BUILTIN_FOOTPRINT_ENTRIES.every((e) => validateEntry(e).length === 0)).toBe(true);
  });

  it('lists own entries after the built-in ones', () => {
    const p = projectWith([]);
    p.catalogs.footprints.push({ id: 'own', name: 'Pagode 5 × 5', kind: 'tent', width: 5, depth: 5, color: '#ffffff' });
    expect(footprintEntries(p).at(-1)?.id).toBe('own');
    expect(findFootprintEntry(p, 'own')?.width).toBe(5);
  });

  it('uses per-object sizes for pitches only', () => {
    const pitch = tent(0, 0, { kind: 'pitch', catalogId: 'builtin:pitch-foodtruck', size: { width: 9, depth: 2.5 } });
    const tentWithSize = tent(0, 0, { size: { width: 9, depth: 9 } });
    const p = projectWith([pitch, tentWithSize]);
    expect(footprintSize(p, pitch)).toEqual({ width: 9, depth: 2.5 });
    expect(footprintSize(p, tentWithSize)).toEqual({ width: 3, depth: 3 });
  });

  it('validates entries', () => {
    expect(validateEntry({ name: 'Zelt', width: 3, depth: 3, color: '#a0b0c0' })).toEqual([]);
    expect(validateEntry({ name: ' ', width: 0, depth: Number.NaN, color: 'red' })).toEqual([
      'name',
      'width',
      'depth',
      'color',
    ]);
  });
});
