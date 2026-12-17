import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { projectWith, stand, tent } from '../testUtils';
import type { CeeRating, ConsumerNode, NetworkNode, NetworkSegment, Project, Vec2 } from '../types';
import { validateProject } from '../validation';
import { applyDirect, applyDistributor, applyParallel, checkStart, planCable, type CableEnd, type LinePlan } from './cables';
import { assignConsumer, consumerOwnerId, deleteNetwork, normalizeNetwork, ownerAt, setOutletCounts } from './editing';
import {
  buildNetworkIndex,
  cableLength,
  loadBelowKw,
  maxPowerKw,
  networkIndex,
  outletLoads,
  polylineLength,
  reachesSource,
} from './graph';
import { followedLength, hitNetwork } from './hit';
import { cableSummary, ownerConsumers } from './report';

let ids = 0;
const newId = () => `n${++ids}`;

const source = (id: string, at: Vec2, ratings: CeeRating[]): NetworkNode => ({
  id,
  medium: 'power',
  type: 'source',
  position: at,
  outlets: ratings.map((rating, i) => ({ id: `${id}-o${i}`, rating })),
});
const distributor = (id: string, at: Vec2, input: CeeRating, ratings: CeeRating[]): NetworkNode => ({
  id,
  medium: 'power',
  type: 'distributor',
  position: at,
  inputRating: input,
  outlets: ratings.map((rating, i) => ({ id: `${id}-o${i}`, rating })),
});
const consumer = (id: string, at: Vec2, kw?: number, plug: CeeRating = 16, extra: Partial<ConsumerNode> = {}): ConsumerNode => ({
  id,
  medium: 'power',
  type: 'consumer',
  name: id,
  position: at,
  plug,
  ...(kw !== undefined ? { demandKw: kw } : {}),
  ...extra,
});
const cable = (id: string, from: string, outlet: number, to: string, vertices: Vec2[] = [], extra: Partial<NetworkSegment> = {}): NetworkSegment => ({
  id,
  medium: 'power',
  from: { nodeId: from, outletId: `${from}-o${outlet}` },
  to: { nodeId: to },
  vertices,
  ...extra,
});

function net(nodes: NetworkNode[], segments: NetworkSegment[] = [], base: Project = projectWith([])): Project {
  return { ...base, nodes, segments };
}

const node = (nodeId: string): CableEnd => ({ kind: 'node', nodeId });
const line = (p: Project, segmentId: string, at: number): CableEnd => {
  const r = networkIndex(p).routes.get(segmentId)!;
  let walked = 0;
  for (let i = 1; i < r.length; i++) {
    const d = Math.hypot(r[i]![0] - r[i - 1]![0], r[i]![1] - r[i - 1]![1]);
    if (walked + d >= at) {
      const t = (at - walked) / d;
      return { kind: 'line', segmentId, at, point: [r[i - 1]![0] + (r[i]![0] - r[i - 1]![0]) * t, r[i - 1]![1] + (r[i]![1] - r[i - 1]![1]) * t] };
    }
    walked += d;
  }
  throw new Error('outside');
};

describe('power basics', () => {
  it('computes CEE maximum power at 400 V three-phase', () => {
    expect(maxPowerKw(16)).toBeCloseTo(11.09, 2);
    expect(maxPowerKw(32)).toBeCloseTo(22.17, 2);
  });

  it('rounds cable lengths up to half metres without allowance', () => {
    expect(cableLength(10)).toBe(10);
    expect(cableLength(10.01)).toBe(10.5);
    expect(cableLength(10.6)).toBe(11);
  });
});

