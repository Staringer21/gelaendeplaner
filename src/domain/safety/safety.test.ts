import { describe, expect, it } from 'vitest';
import { applyRunGeometry, dragFreeEnd, reverseChain } from '../fences/editing';
import { projectWith, stand, tent } from '../testUtils';
import type { CorridorExit, FenceExit, FenceRun, Project, SafetyObject, SafetySymbol } from '../types';
import { safetyIssues } from '../validation/safety';
import { attachAt, pruneAttachedSymbols, symbolOwnerId, symbolPosition } from './attach';
import { countableWidth, exitCapacity, personCount, staffCount, widthProof } from './capacity';
import { defaultArrow, exitGeometry, fenceElementAt, planFenceExit, pruneFenceExits, snapArrow } from './exits';
import { corridorBand, hitSafety, polygonArea, polygonCentroid, polylineCrossings, rotateSafety, safetyMidpoints, translateSafety, withVertices } from './geometry';

const corridor = (id: string, points: [number, number][], width = 3, name = ''): CorridorExit => ({
  id,
  type: 'exit',
  form: 'corridor',
  name,
  points,
  width,
  arrow: defaultArrow(points),
});
/** A short corridor at x, y: enough for width-proof tests. */
const exit = (id: string, x: number, y: number, width: number, name = '') => corridor(id, [[x, y], [x, y + 3]], width, name);
const fenceExit = (id: string, runId: string, elementIndex: number, count: 1 | 2 = 1, side: 1 | -1 = 1): FenceExit => ({
  id,
  type: 'exit',
  form: 'fence',
  name: '',
  runId,
  elementIndex,
  count,
  side,
});
const symbol = (id: string, kind: SafetySymbol['kind'], x: number, y: number): SafetySymbol => ({ id, type: 'symbol', kind, position: [x, y], note: '' });
/** A straight fence along the x axis from x0 with `count` elements of 3.50 m. */
const fence = (id: string, x0: number, y: number, count: number): FenceRun => ({ id, start: [x0, y], direction: 0, count, rollers: [] });

function withSafety(objects: SafetyObject[], p: Project = projectWith([])): Project {
  p.safety = objects;
  return p;
}

const codes = (p: Project) => safetyIssues(p).map((i) => i.code);

describe('widths after VStättVO', () => {
  it('counts whole 0.60 m steps from 1.20 m on', () => {
    expect(countableWidth(1.1)).toBe(0);
    expect(countableWidth(1.2)).toBe(1.2);
    expect(countableWidth(1.7)).toBe(1.2);
    expect(countableWidth(1.8)).toBe(1.8);
    expect(countableWidth(2.4)).toBe(2.4);
    expect(countableWidth(3.59)).toBe(3);
  });

  it('allows 600 persons per 1.20 m', () => {
    expect(exitCapacity(1.2)).toBe(600);
    expect(exitCapacity(1.8)).toBe(900);
    expect(exitCapacity(2.5)).toBe(1200);
    expect(exitCapacity(1)).toBe(0);
  });
});

describe('head counts', () => {
  it('adds the staff of stands and single areas to the surcharge', () => {
    const p = projectWith(
      [tent(0, 0, { id: 'a' }), tent(10, 0, { id: 'pitch', kind: 'pitch', catalogId: 'builtin:pitch-foodtruck', staff: 3 }), tent(20, 0, { id: 'loose', staff: 9 })],
      [{ ...stand('s', ['a'], 'Crêpes'), staff: 4 }],
    );
    p.permit.info.staff = 20;
    p.permit.info.visitors = 1000;
    // A loose tent has no staff of its own (only stands, stages, pitches and special structures).
    expect(staffCount(p)).toEqual({ objects: 7, extra: 20, total: 27 });
    expect(personCount(p)).toEqual({ visitors: 1000, staff: { objects: 7, extra: 20, total: 27 }, total: 1027 });
  });
});

