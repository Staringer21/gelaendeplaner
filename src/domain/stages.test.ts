import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { cleanEntry, STAGE_COLOR, templatePositions } from './catalog/footprints';
import { assignConsumer, consumerOwnerId, normalizeNetwork, ownerAt } from './network/editing';
import { applyJoin, checkJoin, suggestAttach } from './stands/grouping';
import { projectWith, stand, tent } from './testUtils';
import type { ConsumerNode, NetworkNode, Project, Stand } from './types';
import { stageIssues } from './validation';

const area = (x: number, y: number, id: string) => tent(x, y, { id, kind: 'stage', catalogId: 'builtin:stage-8x6' });
const riser = (x: number, y: number, id: string) => tent(x, y, { id, kind: 'stage', catalogId: 'builtin:stage-riser-2x1' });
const special = (x: number, y: number, id: string) => tent(x, y, { id, kind: 'special', catalogId: 'builtin:special-cooling-trailer' });
const stage = (id: string, footprintIds: string[], name?: string): Stand => ({ ...stand(id, footprintIds, name), kind: 'stage', color: STAGE_COLOR });

const consumer = (id: string, footprintId: string, extra: Partial<ConsumerNode> = {}): ConsumerNode => ({
  id,
  medium: 'power',
  type: 'consumer',
  name: id,
  anchor: { footprintId, local: [0, 0] },
  demandKw: 5,
  plug: 16,
  ...extra,
});
const source = (id: string): NetworkNode => ({ id, medium: 'power', type: 'source', position: [100, 100], outlets: [{ id: `${id}-o`, rating: 32 }] });
const cable = (from: string, to: string) => ({ id: `c-${to}`, medium: 'power' as const, from: { nodeId: from, outletId: `${from}-o` }, to: { nodeId: to }, vertices: [] });

describe('stages', () => {
  it('joins stage areas into a stage, never with tents', () => {
    // Bühne 8 × 6 at x=0, Podest 2 × 1 against its right edge, a tent 3 × 3 against its left edge.
    const p = projectWith([area(0, 0, 'b'), riser(5, 0, 'r'), tent(-5.5, 0, { id: 't' })]);
    expect(checkJoin(p, ['b', 't'])).toEqual({ ok: false, problem: 'mixed' });
    const check = checkJoin(p, ['b', 'r']);
    expect(check).toMatchObject({ ok: true, plan: { kind: 'stage', footprintIds: ['b', 'r'] } });
    const after = produce(p, (d) => {
      if (check.ok) applyJoin(d, check.plan, 'S', 'Hauptbühne');
    });
    expect(after.stands).toEqual([
      { id: 'S', kind: 'stage', name: 'Hauptbühne', footprintIds: ['b', 'r'], referenceFootprintId: 'b', color: STAGE_COLOR },
    ]);
  });

  it('refuses pitches and special structures', () => {
    const p = projectWith([special(0, 0, 'k'), special(6, 0, 'l')]);
    expect(checkJoin(p, ['k', 'l'])).toEqual({ ok: false, problem: 'not-tent' });
  });

  it('suggests attaching an area only to a stage', () => {
    const p = projectWith([area(0, 0, 'b'), riser(5, 0, 'r'), tent(-5.5, 0, { id: 't' }), tent(-10, 20, { id: 'u' })], [stage('S', ['b'], 'Hauptbühne')]);
    expect(suggestAttach(p, 'r')).toEqual({ standId: 'S', rotationDelta: 0 });
    expect(suggestAttach(p, 't')).toBeNull();
  });

  it('reports a stage without a connected power consumer', () => {
    const base = projectWith([area(0, 0, 'b'), area(20, 0, 'c')], [stage('S', ['b'], 'Hauptbühne')]);
    // Loose area 'c' and stage 'S' have no consumers at all.
    expect(stageIssues(base).map((i) => [i.code, i.key, i.level])).toEqual([
      ['stage-no-power', 'stage-no-power:S', 'error'],
      ['stage-no-power', 'stage-no-power:c', 'error'],
    ]);
    const withConsumers = produce(base, (d) => {
      d.nodes.push(source('Q'), consumer('ton', 'b'), consumer('licht', 'c'));
      d.segments.push(cable('Q', 'ton'));
    });
    // Ton is connected; Licht of the loose area is not.
    expect(stageIssues(withConsumers).map((i) => i.key)).toEqual(['stage-no-power:c']);
    const off = produce(withConsumers, (d) => {
      (d.nodes.find((n) => n.id === 'ton') as ConsumerNode).off = true;
    });
    expect(stageIssues(off).map((i) => i.key)).toEqual(['stage-no-power:S', 'stage-no-power:c']);
  });
});

describe('catalog consumers', () => {
  const project = (): Project => {
    const p = projectWith([special(0, 0, 'k'), area(20, 0, 'b')]);
    p.nodes.push(consumer('kühl', 'k', { fromCatalog: true }), consumer('frei', 'k'));
    return p;
  };

  it('belong to the special structure', () => {
    const p = project();
    expect(consumerOwnerId(p, p.nodes[0]!)).toBe('k');
    expect(ownerAt(p, [0, 0])).toBe('k');
    expect(ownerAt(p, [20, 0])).toBe('b');
  });

  it('cannot change owner', () => {
    const p = produce(project(), (d) => assignConsumer(d, 'kühl', null));
    expect((p.nodes[0] as ConsumerNode).anchor?.footprintId).toBe('k');
  });

  it('go with their object, other consumers become free', () => {
    const before = project();
    const after = produce(before, (d) => {
      d.footprints = d.footprints.filter((f) => f.id !== 'k');
      normalizeNetwork(d, before, () => 'x');
    });
    expect(after.nodes.map((n) => n.id)).toEqual(['frei']);
    expect(after.nodes[0]).toMatchObject({ position: [0, 0] });
    expect((after.nodes[0] as ConsumerNode).anchor).toBeUndefined();
  });

  it('are spread along the back edge', () => {
    expect(templatePositions(8, 6, 2)).toEqual([
      [-4 + 8 / 3, -2.7],
      [-4 + 16 / 3, -2.7],
    ]);
  });

  it('only stages and special structures keep consumers; water consumers have no plug', () => {
    const consumers = [
      { name: ' Ton ', medium: 'power' as const, demandKw: 11, plug: 32 as const },
      { name: 'WC', medium: 'water' as const, demandKw: 1, plug: 16 as const },
    ];
    expect(cleanEntry({ name: 'Bühne', kind: 'stage', width: 8, depth: 6, color: STAGE_COLOR, consumers }).consumers).toEqual([
      { name: 'Ton', medium: 'power', demandKw: 11, plug: 32 },
      { name: 'WC', medium: 'water' },
    ]);
    expect(cleanEntry({ name: 'Zelt', kind: 'tent', width: 3, depth: 3, color: '#ffffff', consumers, symbol: 'arrow' })).toEqual({
      name: 'Zelt',
      kind: 'tent',
      width: 3,
      depth: 3,
      color: '#ffffff',
    });
  });
});
