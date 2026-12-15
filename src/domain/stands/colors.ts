import type { Stand } from '../types';

/** Loose tents are drawn in this neutral grey; tents of a stand take the stand's colour. */
export const LOOSE_TENT_COLOR = '#9e9e9e';

/** Stand colours: saturated enough to stand out on the aerial image and against each other. */
export const STAND_PALETTE = [
  '#e07a5f',
  '#3d85c6',
  '#81b29a',
  '#f2cc8f',
  '#9c6ade',
  '#e6a23c',
  '#4db6ac',
  '#d6619e',
  '#8d6e63',
  '#aed581',
  '#5c6bc0',
  '#ff8a65',
] as const;

/** The palette colour used by the fewest stands (first one on a tie). */
export function nextStandColor(stands: readonly Pick<Stand, 'color'>[]): string {
  const uses = new Map<string, number>(STAND_PALETTE.map((c) => [c, 0]));
  for (const s of stands) if (uses.has(s.color)) uses.set(s.color, uses.get(s.color)! + 1);
  let best: string = STAND_PALETTE[0];
  for (const c of STAND_PALETTE) if (uses.get(c)! < uses.get(best)!) best = c;
  return best;
}

/** Valid colour value: #rrggbb. */
export const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
