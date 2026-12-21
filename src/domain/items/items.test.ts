import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { copyAnchoredConsumers } from '../network/editing';
import { networkIndex } from '../network/graph';
import { projectWith, stand, tent } from '../testUtils';
import type { ItemInstance, Project, Vec2 } from '../types';
import { itemIssues } from '../validation';
import { copyItems, normalizeItems } from './editing';
import { itemPlacementIn, itemWorldPlacement, rectContains, rectOverlap, roomEdges, splitTurn, standFrame, standItems, sticksOut, tentBoxes, type Turns } from './frame';
import { snapItem, snapRect } from './snapping';

let ids = 0;
const newId = () => `x${++ids}`;
const close = (a: Vec2, b: Vec2) => {
  expect(a[0]).toBeCloseTo(b[0], 6);
  expect(a[1]).toBeCloseTo(b[1], 6);
};

/** Two 6 × 3 tents side by side, rotated 30° in the world; the second one turned by 90°. */
function twoTents(): Project {
  const r = Math.PI / 6;
  const c = Math.cos(r);
  const s = Math.sin(r);
  // Second tent: 3 m wide along the stand x axis after the turn, right of the first (x = 3 + 1.5).
  const second: Vec2 = [100 + 4.5 * c, 200 + 4.5 * s];
  return projectWith(
    [tent(100, 200, { id: 't1', catalogId: 'builtin:tent-6x3', rotation: r }), tent(second[0], second[1], { id: 't2', catalogId: 'builtin:tent-6x3', rotation: r + Math.PI / 2 })],
    [stand('s1', ['t1', 't2'], 'Bar')],
  );
}

function place(p: Project, catalogId: string, center: Vec2, turns: Turns, extra: Partial<ItemInstance> = {}): Project {
  return produce(p, (d) => {
    const frame = standFrame(d, 's1')!;
    const at = itemPlacementIn(d, frame, center, (turns * Math.PI) / 2)!;
    d.items.push({ id: extra.id ?? newId(), catalogId, ...at, ...extra });
    normalizeItems(d, newId);
  });
}

describe('stand frame', () => {
  it('shows all tents axis-parallel around the reference tent', () => {
    const p = twoTents();
    const boxes = tentBoxes(p, standFrame(p, 's1')!);
    expect(boxes.map((b) => b.turns)).toEqual([0, 1]);
    expect(boxes[0]!.box.map((v) => Math.round(v * 1000) / 1000)).toEqual([-3, -1.5, 3, 1.5]);
    expect(boxes[1]!.box.map((v) => Math.round(v * 1000) / 1000)).toEqual([3, -3, 6, 3]);
  });

  it('an item belongs to the tent of its centre and turns relative to it', () => {
    const p = place(twoTents(), 'builtin:item-table', [4.5, 0], 1, { id: 'i1' });
    expect(p.items[0]).toMatchObject({ footprintId: 't2', quarterTurns: 0 });
    const [it] = standItems(p, standFrame(p, 's1')!);
    close(it!.center, [4.5, 0]);
    expect(it!.turns).toBe(1);
    expect(it!.box.map((v) => Math.round(v * 100) / 100)).toEqual([4.25, -1.1, 4.75, 1.1]);
  });

  it('items move with their tent', () => {
    const p = place(twoTents(), 'builtin:item-table', [0, 0], 0, { id: 'i1' });
    const moved = produce(p, (d) => {
      d.footprints[0]!.placement.center = [0, 0];
    });
    close(itemWorldPlacement(moved, moved.items[0]!)!.center, [0, 0]);
  });
});

describe('item snapping', () => {
  it('snaps to a wall within the radius, else to the 10 cm grid', () => {
    const walls: [number, number, number, number][] = [[-3, -1.5, 3, 1.5]];
    // Left edge 0.05 m from the wall at x = -3; y snaps to the grid.
    const s = snapItem([-1.85 + 0.05, 0.03], 2.2, 0.5, walls, 0.2);
    close(s.center, [-1.9, 0.05]);
    expect(s.lines).toHaveLength(1);
    const g = snapItem([0.33, 0.47], 2.2, 0.5, walls, 0.1);
    close(g.center, [0.3, 0.45]);
  });
});

