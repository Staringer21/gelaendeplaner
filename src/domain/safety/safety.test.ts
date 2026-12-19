import { describe, expect, it } from 'vitest';
import { projectWith, stand, tent } from '../testUtils';
import type { EscapeRoute, Project, SafetyExit, SafetyObject, SafetySymbol } from '../types';
import { safetyIssues } from '../validation/safety';
import { countableWidth, exitCapacity, personCount, staffCount, widthProof } from './capacity';
import { hitSafety, polygonArea, polygonCentroid, polylineCrossings, rotateSafety, routeBand, safetyMidpoints, translateSafety, withVertices } from './geometry';

const exit = (id: string, x: number, y: number, width: number, name = ''): SafetyExit => ({
  id,
  type: 'exit',
  kind: 'notausgang',
  name,
  position: [x, y],
  direction: 0,
  width,
});
const route = (id: string, points: [number, number][], width = 3): EscapeRoute => ({ id, type: 'route', name: '', points, width });
const symbol = (id: string, kind: SafetySymbol['kind'], x: number, y: number): SafetySymbol => ({ id, type: 'symbol', kind, position: [x, y], note: '' });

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
});

describe('geometry', () => {
  it('measures and centres polygons', () => {
    const sq: [number, number][] = [[0, 0], [4, 0], [4, 2], [0, 2]];
    expect(polygonArea(sq)).toBe(8);
    expect(polygonCentroid(sq)).toEqual([2, 1]);
  });

  it('builds the route band with flat ends', () => {
    const [ring] = routeBand(route('r', [[0, 0], [10, 0]], 2));
    const xs = ring!.map((c) => c[0]);
    const ys = ring!.map((c) => c[1]);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([0, 10, -1, 1]);
  });

  it('finds crossings of polylines', () => {
    expect(polylineCrossings([[0, 0], [10, 0]], [[5, -5], [5, 5]])).toEqual([[5, 0]]);
    expect(polylineCrossings([[0, 0], [10, 0]], [[0, 1], [10, 1]])).toEqual([]);
  });

  it('moves, turns and reshapes objects', () => {
    const e = exit('e', 1, 0, 2);
    expect(translateSafety(e, [1, 2]).position).toEqual([2, 2]);
    const turned = rotateSafety(e, [0, 0], Math.PI / 2);
    expect(turned.position[0]).toBeCloseTo(0);
    expect(turned.position[1]).toBeCloseTo(1);
    expect(turned.direction).toBeCloseTo(Math.PI / 2);
    const r = route('r', [[0, 0], [10, 0]]);
    expect(safetyMidpoints(r)).toEqual([{ at: [5, 0], index: 1 }]);
    expect(withVertices(r, [[0, 0], [5, 5], [10, 0]]).points).toHaveLength(3);
  });

  it('hits point objects before routes, areas only on their outline or name', () => {
    const p = withSafety([
      { id: 'area', type: 'area', kind: 'besucher', name: '', points: [[-20, -20], [20, -20], [20, 20], [-20, 20]] },
      route('r', [[-10, 0], [10, 0]], 4),
      symbol('s', 'firstAid', 3, 1),
    ]);
    expect(hitSafety(p, [3.2, 1], 0.1)).toBe('s');
    expect(hitSafety(p, [-5, 1.5], 0.1)).toBe('r');
    expect(hitSafety(p, [-5, 10], 0.1)).toBeNull();
    expect(hitSafety(p, [-19.95, 10], 0.1)).toBe('area');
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

  it('reports narrow routes and exits and missing capacity', () => {
    const p = withSafety([route('r', [[0, 0], [10, 0]], 1), exit('a', 0, 0, 1), exit('b', 50, 0, 1.2)]);
    p.permit.info.visitors = 700;
    expect(codes(p).sort()).toEqual(['exit-capacity', 'exit-narrow', 'route-narrow']);
  });

  it('finds tents in a route and in a fire lane', () => {
    const p = withSafety(
      [
        route('r', [[-10, 0], [10, 0]], 3),
        { id: 'lane', type: 'area', kind: 'freihalte', name: '', points: [[20, -5], [30, -5], [30, 5], [20, 5]] },
        exit('a', 0, 50, 2.4),
        exit('b', 0, -50, 2.4),
      ],
      projectWith([tent(0, 2, { id: 'in-route' }), tent(25, 0, { id: 'in-lane' }), tent(0, 10, { id: 'free' })]),
    );
    const issues = safetyIssues(p);
    expect(issues.map((i) => [i.code, i.footprintIds])).toEqual([
      ['route-blocked', ['in-route']],
      ['area-blocked', ['in-lane']],
    ]);
  });

  it('needs an exit where a route crosses a fence', () => {
    const p = withSafety([route('r', [[0, -10], [0, 10]]), exit('b', 50, 0, 2.4), exit('c', 60, 0, 2.4)]);
    p.fences = [{ id: 'f', start: [-7, 0], direction: 0, count: 4, rollers: [] }];
    expect(codes(p)).toEqual(['route-fence']);
    p.safety.push(exit('gate', 0.5, 0, 2.4));
    expect(codes(p)).toEqual([]);
  });

  it('wants a cable bridge where a cable crosses a route', () => {
    const p = withSafety([route('r', [[0, -10], [0, 10]]), exit('a', 50, 0, 2.4), exit('b', 60, 0, 2.4)]);
    p.nodes = [
      { id: 'src', type: 'source', medium: 'power', position: [-10, 0], outlets: [{ id: 'o', rating: 16 }] },
      { id: 'c', type: 'consumer', medium: 'power', name: 'Licht', position: [10, 0], demandKw: 1, plug: 16 },
    ];
    p.segments = [{ id: 'k', medium: 'power', from: { nodeId: 'src', outletId: 'o' }, to: { nodeId: 'c' }, vertices: [] }];
    expect(safetyIssues(p).map((i) => [i.code, i.segmentIds])).toEqual([['cable-route', ['k']]]);
    p.safety.push(symbol('kb', 'cableBridge', 1, 1));
    expect(codes(p)).toEqual([]);
  });

  it('wants an extinguisher within 10 m of a fireplace or gas bottles', () => {
    const p = withSafety([symbol('grill', 'fireplace', 0, 0), symbol('gas', 'gas', 100, 0), symbol('ext', 'extinguisherAbc', 8, 0)]);
    expect(safetyIssues(p).map((i) => [i.code, i.safetyIds])).toEqual([['fire-no-extinguisher', ['gas']]]);
  });
});
