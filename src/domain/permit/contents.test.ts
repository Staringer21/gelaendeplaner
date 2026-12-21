import { describe, expect, it } from 'vitest';
import { projectWith, stand, tent } from '../testUtils';
import type { PlanSheet } from '../types';
import { headCounts, installations, legendEntries, projectHeadCounts, showsItems } from './contents';

const sheet = (over: Partial<PlanSheet> = {}): PlanSheet => ({
  id: 's',
  name: 'Plan',
  kind: 'belegung',
  paper: 'A1',
  orientation: 'landscape',
  scale: 200,
  center: [0, 0],
  basemap: 'kataster',
  version: '1',
  date: '2026-12-19',
  changes: '',
  ...over,
});

describe('installations', () => {
  it('numbers stages, stands and food trucks only, in this order', () => {
    const p = projectWith(
      [
        tent(0, 0, { id: 'a' }),
        tent(3, 0, { id: 'b' }),
        tent(50, 0, { id: 'loose' }),
        tent(0, 40, { id: 'stage', kind: 'stage', catalogId: 'builtin:stage-8x6' }),
        tent(80, 0, { id: 'pitch', kind: 'pitch', catalogId: 'builtin:pitch-foodtruck', label: 'Burger Bros' }),
        tent(90, 0, { id: 'gate', kind: 'special', catalogId: 'builtin:special-entrance', label: 'Eingang Nord' }),
      ],
      [stand('crepes', ['a', 'b'], 'Crêpes')],
    );
    const list = installations(p);
    expect(list.map((i) => [i.no, i.name, i.kind, i.operator])).toEqual([
      [1, 'Bühne 8 × 6', 'Bühne', 'Eigenbetrieb'],
      [2, 'Crêpes', 'Stand', 'Eigenbetrieb'],
      [3, 'Stellplatz Foodtruck', 'Foodtruck', 'Burger Bros'],
    ]);
    const crepes = list[1]!;
    expect(crepes.size).toBe('6,00 × 3,00 m');
    expect(crepes.anchor).toEqual([1.5, 0]);
    expect(list[0]!.size).toBe('8,00 × 6,00 m');
  });

  it('takes the Betreiber of a stand; an emptied field stays empty', () => {
    const p = projectWith([tent(0, 0, { id: 'a' }), tent(20, 0, { id: 'b' })], [{ ...stand('s', ['a'], 'Bar'), operator: ' Verein ' }, { ...stand('t', ['b'], 'Kasse'), operator: '' }]);
    expect(installations(p).map((i) => i.operator)).toEqual(['Verein', '']);
  });

  it('measures a turned stand along its own axes', () => {
    const r = Math.PI / 6;
    const c = Math.cos(r);
    const sn = Math.sin(r);
    // Two 3 × 3 tents side by side along the turned x axis.
    const p = projectWith([tent(0, 0, { id: 'a', rotation: r }), tent(3 * c, 3 * sn, { id: 'b', rotation: r })], [stand('s', ['a', 'b'], 'Bar')]);
    expect(installations(p)[0]!.size).toBe('6,00 × 3,00 m');
  });

  it('reads each group like text: top row first, then west to east', () => {
    const truck = (id: string, x: number, y: number) => tent(x, y, { id, kind: 'pitch', catalogId: 'builtin:pitch-foodtruck' });
    const p = projectWith([truck('se', 30, 0), truck('sw', 0, 0), truck('n', 10, 50)]);
    expect(installations(p).map((i) => i.id)).toEqual(['n', 'sw', 'se']);
  });

  it('lists attached extinguishers as safety equipment, no items', () => {
    const p = projectWith([tent(0, 0, { id: 't' })], [stand('s', ['t'], 'Bar')]);
    p.items = [{ id: 'i4', catalogId: 'builtin:item-table', footprintId: 't', local: [0, 0], quarterTurns: 0 }];
    p.safety = [
      { id: 'x', type: 'symbol', kind: 'extinguisherF', attached: { footprintId: 't', local: [1.5, 0] }, note: '' },
      { id: 'y', type: 'symbol', kind: 'extinguisherF', attached: { footprintId: 't', local: [-1.5, 0] }, note: '' },
    ];
    expect(installations(p).map((i) => i.safety)).toEqual(['2 × Fettbrandlöscher (Klasse F)']);
  });
});