describe('items in zones with slanted edges', () => {
  // A triangle-ish zone: bottom edge along x, a slanted edge at 45° on the right.
  const zone = (): Project => {
    const p = projectWith([tent(0, 0, { id: 'z', kind: 'storage', catalogId: 'builtin:zone-storage', outline: [[-5, -3], [3, -3], [5, -1], [5, 3], [-5, 3]] })], []);
    p.stands = [{ id: 's1', kind: 'storage', name: 'Lager', footprintIds: ['z'], referenceFootprintId: 'z', color: '#a68a64' }];
    p.footprints[0]!.standId = 's1';
    return p;
  };

  it('turns an item parallel to the nearest edge and puts it flush against it', () => {
    const p = zone();
    const frame = standFrame(p, 's1')!;
    const edges = roomEdges(tentBoxes(p, frame));
    // A 2 × 1 table just inside the slanted edge from (3,-3) to (5,-1).
    const s = snapRect({ center: [3.6, -1.6], width: 2, depth: 1, angle: 0 }, edges, 0.4, true);
    expect(s.angle).toBeCloseTo(Math.PI / 4);
    // Flush: the centre is half the depth away from the edge line x - y = 6.
    expect(Math.abs(s.center[0] - s.center[1] - 6) / Math.SQRT2).toBeCloseTo(0.5);
    // Exactly half way (45°) the long side goes along the edge, whichever corner it comes from.
    const tie = snapRect({ center: [3.7, -1.7], width: 2.2, depth: 0.5, angle: Math.PI / 2 }, edges, 0.4, true);
    expect(Math.abs(Math.cos(tie.angle - Math.PI / 4))).toBeCloseTo(1);
    // Far from every edge it keeps its turn.
    expect(snapRect({ center: [0, 0], width: 2, depth: 1, angle: 0 }, edges, 0.4, true).angle).toBe(0);
  });

  it('stores the skew in zones only and draws the item turned', () => {
    let p = zone();
    p = produce(p, (d) => {
      const at = itemPlacementIn(d, standFrame(d, 's1')!, [3.4, -1.4], Math.PI / 6 + Math.PI / 2)!;
      expect(at).toMatchObject({ footprintId: 'z', quarterTurns: 1 });
      expect(at.skew).toBeCloseTo(Math.PI / 6);
      d.items.push({ id: 'i', catalogId: 'builtin:item-table', ...at });
    });
    const [it] = standItems(p, standFrame(p, 's1')!);
    expect(it!.angle).toBeCloseTo((2 * Math.PI) / 3);
    expect(itemWorldPlacement(p, p.items[0]!)!.rotation).toBeCloseTo((2 * Math.PI) / 3);
    // In a tent the same turn is rounded to quarter turns.
    const tents = twoTents();
    const inTent = itemPlacementIn(tents, standFrame(tents, 's1')!, [0, 0], 0.3)!;
    expect(inTent).not.toHaveProperty('skew');
    expect(inTent.quarterTurns).toBe(0);
  });

  it('measures overlap and sticking out for turned items', () => {
    const p = zone();
    const rooms = tentBoxes(p, standFrame(p, 's1')!);
    const turned = { center: [3.6, -1.6] as Vec2, width: 2, depth: 1, angle: Math.PI / 4 };
    // Straight it would stick out over the slanted edge, turned and moved inside it fits.
    expect(sticksOut({ ...turned, angle: 0 }, rooms)).toBe(true);
    const inside = { ...turned, center: [3.4, -1.0] as Vec2 };
    expect(sticksOut(inside, rooms)).toBe(false);
    expect(rectOverlap(inside, { ...inside, center: [3.4 + 0.5 / Math.SQRT2, -1.0 + 0.5 / Math.SQRT2] })).toBeCloseTo(1.5);
    expect(rectContains(inside, [3.4, -1.0])).toBe(true);
    expect(splitTurn((7 * Math.PI) / 6)).toEqual({ turns: 2, skew: Math.round((Math.PI / 6) * 1e6) / 1e6 });
  });
});

describe('item consistency', () => {
  it('a consumer item brings one anchored power consumer; it goes with the item', () => {
    const p = place(twoTents(), 'builtin:item-fridge', [1, 0.5], 0, { id: 'f1' });
    const n = p.nodes.find((x) => x.type === 'consumer' && x.itemId === 'f1');
    expect(n).toMatchObject({ name: 'Kühlschrank', demandKw: 0.5, plug: 16, anchor: { footprintId: 't1' } });
    close(networkIndex(p).positions.get(n!.id)!, itemWorldPlacement(p, p.items[0]!)!.center);
    // Running it again changes nothing.
    expect(produce(p, (d) => normalizeItems(d, newId))).toBe(p);
    const gone = produce(p, (d) => {
      d.items = [];
      normalizeItems(d, newId);
    });
    expect(gone.nodes).toEqual([]);
  });

  it('items go with their tent', () => {
    const p = place(twoTents(), 'builtin:item-fridge', [4.5, 0], 0);
    const after = produce(p, (d) => {
      d.footprints = d.footprints.filter((f) => f.id !== 't2');
      normalizeItems(d, newId);
    });
    expect(after.items).toEqual([]);
    expect(after.nodes).toEqual([]);
  });

  it('copies items with their consumers', () => {
    const p = place(twoTents(), 'builtin:item-fridge', [1, 0.5], 0, { id: 'f1' });
    const copy = produce(p, (d) => {
      const fpMap = new Map([['t1', 'c1']]);
      d.footprints.push({ ...structuredClone(p.footprints[0]!), id: 'c1' });
      const itemMap = copyItems(d, p, fpMap, newId);
      copyAnchoredConsumers(d, p, fpMap, newId, itemMap);
      normalizeItems(d, newId);
    });
    expect(copy.items).toHaveLength(2);
    expect(copy.nodes).toHaveLength(2);
    const newItem = copy.items.find((i) => i.footprintId === 'c1')!;
    expect(copy.nodes.filter((n) => n.type === 'consumer' && n.itemId === newItem.id)).toHaveLength(1);
  });
});

describe('item checks', () => {
  it('warns about items outside the tents and overlapping items', () => {
    let p = place(twoTents(), 'builtin:item-table', [0, 0], 0, { id: 'a' });
    p = place(p, 'builtin:item-table', [1, 0.2], 0, { id: 'b' });
    p = place(p, 'builtin:item-table', [-3, 1], 0, { id: 'c' }); // half outside
    p = place(p, 'builtin:item-clearance', [4.5, 0], 0, { id: 'd' });
    p = place(p, 'builtin:item-clearance', [4.6, 0], 0, { id: 'e' }); // two free areas may overlap
    expect(itemIssues(p).map((i) => i.key)).toEqual(['item-outside:c', 'item-overlap:a:b']);
    // A table in the free area.
    p = place(p, 'builtin:item-table', [4.5, 0], 1, { id: 'f' });
    expect(itemIssues(p).map((i) => i.key)).toContain('item-overlap:d:f');
  });

  it('a table touching the tent wall and its neighbour is fine', () => {
    let p = place(twoTents(), 'builtin:item-table', [-1.9, -1.25], 0, { id: 'a' });
    p = place(p, 'builtin:item-table', [-1.9, -0.75], 0, { id: 'b' });
    expect(itemIssues(p)).toEqual([]);
  });
});
