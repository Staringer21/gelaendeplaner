import { describe, expect, it } from 'vitest';
import { footprintSize, isFittable } from '../catalog/footprints';
import { containsPoint, footprintShape, hitFootprints, shapeArea } from '../footprints/shapes';
import { itemAllowedIn, findItemEntry } from '../items/catalog';
import { standFrame, standItems, sticksOut, tentBoxes } from '../items/frame';
import { footprintName } from '../names';
import { projectWith, stand, tent } from '../testUtils';
import type { Footprint, Stand, Vec2 } from '../types';
import { itemIssues } from '../validation';
import { areaInBox, insideRing, isSimpleRing, nextZoneName, outlineFromWorld, outlineWorld, ringArea, zoneFrom } from './zones';

/** L-shaped zone: 6 × 4 with the top-right 3 × 2 corner cut out (area 18 m²). */
const L_SHAPE: Vec2[] = [
  [0, 0],
  [6, 0],
  [6, 2],
  [3, 2],
  [3, 4],
  [0, 4],
];

function zone(id: string, corners: Vec2[], kind: Footprint['kind'] = 'wc'): Footprint {
  const { placement, outline } = zoneFrom(corners);
  return { ...tent(0, 0, { id, kind, catalogId: 'builtin:wc-area' }), placement, outline };
}

const zoneStand = (id: string, fpId: string, kind: Stand['kind'], name: string): Stand => ({ ...stand(id, [fpId], name), kind });

describe('zone geometry', () => {
  it('measures and checks rings', () => {
    expect(ringArea(L_SHAPE)).toBe(18);
    expect(isSimpleRing(L_SHAPE)).toBe(true);
    // A bow tie crosses itself; two points or a flat ring are no area.
    expect(isSimpleRing([[0, 0], [4, 4], [4, 0], [0, 4]])).toBe(false);
    expect(isSimpleRing([[0, 0], [4, 0]])).toBe(false);
    expect(isSimpleRing([[0, 0], [4, 0], [8, 0]])).toBe(false);
  });

  it('puts the frame along the first edge and keeps the corners where they were drawn', () => {
    const drawn: Vec2[] = [[10, 10], [10, 16], [6, 16], [6, 10]];
    const { placement, outline } = zoneFrom(drawn);
    expect(placement.rotation).toBeCloseTo(Math.PI / 2);
    expect(placement.center[0]).toBeCloseTo(8);
    expect(placement.center[1]).toBeCloseTo(13);
    const back = outlineWorld({ placement, outline });
    back.forEach((p, i) => {
      expect(p[0]).toBeCloseTo(drawn[i]![0]);
      expect(p[1]).toBeCloseTo(drawn[i]![1]);
    });
    // New corners keep the placement, so items stay where they are.
    expect(outlineFromWorld(placement, [[8, 13]])).toEqual([[0, 0]]);
  });

  it('clips a polygon against a box and tests points', () => {
    expect(areaInBox(L_SHAPE, [0, 0, 6, 4])).toBeCloseTo(18);
    expect(areaInBox(L_SHAPE, [3, 2, 6, 4])).toBeCloseTo(0);
    expect(areaInBox(L_SHAPE, [2, 1, 4, 3])).toBeCloseTo(3);
    expect(insideRing(L_SHAPE, [1, 3])).toBe(true);
    expect(insideRing(L_SHAPE, [5, 3])).toBe(false);
  });

  it('numbers default names per kind', () => {
    expect(nextZoneName('wc', ['Toilettenbereich 1', undefined])).toBe('Toilettenbereich 2');
    expect(nextZoneName('storage', [])).toBe('Lagerbereich 1');
  });
});

describe('zones as footprints', () => {
  const p = projectWith([zone('z', L_SHAPE)], [zoneStand('s', 'z', 'wc', 'WC Nord')]);
  const fp = p.footprints[0]!;

  it('has the polygon as its shape, size and area', () => {
    const shape = footprintShape(p, fp);
    expect(shape.corners).toHaveLength(6);
    expect(shapeArea(shape)).toBeCloseTo(18);
    expect(footprintSize(p, fp)).toEqual({ width: 6, depth: 4 });
    expect(containsPoint(shape, [1, 3])).toBe(true);
    // The cut-out corner is no part of the zone.
    expect(hitFootprints(p, [5, 3])).toEqual([]);
    expect(hitFootprints(p, [1, 3])).toEqual(['z']);
  });

  it('is named by its stand and fitted out like one', () => {
    expect(footprintName(p, fp)).toBe('Toilettenbereich „WC Nord“');
    expect(isFittable('wc') && isFittable('storage') && isFittable('custom')).toBe(true);
    expect(isFittable('stage')).toBe(false);
  });

  it('lets items stand in the polygon only', () => {
    const frame = standFrame(p, 's')!;
    const rooms = tentBoxes(p, frame);
    expect(rooms[0]!.zone).toBe(true);
    // Frame origin is the middle of the 6 × 4 box: (3, 2) in drawn coordinates.
    expect(sticksOut([-2.5, -1.5, -1.5, -0.5], rooms)).toBe(false);
    expect(sticksOut([1, 0.5, 2, 1.5], rooms)).toBe(true);
  });
});

describe('items by kind of place', () => {
  const entry = (id: string) => findItemEntry(projectWith([]), id)!;

  it('keeps WC items in Toilettenbereiche, tables out of them; custom takes all', () => {
    const wc = entry('builtin:item-wc');
    const table = entry('builtin:item-table');
    const clearance = entry('builtin:item-clearance');
    expect(itemAllowedIn(wc, 'wc')).toBe(true);
    expect(itemAllowedIn(clearance, 'wc')).toBe(true);
    expect(itemAllowedIn(table, 'wc')).toBe(false);
    expect(itemAllowedIn(wc, 'stand')).toBe(false);
    expect(itemAllowedIn(wc, 'storage')).toBe(false);
    expect(itemAllowedIn(table, 'storage')).toBe(true);
    expect(itemAllowedIn(wc, 'custom')).toBe(true);
    expect(itemAllowedIn(table, 'custom')).toBe(true);
  });

  it('flags an item in the wrong kind of place', () => {
    const p = projectWith([zone('z', L_SHAPE)], [zoneStand('s', 'z', 'wc', 'WC Nord')]);
    p.items = [{ id: 'i', catalogId: 'builtin:item-table', footprintId: 'z', local: [-1.5, -1], quarterTurns: 0 }];
    expect(standItems(p, standFrame(p, 's')!)).toHaveLength(1);
    expect(itemIssues(p).map((i) => i.code)).toEqual(['item-wrong-place']);
    p.stands[0]!.kind = 'custom';
    p.footprints[0]!.kind = 'custom';
    expect(itemIssues(p)).toEqual([]);
  });
});
