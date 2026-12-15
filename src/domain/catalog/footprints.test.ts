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
    ]);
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