describe('legend', () => {
  it('lists only what the plan uses', () => {
    const p = projectWith([tent(0, 0)]);
    expect(legendEntries(p, sheet()).map((e) => e.key)).toEqual(['stand', 'building', 'parcel']);
    expect(legendEntries(p, sheet({ basemap: 'none' })).map((e) => e.key)).toEqual(['stand']);
  });

  it('gives the fence height', () => {
    const p = projectWith([]);
    p.fences = [{ id: 'f', start: [0, 0], direction: 0, count: 2, rollers: [{ elementIndex: 0, side: 'start' }], boundary: true }];
    p.permit.info.fenceHeight = 2;
    const texts = legendEntries(p, sheet({ basemap: 'none' })).map((e) => e.text);
    expect(texts).toEqual(['Außenbegrenzung Bauzaun, Höhe 2,00 m', 'Bauzaun-Element beweglich (Tor)']);
  });

  it('shows furniture only on detailed occupancy plans', () => {
    expect(showsItems({ kind: 'belegung', scale: 200 })).toBe(true);
    expect(showsItems({ kind: 'belegung', scale: 500 })).toBe(false);
    expect(showsItems({ kind: 'aussen', scale: 200 })).toBe(false);
  });
});

describe('head counts', () => {
  it('formats visitors, staff and the total', () => {
    expect(headCounts({ visitors: 1240, staff: 85 })).toEqual({ line: '1.240 Besucher & 85 Mitwirkende', total: '1.325 gesamt' });
    expect(headCounts({ visitors: 600 })).toEqual({ line: '600 Besucher & – Mitwirkende', total: '600 gesamt' });
    expect(headCounts({}).total).toBe('');
  });
});

describe('projectHeadCounts', () => {
  it('sums the staff of stands and areas with the surcharge', () => {
    const p = projectWith([tent(0, 0, { id: 'a' })], [{ ...stand('s', ['a'], 'Bar'), staff: 6 }]);
    p.permit.info.visitors = 500;
    expect(projectHeadCounts(p)).toEqual({ line: '500 Besucher & 6 Mitwirkende', total: '506 gesamt' });
    p.permit.info.staff = 10;
    expect(projectHeadCounts(p).line).toBe('500 Besucher & 16 Mitwirkende');
    p.stands[0]!.staff = undefined;
    p.permit.info.staff = undefined;
    expect(projectHeadCounts(p).line).toBe('500 Besucher & – Mitwirkende');
  });
});

describe('legend of safety objects', () => {
  it('lists areas, exits and each used sign once', () => {
    const p = projectWith([]);
    p.safety = [
      { id: 'r', type: 'exit', form: 'corridor', name: '', points: [[0, 0], [5, 0]], width: 3, arrow: 0 },
      { id: 's1', type: 'symbol', kind: 'firstAid', position: [0, 0], note: '' },
      { id: 's2', type: 'symbol', kind: 'extinguisherAbc', position: [0, 0], note: '' },
      { id: 's3', type: 'symbol', kind: 'extinguisherAbc', position: [1, 0], note: '' },
      { id: 'a', type: 'area', kind: 'freihalte', name: '', points: [[0, 0], [1, 0], [1, 1]] },
    ];
    expect(legendEntries(p, sheet({ basemap: 'none' })).map((e) => e.symbol ?? e.key)).toEqual(['areaFreihalte', 'exit', 'exitArrow', 'extinguisherAbc', 'firstAid']);
  });

  it('shows only fences marked as Außenbegrenzung, boundaries and fence exits, no power or water', () => {
    const p = projectWith([]);
    p.fences = [
      { id: 'in', start: [0, 0], direction: 0, count: 2, rollers: [] },
      { id: 'out', start: [0, 10], direction: 0, count: 2, rollers: [{ elementIndex: 0, side: 'start' }] },
    ];
    p.nodes = [{ id: 'src', type: 'source', medium: 'power', position: [0, 0], outlets: [] }];
    const keys = () => legendEntries(p, sheet({ basemap: 'none' })).map((e) => e.key);
    expect(keys()).toEqual([]);
    p.fences[0]!.boundary = true;
    expect(keys()).toEqual(['fence']);
    p.fences[1]!.boundary = true;
    p.safety = [
      { id: 'b', type: 'boundary', points: [[0, 0], [0, 10]] },
      { id: 'e', type: 'exit', form: 'fence', name: '', runId: 'in', elementIndex: 0, count: 1, side: 1 },
    ];
    expect(keys()).toEqual(['fence', 'fenceMovable', 'boundary', 'exitFence']);
  });
});