describe('cable rules', () => {
  const base = () =>
    net([source('S', [0, 0], [32, 16]), consumer('A', [10, 0], 5), consumer('B', [0, 10], 3, 32), distributor('D', [5, 5], 32, [16, 16, 16])]);

  it('outlet → consumer: new cable on the fitting outlet', () => {
    const r = planCable(base(), node('S'), node('A'), [[5, 1]]);
    expect(r).toMatchObject({ ok: true, plan: { kind: 'direct', feed: { nodeId: 'S', outletId: 'S-o1' }, target: 'A', vertices: [[5, 1]], adapter: false } });
  });

  it('consumer → outlet: same cable, vertices in power-flow order', () => {
    const r = planCable(base(), node('A'), node('S'), [[8, 1], [3, 1]]);
    expect(r).toMatchObject({ ok: true, plan: { feed: { nodeId: 'S' }, target: 'A', vertices: [[3, 1], [8, 1]] } });
  });

  it('uses another free outlet with an adapter if no fitting one is left', () => {
    const p = net(base().nodes, [cable('c1', 'S', 0, 'B')]);
    const r = planCable(p, node('S'), node('A'), []);
    expect(r).toMatchObject({ ok: true, plan: { feed: { outletId: 'S-o1' }, adapter: false } });
    const p2 = net(base().nodes, [cable('c1', 'S', 1, 'A')]);
    expect(planCable(p2, node('B'), node('S'), [])).toMatchObject({ ok: true, plan: { feed: { outletId: 'S-o0' }, adapter: false } });
    const p3 = net(base().nodes, [cable('c1', 'S', 0, 'B')]);
    const c = consumer('C', [3, 3], 2, 32);
    expect(planCable(net([...p3.nodes, c], p3.segments), node('C'), node('S'), [])).toMatchObject({
      ok: true,
      plan: { feed: { outletId: 'S-o1' }, adapter: true },
    });
  });

  it('refuses outlet → outlet, consumer → consumer, line → line, outlet → line', () => {
    const p = net([...base().nodes, source('T', [20, 0], [16])], [cable('c1', 'S', 1, 'A')]);
    expect(planCable(p, node('S'), node('T'), [])).toEqual({ ok: false, reason: 'two-feeds' });
    expect(planCable(p, node('A'), node('B'), [])).toEqual({ ok: false, reason: 'two-consumers' });
    expect(planCable(p, line(p, 'c1', 2), line(p, 'c1', 6), [])).toEqual({ ok: false, reason: 'two-lines' });
    expect(planCable(p, node('T'), line(p, 'c1', 5), [])).toEqual({ ok: false, reason: 'feed-to-line' });
  });

  it('refuses occupied outlets and connected consumers', () => {
    const p = net([source('S', [0, 0], [16]), consumer('A', [10, 0], 5), consumer('B', [0, 10], 3)], [cable('c1', 'S', 0, 'A')]);
    expect(planCable(p, node('B'), node('S'), [])).toEqual({ ok: false, reason: 'no-free-outlet' });
    expect(checkStart(p, node('S'))).toBe('no-free-outlet');
    expect(planCable(net([...p.nodes, source('T', [5, 5], [16])], p.segments), node('T'), node('A'), [])).toEqual({
      ok: false,
      reason: 'already-connected',
    });
    expect(checkStart(p, node('A'))).toBe('already-connected');
  });

  it('a distributor is fed by a source and feeds consumers; no loops', () => {
    const p = base();
    expect(planCable(p, node('D'), node('S'), [])).toMatchObject({ ok: true, plan: { feed: { nodeId: 'S', outletId: 'S-o0' }, target: 'D' } });
    expect(planCable(p, node('D'), node('A'), [])).toMatchObject({ ok: true, plan: { feed: { nodeId: 'D' }, target: 'A' } });
    const loop = net([...p.nodes, distributor('E', [8, 8], 16, [16])], [cable('c1', 'D', 0, 'E')]);
    expect(planCable(loop, node('E'), node('D'), [])).toEqual({ ok: false, reason: 'cycle' });
  });

  it('consumer → line offers parallel to the source and a distributor', () => {
    const p = net(base().nodes, [cable('c1', 'S', 1, 'A', [[5, 0]])]);
    const r = planCable(p, node('B'), line(p, 'c1', 4), [[0, 5]]);
    expect(r).toMatchObject({
      ok: true,
      plan: { kind: 'line', target: 'B', vertices: [[0, 5]], parallel: { ok: true, feed: { nodeId: 'S', outletId: 'S-o0' }, follows: ['c1'] } },
    });
    // line → consumer gives the same plan.
    const r2 = planCable(p, line(p, 'c1', 4), node('B'), [[0, 5]]);
    expect(r2).toMatchObject({ ok: true, plan: { kind: 'line', target: 'B', vertices: [[0, 5]] } });
  });

  it('parallel needs a fitting free outlet upstream', () => {
    const p = net([source('S', [0, 0], [16]), consumer('A', [10, 0], 5), consumer('B', [5, 5], 2)], [cable('c1', 'S', 0, 'A')]);
    const r = planCable(p, node('B'), line(p, 'c1', 5), []);
    expect(r).toMatchObject({ ok: true, plan: { parallel: { ok: false, reason: 'no-free-outlet' } } });
  });

  it('parallel walks up past full distributors', () => {
    const p = net(
      [source('S', [0, 0], [32, 16]), distributor('D', [10, 0], 32, [16]), consumer('A', [20, 0], 5), consumer('B', [15, 5], 2)],
      [cable('c1', 'S', 0, 'D'), cable('c2', 'D', 0, 'A')],
    );
    const r = planCable(p, node('B'), line(p, 'c2', 5), []);
    expect(r).toMatchObject({ ok: true, plan: { parallel: { ok: true, feed: { nodeId: 'S', outletId: 'S-o1' }, follows: ['c1', 'c2'] } } });
    const after = produce(p, (d) => {
      applyParallel(d, (r as { plan: LinePlan }).plan, 'c3');
    });
    const ix = buildNetworkIndex(after);
    expect(ix.followsValid.get('c3')).toBe(true);
    expect(ix.routes.get('c3')).toEqual([[0, 0], [10, 0], [15, 0], [15, 5]]);
    expect(reachesSource(ix, 'B')).toBe(true);
  });

  it('a parallel cable lies on its line; the bundle is hit as the line', () => {
    const p = net(
      [source('S', [0, 0], [32, 16]), distributor('D', [10, 0], 32, [16]), consumer('A', [20, 0], 5), consumer('B', [15, 5], 2)],
      [cable('c1', 'S', 0, 'D'), cable('c2', 'D', 0, 'A')],
    );
    const r = planCable(p, node('B'), line(p, 'c2', 5), []);
    const after = produce(p, (d) => {
      applyParallel(d, (r as { plan: LinePlan }).plan, 'c3');
    });
    expect(followedLength(after, 'c3')).toBe(15);
    // On the shared part the followed cables win, on its own part the parallel cable.
    expect(hitNetwork(after, [5, 0], 0.5)).toMatchObject({ kind: 'segment', segmentId: 'c1' });
    expect(hitNetwork(after, [12, 0], 0.5)).toMatchObject({ kind: 'segment', segmentId: 'c2' });
    expect(hitNetwork(after, [15, 3], 0.5)).toMatchObject({ kind: 'segment', segmentId: 'c3' });
  });

  it('inserting a distributor splits the line and keeps followers', () => {
    const p = net([...base().nodes, consumer('C', [-5, 2], 1)], [
      cable('c1', 'S', 0, 'B', [[0, 4]]),
      cable('f', 'S', 1, 'A', [[3, 9]], { follows: { segmentIds: ['c1'], at: 8 } }),
    ]);
    // c1 runs (0,0) → (0,4) → (0,10); f follows it to (0,8) and turns off.
    const r = planCable(p, node('C'), line(p, 'c1', 2), []);
    expect(r.ok).toBe(true);
    const after = produce(p, (d) => {
      applyDistributor(d, (r as { plan: LinePlan }).plan, {
        distributor: 'X',
        rest: 'c1b',
        cable: 'c4',
        outlets: ['x0', 'x1', 'x2'],
      });
    });
    const x = after.nodes.find((n) => n.id === 'X')!;
    expect(x).toMatchObject({ type: 'distributor', position: [0, 2], inputRating: 32, outlets: [{ rating: 32 }, { rating: 16 }, { rating: 16 }] });
    const ix = buildNetworkIndex(after);
    expect(ix.routes.get('c1')).toEqual([[0, 0], [0, 2]]);
    expect(ix.routes.get('c1b')).toEqual([[0, 2], [0, 4], [0, 10]]);
    expect(after.segments.find((s) => s.id === 'f')!.follows).toEqual({ segmentIds: ['c1', 'c1b'], at: 6 });
    expect(ix.routes.get('f')).toEqual([[0, 0], [0, 2], [0, 4], [0, 8], [3, 9], [10, 0]]);
  });
});

