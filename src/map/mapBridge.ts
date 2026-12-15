import type OlMap from 'ol/Map';
import { bbox } from '../domain/geometry/vec';
import type { Vec2 } from '../domain/types';

/** Lets panels outside the map (validation list, properties) move the map view. */
let map: OlMap | null = null;

export function registerMap(m: OlMap | null) {
  map = m;
}

/** Zooms to the given points with some padding, but not closer than 0.05 m/px. */
export function fitPoints(points: Vec2[]) {
  if (!map || points.length === 0) return;
  map.getView().fit(bbox(points), { padding: [80, 80, 80, 80], minResolution: 0.05, duration: 300 });
}

/** Centre of the current view, e.g. as a fallback position. */
export function viewCenter(): Vec2 | null {
  const c = map?.getView().getCenter();
  return c ? [c[0]!, c[1]!] : null;
}
