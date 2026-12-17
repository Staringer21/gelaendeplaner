import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import type VectorSource from 'ol/source/Vector';
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from 'ol/style';
import { itemEntryOf, itemSize } from '../../domain/items/catalog';
import { itemWorldPlacement } from '../../domain/items/frame';
import { rectCorners, localToWorld } from '../../domain/geometry/rect';
import type { ItemCatalogEntry, Placement, Project, Vec2 } from '../../domain/types';
import { SELECTION_COLOR } from './footprintLayer';

const FILL: Record<string, string> = {
  table: '#d7b58b',
  set: '#c49a6c',
  fridge: '#9fc5e8',
  clearance: 'rgba(76, 175, 80, 0.12)',
  box: '#cfd8dc',
};

const cache = new Map<string, Style>();
const cached = (key: string, make: () => Style) => {
  let s = cache.get(key);
  if (!s) cache.set(key, (s = make()));
  return s;
};

export interface ItemDrawState {
  selected?: boolean;
  conflict?: boolean;
  faded?: boolean;
}

function bodyStyle(symbol: string, o: ItemDrawState): Style {
  const key = `${symbol}|${!!o.selected}|${!!o.conflict}|${!!o.faded}`;
  return cached(key, () => {
    const clearance = symbol === 'clearance';
    const color = o.conflict ? '#d32f2f' : o.selected ? SELECTION_COLOR : clearance ? '#2e7d32' : '#5d4037';
    return new Style({
      zIndex: clearance ? 1 : 2,
      fill: new Fill({ color: o.faded ? 'rgba(200,200,200,0.3)' : (FILL[symbol] ?? FILL.box!) }),
      stroke: new Stroke({ color, width: o.selected || o.conflict ? 2.5 : clearance ? 1.5 : 1, ...(clearance ? { lineDash: [6, 4] } : {}) }),
    });
  });
}

const detailStyle = new Style({ zIndex: 3, stroke: new Stroke({ color: 'rgba(93, 64, 55, 0.7)', width: 1 }) });
const plugStyle = new Style({
  zIndex: 4,
  image: new CircleStyle({ radius: 4, fill: new Fill({ color: '#f57c00' }), stroke: new Stroke({ color: '#ffffff', width: 1 }) }),
});

/** Features of one item: body, inner details (benches of a set), consumer dot, name. */
export function itemFeatures(
  entry: ItemCatalogEntry,
  placement: Placement,
  width: number,
  depth: number,
  o: ItemDrawState & { label?: boolean; id?: string },
): Feature[] {
  const out: Feature[] = [];
  const body = new Feature(new Polygon([rectCorners(placement, width, depth)]));
  body.setStyle(bodyStyle(entry.symbol, o));
  if (o.id) body.set('itemId', o.id);
  out.push(body);
  if (entry.symbol === 'set' && depth > 0.9) {
    // Table in the middle, a bench along each long side.
    for (const y of [-depth / 2 + 0.25, depth / 2 - 0.25]) {
      const line: Vec2[] = [localToWorld(placement, [-width / 2, y]), localToWorld(placement, [width / 2, y])];
      const f = new Feature(new LineString(line));
      f.setStyle(detailStyle);
      out.push(f);
    }
  }
  if (entry.consumer) {
    const f = new Feature(new Point(placement.center));
    f.setStyle(plugStyle);
    out.push(f);
  }
  if (o.label) {
    const f = new Feature(new Point(placement.center));
    f.setStyle(
      new Style({
        zIndex: 5,
        text: new Text({
          text: entry.name,
          font: '11px system-ui, sans-serif',
          fill: new Fill({ color: '#3e2723' }),
          stroke: new Stroke({ color: 'rgba(255,255,255,0.85)', width: 3 }),
          overflow: false,
        }),
      }),
    );
    out.push(f);
  }
  return out;
}

/** Items on the main map, only at or below the project's item resolution (PLAN: ≤ 0,05 m/px). */
export function renderItems(source: VectorSource, project: Project, resolution: number): void {
  source.clear(true);
  if (resolution > project.settings.itemMinZoomResolution || project.items.length === 0) return;
  const features: Feature[] = [];
  for (const item of project.items) {
    const placement = itemWorldPlacement(project, item);
    if (!placement) continue;
    const { width, depth } = itemSize(project, item);
    features.push(...itemFeatures(itemEntryOf(project, item), placement, width, depth, { label: width / resolution > 60 }));
  }
  source.addFeatures(features);
}