describe('loads and checks', () => {
  const p = net(
    [source('S', [0, 0], [16, 32]), distributor('D', [10, 0], 32, [16, 16]), consumer('A', [20, 0], 8), consumer('B', [20, 5], 6), consumer('C', [0, 9], 4, 32), consumer('E', [5, 9], 0, 16, { off: true })],
    [cable('c1', 'S', 1, 'D'), cable('c2', 'D', 0, 'A'), cable('c3', 'D', 1, 'B'), cable('c4', 'S', 0, 'C')],
  );

  it('sums loads below outlets and distributors', () => {
    const ix = networkIndex(p);
    expect(loadBelowKw(ix, 'D')).toBe(14);
    const loads = outletLoads(ix, 'S');
    expect(loads.map((l) => l.loadKw)).toEqual([4, 14]);
    expect(loads[1]!.utilization).toBeCloseTo(14 / maxPowerKw(32));
  });

  it('reports overloads, adapters, unconnected consumers and missing demand', () => {
    const over = produce(p, (d) => {
      (d.nodes.find((n) => n.id === 'A') as ConsumerNode).demandKw = 12;
    });
    const codes = validateProject(over).map((i) => `${i.code}:${i.nodeIds?.join()}`);
    expect(codes).toContain('outlet-overload:D');
    expect(codes).toContain('adapter:C');
    expect(codes).not.toContain('distributor-overload:D');
    const free = net([...p.nodes, consumer('F', [1, 1])], p.segments);
    const codes2 = validateProject(free).map((i) => `${i.code}:${i.nodeIds?.join()}`);
    expect(codes2).toContain('consumer-unconnected:F');
    expect(codes2).toContain('consumer-no-demand:F');
    expect(codes2).not.toContain('consumer-unconnected:E');
  });

  it('lists cables with rounded lengths, distributors and adapters', () => {
    const s = cableSummary(p);
    expect(s.rows.find((r) => r.segmentId === 'c1')).toMatchObject({ rating: 32, length: 10 });
    expect(s.byType).toEqual([
      { rating: 32, count: 1, length: 10 },
      { rating: 16, count: 3, length: 10 + 11.5 + 9 },
    ]);
    expect(s.distributors).toEqual([{ inputRating: 32, outlets: '2×16 A', count: 1 }]);
    expect(s.adapters).toEqual([{ plug: 32, outlet: 16, count: 1 }]);
    expect(polylineLength([[0, 0], [3, 4]])).toBe(5);
  });
});

