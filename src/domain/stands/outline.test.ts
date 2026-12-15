import { describe, expect, it } from 'vitest';
import { makeShape } from '../footprints/shapes';
import { unionOutline } from './outline';

const sq = (id: string, x: number, y: number) => makeShape(id, { center: [x, y], rotation: 0 }, 3, 3);

describe('unionOutline', () => {
  it('merges touching tents into one polygon', () => {
    const out = unionOutline([sq('a', 0, 0), sq('b', 3, 0)]);
    expect(out).toHaveLength(1);
    const xs = out[0]![0]!.map((c) => c[0]);
    expect(Math.min(...xs)).toBeCloseTo(-1.5, 9);
    expect(Math.max(...xs)).toBeCloseTo(4.5, 9);
  });

  it('keeps separate parts apart', () => {
    expect(unionOutline([sq('a', 0, 0), sq('b', 10, 0)])).toHaveLength(2);
  });

  it('returns nothing for no tents', () => {
    expect(unionOutline([])).toEqual([]);
  });
});
