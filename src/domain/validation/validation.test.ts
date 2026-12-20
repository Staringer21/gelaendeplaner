import { describe, expect, it } from 'vitest';
import { projectWith, stand, tent } from '../testUtils';
import { overlapPairs, validateProject } from './index';

describe('overlapPairs', () => {
  it('finds overlaps above 0.01 m² and ignores touching or tiny ones', () => {
    const p = projectWith([
      tent(0, 0, { id: 'a' }),
      tent(2.9, 0, { id: 'b' }), // overlaps a by 0.1 x 3 = 0.3 m²
      tent(0, 3, { id: 'c' }), // touches a
      tent(-2.999, 3, { id: 'd' }), // overlaps c by 0.001 x 3 = 0.003 m²
    ]);
    expect(overlapPairs(p)).toEqual([['a', 'b']]);
  });
});

describe('validateProject', () => {
  it('lists errors before warnings before hints', () => {
    const p = projectWith(
      [tent(0, 0, { id: 'a' }), tent(2.5, 0, { id: 'b' }), tent(20, 0, { id: 'c' }), tent(30, 0, { id: 'd' })],
      [stand('s1', ['c', 'd'], 'Getrennt'), stand('s2', ['a'])],
    );
    expect(validateProject(p).map((i) => [i.code, i.level])).toEqual([
      ['stand-disconnected', 'error'],
      ['overlap', 'warning'],
      ['stand-unnamed', 'warning'],
    ]);
  });

  it('notes the residual gap of a ring as a hint', () => {
    const p = projectWith([]);
    p.fences = [
      { id: 'a', start: [0, 0], direction: 0, count: 3, rollers: [], startJoinsFenceId: 'b', endJoinsFenceId: 'b' },
      { id: 'b', start: [10.5, 0], direction: Math.PI * 0.9, count: 3, rollers: [], startJoinsFenceId: 'a', endJoinsFenceId: 'a' },
    ];
    const issues = validateProject(p);
    expect(issues.map((i) => [i.code, i.level])).toEqual([['fence-gap', 'info']]);
    expect(issues[0]!.value).toBeGreaterThan(0.02);
  });

  it('is empty for a clean plan', () => {
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(3, 0, { id: 'b' })], [stand('s', ['a', 'b'], 'Ok')]);
    expect(validateProject(p)).toEqual([]);
  });
});