describe('keeping the network consistent', () => {
  it('food-truck pitches get one consumer; it goes with the pitch', () => {
    const pitch = tent(0, 0, { id: 'p1', kind: 'pitch', catalogId: 'builtin:pitch-foodtruck' });
    const before = projectWith([pitch]);
    const withTruck = produce(before, (d) => normalizeNetwork(d, before, newId));
    const truck = withTruck.nodes.find((n) => n.type === 'consumer' && n.foodTruck) as ConsumerNode;
    expect(truck).toMatchObject({ plug: 16, anchor: { footprintId: 'p1' } });
    expect(produce(withTruck, (d) => normalizeNetwork(d, withTruck, newId))).toBe(withTruck);
    const gone = produce(withTruck, (d) => {
      d.footprints = [];
      normalizeNetwork(d, withTruck, newId);
    });
    expect(gone.nodes).toEqual([]);
  });

  it('consumers of a deleted tent become free at their place; dangling cables go', () => {
    const t = tent(10, 10, { id: 't1' });
    const before = net(
      [source('S', [0, 0], [16]), { ...consumer('A', [0, 0], 3), position: undefined, anchor: { footprintId: 't1', local: [1, 0] } }],
      [cable('c1', 'S', 0, 'A')],
      projectWith([t], [stand('s1', ['t1'], 'Bar')]),
    );
    expect(networkIndex(before).positions.get('A')).toEqual([11, 10]);
    const after = produce(before, (d) => {
      d.footprints = [];
      d.stands = [];
      normalizeNetwork(d, before, newId);
    });
    expect(after.nodes.find((n) => n.id === 'A')).toMatchObject({ position: [11, 10] });
    expect(after.segments).toHaveLength(1);
    const noSource = produce(after, (d) => {
      deleteNetwork(d, ['S'], []);
      normalizeNetwork(d, after, newId);
    });
    expect(noSource.segments).toEqual([]);
  });

  it('parallel cables keep their line when the followed cable is deleted', () => {
    const before = net(
      [source('S', [0, 0], [16, 16]), consumer('A', [10, 0], 3), consumer('B', [5, 5], 2)],
      [cable('c1', 'S', 0, 'A', [[5, 0]]), cable('c2', 'S', 1, 'B', [], { follows: { segmentIds: ['c1'], at: 5 } })],
    );
    const after = produce(before, (d) => {
      deleteNetwork(d, [], ['c1']);
      normalizeNetwork(d, before, newId);
    });
    expect(after.segments).toEqual([{ ...cable('c2', 'S', 1, 'B'), vertices: [[5, 0]] }]);
  });

  it('assigns a consumer to a stand and moves it with the stand', () => {
    const p = net([consumer('A', [1, 0.5], 2)], [], projectWith([tent(0, 0, { id: 't1' })], [stand('s1', ['t1'], 'Bar')]));
    const assigned = produce(p, (d) => assignConsumer(d, 'A', 's1'));
    expect(assigned.nodes[0]).toMatchObject({ anchor: { footprintId: 't1', local: [1, 0.5] } });
    const moved = produce(assigned, (d) => {
      d.footprints[0]!.placement.center = [100, 0];
    });
    expect(networkIndex(moved).positions.get('A')).toEqual([101, 0.5]);
    expect(ownerConsumers(moved, 's1', 'power')).toEqual({ count: 1, kw: 2 });
    const freed = produce(moved, (d) => assignConsumer(d, 'A', null));
    expect(freed.nodes[0]).toMatchObject({ position: [101, 0.5] });
  });

  it('changes outlet counts but keeps used outlets', () => {
    const p = net([source('S', [0, 0], [32, 16, 16]), consumer('A', [1, 0], 1)], [cable('c1', 'S', 2, 'A')]);
    const more = produce(p, (d) => {
      expect(setOutletCounts(d, 'S', 2, 1, newId)).toBe(true);
    });
    const s = more.nodes[0] as Extract<NetworkNode, { type: 'source' }>;
    expect(s.outlets.map((o) => o.rating)).toEqual([32, 32, 16]);
    expect(s.outlets.some((o) => o.id === 'S-o2')).toBe(true);
    produce(p, (d) => {
      expect(setOutletCounts(d, 'S', 1, 0, newId)).toBe(false);
    });
  });

  it('applies a direct plan', () => {
    const p = net([source('S', [0, 0], [16]), consumer('A', [10, 0], 3)]);
    const r = planCable(p, node('S'), node('A'), []);
    const after = produce(p, (d) => {
      if (r.ok && r.plan.kind === 'direct') applyDirect(d, r.plan, 'c1');
    });
    expect(after.segments).toEqual([cable('c1', 'S', 0, 'A')]);
  });
});

