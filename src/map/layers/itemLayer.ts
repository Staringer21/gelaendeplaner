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
import { visibleAt } from '../displaySettings';
import { mapTheme, withAlpha } from '../theme';

/** Item colour per symbol (design tokens --map-item-*). */
function itemColor(symbol: string): string {
  const t = mapTheme();
  return symbol === 'table' || symbol === 'set'
    ? t.itemTable
    : symbol === 'fridge'
      ? t.itemFridge
      : symbol === 'clearance'
        ? t.itemClearance
        : t.itemBox;
}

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
    const t = mapTheme();
    const clearance = symbol === 'clearance';
    const base = itemColor(symbol);
    const color = o.conflict ? t.danger : o.selected ? t.selected : base;
    return new Style({
      zIndex: clearance ? 1 : 2,
      fill: new Fill({ color: withAlpha(o.faded ? t.muted : o.selected ? t.selected : base, o.faded ? 0.15 : clearance ? 0.1 : 0.35) }),
      stroke: new Stroke({ color, width: o.selected || o.conflict ? 2 : 1.5, ...(clearance ? { lineDash: [6, 4] } : {}) }),
    });
  });
}

const detailStyle = new Style({ zIndex: 3, stroke: new Stroke({ color: withAlpha(mapTheme().itemTable, 0.8), width: 1 }) });
const plugStyle = new Style({
  zIndex: 4,
  image: new CircleStyle({ radius: 4, fill: new Fill({ color: mapTheme().strom }), stroke: new Stroke({ color: mapTheme().halo, width: 1 }) }),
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
          font: mapTheme().fontSmall,
          fill: new Fill({ color: mapTheme().label }),
          stroke: new Stroke({ color: mapTheme().halo, width: 3 }),
          overflow: false,
        }),
      }),
    );
    out.push(f);
  }
  return out;
}

/** Items on the main map, unlabelled and only when zoomed in far enough (device setting). */
export function renderItems(source: VectorSource, project: Project, resolution: number): void {
  source.clear(true);
  if (!visibleAt('items', resolution) || project.items.length === 0) return;
  const features: Feature[] = [];
  for (const item of project.items) {
    const placement = itemWorldPlacement(project, item);
    if (!placement) continue;
    const { width, depth } = itemSize(project, item);
    features.push(...itemFeatures(itemEntryOf(project, item), placement, width, depth, {}));
  }
  source.addFeatures(features);
}
