/**
 * A small but complete festival plan for export tests and for building/checking the QGIS
 * template (tools/qgis) and report tests. Not used by the app. Placed on the Stuttgart Schlossplatz.
 */
import { STAGE_COLOR } from './catalog/footprints';
import { foodTruckConsumer } from './network/editing';
import { createEmptyProject } from './project';
import type { ConsumerNode, Footprint, NetworkNode, NetworkSegment, Project, Vec2 } from './types';

const C: Vec2 = [513224, 5402838];
const at = (x: number, y: number): Vec2 => [C[0] + x, C[1] + y];

function fp(id: string, kind: Footprint['kind'], catalogId: string, x: number, y: number, extra: Partial<Footprint> = {}): Footprint {
  return { id, kind, catalogId, placement: { center: at(x, y), rotation: 0 }, ...extra };
}

const consumer = (id: string, name: string, extra: Partial<ConsumerNode>): ConsumerNode => ({
  id,
  medium: 'power',
  type: 'consumer',
  name,
  ...extra,
});

const cable = (id: string, from: string, outlet: string, to: string, vertices: Vec2[] = [], medium: 'power' | 'water' = 'power'): NetworkSegment => ({
  id,
  medium,
  from: { nodeId: from, outletId: outlet },
  to: { nodeId: to },
  vertices,
});