describe('widthProof', () => {
  it('spreads the persons over the exits in proportion to their capacity', () => {
    const p = withSafety([exit('b', 0, 0, 1.2, 'Ausgang 2'), exit('a', 0, 0, 2.4, 'Ausgang 1'), exit('c', 0, 0, 1.2, 'Ausgang 10')]);
    p.permit.info.visitors = 1001;
    const proof = widthProof(p);
    expect(proof.rows.map((r) => [r.name, r.capacity, r.persons])).toEqual([
      ['Ausgang 1', 1200, 501],
      ['Ausgang 2', 600, 250],
      ['Ausgang 10', 600, 250],
    ]);
    expect(proof).toMatchObject({ persons: 1001, capacity: 2400, ok: true });
  });

  it('fails with one exit, too little capacity or an exit below 1.20 m', () => {
    const one = withSafety([exit('a', 0, 0, 3)]);
    expect(widthProof(one)).toMatchObject({ enoughExits: false, ok: false });
    const full = withSafety([exit('a', 0, 0, 1.2), exit('b', 0, 0, 1.2)]);
    full.permit.info.visitors = 1201;
    expect(widthProof(full)).toMatchObject({ capacity: 1200, enoughCapacity: false, ok: false });
    const narrow = withSafety([exit('a', 0, 0, 1), exit('b', 0, 0, 3)]);
    expect(widthProof(narrow).ok).toBe(false);
  });

  it('counts fence exits with the length of their elements', () => {
    const p = withSafety([fenceExit('one', 'f', 0), fenceExit('two', 'f', 4, 2)]);
    p.fences = [fence('f', 0, 0, 8)];
    expect(widthProof(p).rows.map((r) => [r.id, r.width, r.capacity])).toEqual([
      ['one', 3.5, 1500],
      ['two', 7, 3300],
    ]);
  });

  it('counts a corridor through a fence exit once, with the narrower width', () => {
    const p = withSafety([corridor('c', [[1.75, -5], [1.75, 5]], 3, 'Notausgang 1'), fenceExit('f1', 'f', 0), exit('other', 40, 0, 2.4, 'Notausgang 2')]);
    p.fences = [fence('f', 0, 0, 4)];
    const rows = widthProof(p).rows;
    expect(rows.map((r) => [r.id, r.width, r.through])).toEqual([
      ['c', 3, ['f1']],
      ['other', 2.4, []],
    ]);
  });
});

describe('exits', () => {
  it('rounds the arrow to 45° steps, by default along the last section', () => {
    expect(snapArrow(0.7)).toBeCloseTo(Math.PI / 4);
    expect(snapArrow(-Math.PI / 2)).toBeCloseTo((3 * Math.PI) / 2);
    expect(snapArrow(2 * Math.PI - 0.1)).toBe(0);
    expect(defaultArrow([[0, 0], [10, 0], [10, 9]])).toBeCloseTo(Math.PI / 2);
  });

  it('puts the Notausgang sign at the corridor start and the arrow sign at its end', () => {
    const g = exitGeometry(projectWith([]), corridor('c', [[0, 0], [10, 0]], 2))!;
    expect(g).toMatchObject({ sign: [0, 0], arrowAt: [10, 0], width: 2, corridor: true });
  });

  it('opens fence elements, the arrow across the fence', () => {
    const p = projectWith([]);
    p.fences = [fence('f', 0, 0, 4)];
    const g = exitGeometry(p, fenceExit('e', 'f', 1, 2, -1))!;
    expect(g.path).toEqual([[3.5, 0], [10.5, 0]]);
    expect(g.sign).toEqual([7, 0]);
    expect(g.arrowAt).toBeNull();
    expect(g.width).toBe(7);
    expect(g.arrow).toBeCloseTo(-Math.PI / 2);
    expect(exitGeometry(p, fenceExit('gone', 'f', 3, 2))).toBeNull();
  });

  it('hits the element under the pointer with the side facing outwards', () => {
    const p = projectWith([tent(5, 10)]);
    p.fences = [fence('f', 0, 0, 4)];
    // The plan lies north of the fence: outwards is south (right of the run direction).
    expect(fenceElementAt(p, [8, 0.3], 1)).toEqual({ runId: 'f', elementIndex: 2, side: -1 });
    expect(fenceElementAt(p, [8, 3], 1)).toBeNull();
  });

  it('joins a neighbour into one exit of at most two elements', () => {
    const p = withSafety([fenceExit('e', 'f', 1)]);
    p.fences = [fence('f', 0, 0, 6)];
    const hit = (elementIndex: number) => planFenceExit(p, { runId: 'f', elementIndex, side: 1 });
    expect(hit(1)).toEqual({ type: 'existing', id: 'e' });
    expect(hit(0)).toEqual({ type: 'extend', id: 'e', elementIndex: 0 });
    expect(hit(2)).toEqual({ type: 'extend', id: 'e', elementIndex: 1 });
    expect(hit(4)).toEqual({ type: 'new', runId: 'f', elementIndex: 4, side: 1 });
    p.safety = [fenceExit('e', 'f', 1, 2)];
    expect(hit(3)).toEqual({ type: 'new', runId: 'f', elementIndex: 3, side: 1 });
  });

  it('stay on their elements when the fence is edited', () => {
    const p = withSafety([fenceExit('e', 'f', 1, 1, 1)]);
    p.fences = [fence('f', 0, 0, 4)];
    // Pulling the start out by two elements renumbers them; the exit keeps its physical element.
    applyRunGeometry(p, new Map([['f', dragFreeEnd(p.fences[0]!, 'start', [-7, 0], 3.5)]]));
    expect(p.fences[0]!.count).toBe(6);
    expect(p.safety[0]).toMatchObject({ elementIndex: 3, count: 1 });
    // Reversed: counted from the other end, the arrow on the other side.
    reverseChain(p, 'f');
    expect(p.safety[0]).toMatchObject({ elementIndex: 2, side: -1 });
    // Shortened past the exit: it goes.
    applyRunGeometry(p, new Map([['f', { ...p.fences[0]!, count: 2, shift: 0 }]]));
    expect(p.safety).toEqual([]);
  });

  it('go with their fence', () => {
    const p = withSafety([fenceExit('e', 'f', 0), fenceExit('stays', 'g', 0)]);
    p.fences = [fence('g', 0, 10, 2)];
    pruneFenceExits(p);
    expect(p.safety.map((o) => o.id)).toEqual(['stays']);
  });
});

