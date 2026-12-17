import type OlMap from 'ol/Map';
import { bbox } from '../domain/geometry/vec';
import type { Vec2 } from '../domain/types';

/** Lets panels outside the map (validation list, properties) move the map view. */
let map: OlMap | null = null;

/** View of the map when it was closed (stand editor), to come back to the same place. */
let lastView: { projectId: string; center: Vec2; resolution: number } | null = null;

export function registerMap(m: OlMap | null, projectId?: string) {
  if (!m && map && projectId) {
    const c = map.getView().getCenter();
    const r = map.getView().getResolution();
    if (c && r) lastView = { projectId, center: [c[0]!, c[1]!], resolution: r };
  }
  map = m;
}

/** The saved view for this project (once), if the map was closed for the stand editor. */
export function takeLastView(projectId: string | undefined): { center: Vec2; resolution: number } | null {
  const v = lastView && lastView.projectId === projectId ? lastView : null;
  lastView = null;
  return v;
}

/** Zooms to the given points with some padding, but not closer than 0.05 m/px. */
export function fitPoints(points: Vec2[], padding: [number, number, number, number] = [80, 80, 80, 80]) {
  if (!map || points.length === 0) return;
  map.getView().fit(bbox(points), { padding, minResolution: 0.05, duration: 300 });
}

/** The main map while it is shown (e.g. for offline tile URLs). */
export const currentMap = (): OlMap | null => map;

/** Centre of the current view, e.g. as a fallback position. */
export function viewCenter(): Vec2 | null {
  const c = map?.getView().getCenter();
  return c ? [c[0]!, c[1]!] : null;
}