export function sampleProject(): Project {
  const p = createEmptyProject('sample', 'Sommerfest 2026');
  p.settings.homeView = { center: C, resolution: 0.25 };
  p.footprints = [
    // Stand "Crêpes": two 3 × 3 tents side by side.
    fp('c1', 'tent', 'builtin:tent-3x3', -20, 10, { standId: 'crepes' }),
    fp('c2', 'tent', 'builtin:tent-3x3', -17, 10, { standId: 'crepes' }),
    // Stand "Bierstand": 6 × 3 plus 3 × 3.
    fp('b1', 'tent', 'builtin:tent-6x3', -4.5, 10, { standId: 'bier' }),
    fp('b2', 'tent', 'builtin:tent-3x3', 0, 10, { standId: 'bier' }),
    // A loose tent (e.g. first aid not yet planned as a stand).
    fp('t9', 'tent', 'builtin:tent-3x3', 12, 10),
    // Stage "Hauptbühne": 8 × 6 plus a riser.
    fp('s1', 'stage', 'builtin:stage-8x6', 0, 30, { standId: 'buehne' }),
    fp('s2', 'stage', 'builtin:stage-riser-2x1', 5, 27.5, { standId: 'buehne' }),
    // Food truck, entrance and toilets.
    fp('ft', 'pitch', 'builtin:pitch-foodtruck', 15, 20, { label: 'Burger Bros' }),
    fp('e1', 'special', 'builtin:special-entrance', -30, -5, { label: 'Eingang Süd' }),
    fp('wc', 'special', 'builtin:special-toilet-trailer', 25, 0),
  ];
  p.stands = [
    { id: 'crepes', kind: 'stand', name: 'Crêpes', footprintIds: ['c1', 'c2'], referenceFootprintId: 'c1', color: '#e07a5f' },
    { id: 'bier', kind: 'stand', name: 'Bierstand', footprintIds: ['b1', 'b2'], referenceFootprintId: 'b1', color: '#3d85c6', locked: true },
    { id: 'buehne', kind: 'stage', name: 'Hauptbühne', footprintIds: ['s1', 's2'], referenceFootprintId: 's1', color: STAGE_COLOR },
  ];
  p.items = [
    { id: 'i1', catalogId: 'builtin:item-set', footprintId: 'b1', local: [-1.5, 0], quarterTurns: 1 },
    { id: 'i2', catalogId: 'builtin:item-set', footprintId: 'b1', local: [0.5, 0], quarterTurns: 1 },
    { id: 'i3', catalogId: 'builtin:item-fridge', footprintId: 'b2', local: [0.8, 1], quarterTurns: 0 },
    { id: 'i4', catalogId: 'builtin:item-table', footprintId: 'c1', local: [0, 1], quarterTurns: 0 },
    { id: 'i5', catalogId: 'builtin:item-clearance', footprintId: 'b2', local: [-0.5, 0], quarterTurns: 0, size: { width: 1, depth: 3 } },
  ];
  const nodes: NetworkNode[] = [
    {
      id: 'S',
      medium: 'power',
      type: 'source',
      position: at(-10, 20),
      name: 'Hauptverteiler',
      outlets: [
        { id: 'S32a', rating: 32 },
        { id: 'S32b', rating: 32 },
        { id: 'S16a', rating: 16 },
        { id: 'S16b', rating: 16 },
      ],
    },
    {
      id: 'D',
      medium: 'power',
      type: 'distributor',
      position: at(-10, 14),
      inputRating: 16,
      outlets: [
        { id: 'D16a', rating: 16 },
        { id: 'D16b', rating: 16 },
        { id: 'D16c', rating: 16 },
      ],
    },
    consumer('ton', 'Ton', { anchor: { footprintId: 's1', local: [-4 + 8 / 3, -2.7] }, demandKw: 11, plug: 32, fromCatalog: true }),
    consumer('licht', 'Licht', { anchor: { footprintId: 's1', local: [-4 + 16 / 3, -2.7] }, demandKw: 22, plug: 32, fromCatalog: true }),
    consumer('crepe', 'Crêpes-Platte', { anchor: { footprintId: 'c1', local: [0, -1] }, demandKw: 3.5, plug: 16 }),
    consumer('fridge', '', { anchor: { footprintId: 'b2', local: [0.8, 1] }, demandKw: 0.5, plug: 16, itemId: 'i3' }),
    consumer('zapf', 'Zapfanlage', { anchor: { footprintId: 'b1', local: [2, -1] }, demandKw: 2, plug: 16 }),
    foodTruckConsumer('truck', 'ft'),
    consumer('wcp', 'Toilettenwagen', { anchor: { footprintId: 'wc', local: [-1, -0.95] }, demandKw: 2, plug: 16, fromCatalog: true }),
    { id: 'W', medium: 'water', type: 'source', position: at(20, -8), name: 'Hydrant', outlets: [{ id: 'W1' }, { id: 'W2' }] },
    { id: 'wcw', medium: 'water', type: 'consumer', name: 'Toilettenwagen', anchor: { footprintId: 'wc', local: [1, -0.95] }, fromCatalog: true },
    { id: 'spuele', medium: 'water', type: 'consumer', name: 'Spüle Bierstand', anchor: { footprintId: 'b2', local: [-1, 1] } },
  ];
  // The fridge item's consumer has no own name: the item gives it.
  (nodes.find((n) => n.id === 'fridge') as ConsumerNode).name = 'Kühlschrank';
  p.nodes = nodes;
  p.segments = [
    cable('k1', 'S', 'S32a', 'ton', [at(-10, 26.5)]),
    cable('k2', 'S', 'S32b', 'licht', [at(-8, 26)]),
    cable('k3', 'S', 'S16a', 'D'),
    cable('k4', 'D', 'D16a', 'crepe', [at(-20, 14)]),
    cable('k5', 'D', 'D16b', 'fridge', [at(0.8, 14)]),
    cable('k6', 'D', 'D16c', 'zapf', [at(-2.5, 14)]),
    cable('k7', 'S', 'S16b', 'truck', [at(15, 24)]),
    cable('h1', 'W', 'W1', 'wcw', [], 'water'),
    cable('h2', 'W', 'W2', 'spuele', [at(-1, 4)], 'water'),
  ];
  // Fence along the south side with a kink, one movable element as a gate.
  p.fences = [
    { id: 'z1', start: at(-35, -10), direction: 0, count: 12, endJoinsFenceId: 'z2', rollers: [{ elementIndex: 3, side: 'end' }] },
    { id: 'z2', start: at(-35 + 11 * 3.55 + 3.5, -10), direction: Math.PI / 2, count: 6, startJoinsFenceId: 'z1', rollers: [], locked: true },
  ];
  return p;
}