describe('attached extinguishers', () => {
  it('snap to the nearest edge of a stand, stage or pitch and follow it', () => {
    const p = projectWith([tent(0, 0, { id: 't' }), tent(20, 0, { id: 'special', kind: 'special', catalogId: 'builtin:special-entrance' })]);
    const snap = attachAt(p, [1.2, 0.2], 1)!;
    expect(snap.attachment.footprintId).toBe('t');
    expect(snap.position[0]).toBeCloseTo(1.5);
    expect(snap.position[1]).toBeCloseTo(0.2);
    // Special structures carry no extinguishers; far away nothing snaps.
    expect(attachAt(p, [20, 0], 1)).toBeNull();
    expect(attachAt(p, [5, 5], 1)).toBeNull();

    const sign: SafetySymbol = { id: 's', type: 'symbol', kind: 'extinguisherAbc', attached: snap.attachment, note: '' };
    p.safety = [sign];
    p.footprints[0]!.placement = { center: [10, 0], rotation: Math.PI / 2 };
    const at = symbolPosition(p, sign)!;
    expect(at[0]).toBeCloseTo(9.8);
    expect(at[1]).toBeCloseTo(1.5);
    expect(symbolOwnerId(p, sign)).toBe('t');
  });

  it('count for the stand and go with their footprint', () => {
    const p = projectWith([tent(0, 0, { id: 'a' })], [stand('s', ['a'], 'Crêpes')]);
    const sign: SafetySymbol = { id: 'x', type: 'symbol', kind: 'extinguisherF', attached: { footprintId: 'a', local: [1.5, 0] }, note: '' };
    p.safety = [sign, symbol('free', 'extinguisherAbc', 9, 9)];
    expect(symbolOwnerId(p, sign)).toBe('s');
    p.footprints = [];
    pruneAttachedSymbols(p);
    expect(p.safety.map((o) => o.id)).toEqual(['free']);
  });
});

describe('geometry', () => {
  it('measures and centres polygons', () => {
    const sq: [number, number][] = [[0, 0], [4, 0], [4, 2], [0, 2]];
    expect(polygonArea(sq)).toBe(8);
    expect(polygonCentroid(sq)).toEqual([2, 1]);
  });

  it('builds the corridor band with flat ends', () => {
    const [ring] = corridorBand(corridor('r', [[0, 0], [10, 0]], 2));
    const xs = ring!.map((c) => c[0]);
    const ys = ring!.map((c) => c[1]);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([0, 10, -1, 1]);
  });

  it('finds crossings of polylines', () => {
    expect(polylineCrossings([[0, 0], [10, 0]], [[5, -5], [5, 5]])).toEqual([[5, 0]]);
    expect(polylineCrossings([[0, 0], [10, 0]], [[0, 1], [10, 1]])).toEqual([]);
  });

  it('moves, turns and reshapes objects; fence exits and attached signs stay', () => {
    const c = corridor('c', [[1, 0], [3, 0]], 2);
    expect(translateSafety(c, [1, 2]).points).toEqual([[2, 2], [4, 2]]);
    const turned = rotateSafety(c, [0, 0], Math.PI / 2);
    expect(turned.points[1]![0]).toBeCloseTo(0);
    expect(turned.points[1]![1]).toBeCloseTo(3);
    expect(turned.arrow).toBeCloseTo(Math.PI / 2);
    expect(safetyMidpoints(c)).toEqual([{ at: [2, 0], index: 1 }]);
    expect(withVertices(c, [[0, 0], [5, 5], [10, 0]]).points).toHaveLength(3);
    const f = fenceExit('f', 'run', 0);
    expect(translateSafety(f, [5, 5])).toBe(f);
    const attached: SafetySymbol = { id: 'a', type: 'symbol', kind: 'extinguisherAbc', attached: { footprintId: 't', local: [0, 0] }, note: '' };
    expect(translateSafety(attached, [5, 5])).toBe(attached);
  });

  it('hits point objects before corridors, areas only on their outline or name', () => {
    const p = withSafety([
      { id: 'area', type: 'area', kind: 'besucher', name: '', points: [[-20, -20], [20, -20], [20, 20], [-20, 20]] },
      corridor('r', [[-10, 0], [10, 0]], 4),
      symbol('s', 'firstAid', 3, 1),
      { id: 'b', type: 'boundary', points: [[-30, -30], [30, -30]] },
    ]);
    expect(hitSafety(p, [3.2, 1], 0.1)).toBe('s');
    expect(hitSafety(p, [-5, 1.5], 0.1)).toBe('r');
    // The exit sign at the corridor start counts like a point object.
    expect(hitSafety(p, [-10.5, 0.5], 0.1)).toBe('r');
    expect(hitSafety(p, [-5, 10], 0.1)).toBeNull();
    expect(hitSafety(p, [-19.95, 10], 0.1)).toBe('area');
    expect(hitSafety(p, [0, -29.95], 0.1)).toBe('b');
  });
});

