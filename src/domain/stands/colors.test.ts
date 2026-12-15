import { describe, expect, it } from 'vitest';
import { nextStandColor, STAND_PALETTE } from './colors';

describe('nextStandColor', () => {
  it('takes the least used palette colour', () => {
    expect(nextStandColor([])).toBe(STAND_PALETTE[0]);
    expect(nextStandColor([{ color: STAND_PALETTE[0] }])).toBe(STAND_PALETTE[1]);
    const all = STAND_PALETTE.map((color) => ({ color }));
    expect(nextStandColor([...all, { color: STAND_PALETTE[0] }])).toBe(STAND_PALETTE[1]);
  });
});