describe('water network', () => {
  const tap = (id: string, at: Vec2, count = 2): NetworkNode => ({
    id,
    medium: 'water',
    type: 'source',
    position: at,
    outlets: Array.from({ length: count }, (_, i) => ({ id: `${id}-o${i}` })),
  });
  const sink = (id: string, at: Vec2): ConsumerNode => ({ id, medium: 'water', type: 'consumer', name: id, position: at });
  const hose = (id: string, from: string, outlet: number, to: string, vertices: Vec2[] = []): NetworkSegment => ({
    ...cable(id, from, outlet, to, vertices),
    medium: 'water',
  });

  it('connects taps and consumers with hoses; no loads, plugs or adapters', () => {
    const p = net([tap('W', [0, 0]), sink('A', [10, 0]), sink('B', [5, 5])]);
    const r = planCable(p, node('W'), node('A'), []);
    expect(r).toMatchObject({ ok: true, plan: { kind: 'direct', medium: 'water', feed: { nodeId: 'W', outletId: 'W-o0' } } });
    const after = produce(p, (d) => {
      applyDirect(d, (r as { plan: Parameters<typeof applyDirect>[1] }).plan, 'h1');
    });
    const codes = validateProject(after).map((i) => i.code);
    expect(codes).toEqual(['consumer-unconnected']); // only B; no demand or adapter rules for water
    expect(cableSummary(after, 'water')).toMatchObject({ rows: [{ segmentId: 'h1', length: 10 }], byType: [{ count: 1, length: 10 }] });
    expect(cableSummary(after, 'power').rows).toEqual([]);
  });

  it('never connects power and water', () => {
    const p = net([tap('W', [0, 0]), consumer('A', [10, 0], 1)]);
    expect(planCable(p, node('W'), node('A'), [])).toEqual({ ok: false, reason: 'medium' });
  });

  it('a distributor on a hose is a Y piece with two outlets; parallel hoses work too', () => {
    const p = net([tap('W', [0, 0]), sink('A', [10, 0]), sink('B', [5, 5])], [hose('h1', 'W', 0, 'A')]);
    const r = planCable(p, node('B'), line(p, 'h1', 5), []);
    expect(r).toMatchObject({ ok: true, plan: { parallel: { ok: true, feed: { nodeId: 'W', outletId: 'W-o1' }, follows: ['h1'] } } });
    const split = produce(p, (d) => {
      applyDistributor(d, (r as { plan: LinePlan }).plan, { distributor: 'D', rest: 'h2', cable: 'h3', outlets: ['D-o0', 'D-o1', 'D-o2'] });
    });
    const d = split.nodes.find((n) => n.id === 'D')!;
    expect(d).toMatchObject({ medium: 'water', type: 'distributor', outlets: [{ id: 'D-o0' }, { id: 'D-o1' }] });
    expect(d).not.toHaveProperty('inputRating');
    expect(cableSummary(split, 'water').distributors).toEqual([{ outlets: '2 Abgänge', count: 1 }]);
    expect(validateProject(split)).toEqual([]);
  });

  it('hits only the network of the given medium', () => {
    const p = net([tap('W', [0, 0]), source('S', [0.2, 0], [16])]);
    expect(hitNetwork(p, [0.1, 0], 1, new Set(), 'water')).toMatchObject({ nodeId: 'W' });
    expect(hitNetwork(p, [0.1, 0], 1, new Set(), 'power')).toMatchObject({ nodeId: 'S' });
  });

  it('a consumer placed on a pitch belongs to it and moves with it', () => {
    const base = projectWith([tent(0, 0, { id: 'p1', kind: 'pitch', catalogId: 'builtin:pitch-foodtruck' })]);
    const p = net([sink('A', [1, 0.5])], [], base);
    expect(ownerAt(p, [1, 0.5])).toBe('p1');
    const assigned = produce(p, (d) => assignConsumer(d, 'A', 'p1'));
    expect(consumerOwnerId(assigned, assigned.nodes[0]!)).toBe('p1');
    expect(ownerConsumers(assigned, 'p1', 'water')).toEqual({ count: 1, kw: 0 });
    const moved = produce(assigned, (d) => {
      d.footprints[0]!.placement.center = [50, 0];
    });
    expect(networkIndex(moved).positions.get('A')).toEqual([51, 0.5]);
  });
});