describe('safety rules', () => {
  it('stays quiet without escape planning', () => {
    expect(codes(projectWith([tent(0, 0)]))).toEqual([]);
  });

  it('asks for two exits once visitors are entered', () => {
    const p = withSafety([]);
    p.permit.info.visitors = 100;
    expect(codes(p)).toEqual(['exits-few']);
    p.safety = [exit('a', 0, 0, 2.4), exit('b', 50, 0, 2.4)];
    expect(codes(p)).toEqual([]);
  });

  it('reports narrow exits and missing capacity', () => {
    const p = withSafety([exit('a', 0, 0, 1), exit('b', 50, 0, 1.2)]);
    p.permit.info.visitors = 700;
    expect(codes(p).sort()).toEqual(['exit-capacity', 'exit-narrow']);
  });

  it('finds tents in a corridor and in a fire lane', () => {
    const p = withSafety(
      [
        corridor('r', [[-10, 0], [10, 0]], 3),
        { id: 'lane', type: 'area', kind: 'freihalte', name: '', points: [[20, -5], [30, -5], [30, 5], [20, 5]] },
        exit('b', 0, -50, 2.4),
      ],
      projectWith([tent(0, 2, { id: 'in-route' }), tent(25, 0, { id: 'in-lane' }), tent(0, 10, { id: 'free' })]),
    );
    const issues = safetyIssues(p);
    expect(issues.map((i) => [i.code, i.footprintIds])).toEqual([
      ['exit-blocked', ['in-route']],
      ['area-blocked', ['in-lane']],
    ]);
  });

  it('needs a fence exit where a corridor crosses a fence', () => {
    const p = withSafety([corridor('r', [[0, -10], [0, 10]]), exit('b', 50, 0, 2.4), exit('c', 60, 0, 2.4)]);
    p.fences = [fence('f', -7, 0, 4)];
    expect(codes(p)).toEqual(['exit-fence']);
    // Element 1 spans x = -3.5 … 0: the corridor at x = 0 passes through its end.
    p.safety.push(fenceExit('gate', 'f', 1));
    expect(codes(p)).toEqual([]);
  });

  it('wants a cable bridge where a cable crosses a corridor', () => {
    const p = withSafety([corridor('r', [[0, -10], [0, 10]]), exit('a', 50, 0, 2.4), exit('b', 60, 0, 2.4)]);
    p.nodes = [
      { id: 'src', type: 'source', medium: 'power', position: [-10, 0], outlets: [{ id: 'o', rating: 16 }] },
      { id: 'c', type: 'consumer', medium: 'power', name: 'Licht', position: [10, 0], demandKw: 1, plug: 16 },
    ];
    p.segments = [{ id: 'k', medium: 'power', from: { nodeId: 'src', outletId: 'o' }, to: { nodeId: 'c' }, vertices: [] }];
    expect(safetyIssues(p).map((i) => [i.code, i.segmentIds])).toEqual([['cable-exit', ['k']]]);
    p.safety.push(symbol('kb', 'cableBridge', 1, 1));
    expect(codes(p)).toEqual([]);
  });

  it('wants an extinguisher within 10 m of a fireplace or gas bottles, attached ones count too', () => {
    const p = withSafety(
      [symbol('grill', 'fireplace', 0, 0), symbol('gas', 'gas', 100, 0), symbol('ext', 'extinguisherAbc', 8, 0)],
      projectWith([tent(95, 0, { id: 't' })]),
    );
    expect(safetyIssues(p).map((i) => [i.code, i.safetyIds])).toEqual([['fire-no-extinguisher', ['gas']]]);
    p.safety.push({ id: 'att', type: 'symbol', kind: 'extinguisherCo2', attached: { footprintId: 't', local: [1.5, 0] }, note: '' });
    expect(codes(p)).toEqual([]);
  });
});
