import Feature from 'ol/Feature';
import Circle from 'ol/geom/Circle';
import LineString from 'ol/geom/LineString';
import Polygon from 'ol/geom/Polygon';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Fill, Stroke, Style } from 'ol/style';
import Point from 'ol/geom/Point';
import { Circle as CircleStyle, RegularShape } from 'ol/style';
import type { Preview } from '../tools/types';
import { fenceFeatures, textFeature } from './fenceLayer';
import { SELECTION_COLOR } from './footprintLayer';
import { cableStyle, nodeStyle } from './networkLayer';

const midpointStyle = new Style({
  zIndex: 20,
  image: new CircleStyle({ radius: 4, fill: new Fill({ color: 'rgba(255,255,255,0.9)' }), stroke: new Stroke({ color: SELECTION_COLOR, width: 1.5 }) }),
});

const rectOk = new Style({
  fill: new Fill({ color: 'rgba(21, 101, 192, 0.25)' }),
  stroke: new Stroke({ color: SELECTION_COLOR, width: 2, lineDash: [6, 4] }),
});
const rectConflict = new Style({
  fill: new Fill({ color: 'rgba(211, 47, 47, 0.35)' }),
  stroke: new Stroke({ color: '#d32f2f', width: 2, lineDash: [6, 4] }),
});
const snapLine = new Style({ stroke: new Stroke({ color: '#e040fb', width: 3 }) });
const box = new Style({
  fill: new Fill({ color: 'rgba(21, 101, 192, 0.08)' }),
  stroke: new Stroke({ color: SELECTION_COLOR, width: 1, lineDash: [4, 4] }),
});
const handleLine = new Style({ stroke: new Stroke({ color: SELECTION_COLOR, width: 1.5 }) });
const handleDot = new Style({
  fill: new Fill({ color: '#ffffff' }),
  stroke: new Stroke({ color: SELECTION_COLOR, width: 2 }),
});

/** Fence end or kink that can be dragged or snapped to. */
const pointStyle = new Style({
  zIndex: 20,
  image: new RegularShape({
    points: 4,
    radius: 6,
    angle: Math.PI / 4,
    fill: new Fill({ color: '#ffffff' }),
    stroke: new Stroke({ color: SELECTION_COLOR, width: 2 }),
  }),
});
const activePointStyle = new Style({
  zIndex: 21,
  image: new CircleStyle({ radius: 9, fill: new Fill({ color: 'rgba(224, 64, 251, 0.25)' }), stroke: new Stroke({ color: '#e040fb', width: 3 }) }),
});

/** Layer for tool previews; drawn above the plan and not part of the layer switcher. */
export function createPreviewLayer() {
  return new VectorLayer({ source: new VectorSource(), zIndex: 100, updateWhileInteracting: true, updateWhileAnimating: true });
}

/** Handle radius in pixels. */
const HANDLE_RADIUS_PX = 7;

export function renderPreview(source: VectorSource, preview: Preview, resolution: number) {
  const features: Feature[] = [];
  for (const r of preview.rects) {
    const f = new Feature(new Polygon([r.corners]));
    f.setStyle(r.conflict ? rectConflict : rectOk);
    features.push(f);
  }
  for (const l of preview.lines) {
    const f = new Feature(new LineString(l));
    f.setStyle(snapLine);
    features.push(f);
  }
  if (preview.box) {
    const [[x0, y0], [x1, y1]] = preview.box;
    const f = new Feature(new Polygon([[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]));
    f.setStyle(box);
    features.push(f);
  }
  if (preview.handle) {
    const { at, pivot } = preview.handle;
    if (at !== pivot) {
      const line = new Feature(new LineString([pivot, at]));
      line.setStyle(handleLine);
      features.push(line);
      const dot = new Feature(new Circle(at, HANDLE_RADIUS_PX * resolution));
      dot.setStyle(handleDot);
      features.push(dot);
    }
  }
  if (preview.fences) {
    features.push(...fenceFeatures(preview.fences.runs, preview.fences.elementLength, { color: SELECTION_COLOR }));
  }
  for (const pt of preview.points) {
    const f = new Feature(new Point(pt.at));
    f.setStyle(pt.active ? activePointStyle : pointStyle);
    features.push(f);
  }
  for (const c of preview.cables) {
    if (c.points.length < 2) continue;
    const f = new Feature(new LineString(c.points));
    f.setStyle(cableStyle(SELECTION_COLOR, 3, { error: c.error }));
    features.push(f);
  }
  for (const n of preview.nodes) {
    const f = new Feature(new Point(n.at));
    f.setStyle(nodeStyle(n.type, 'power', n.error ? '#e57373' : 'rgba(21, 101, 192, 0.6)', {}));
    features.push(f);
  }
  for (const m of preview.midpoints) {
    const f = new Feature(new Point(m));
    f.setStyle(midpointStyle);
    features.push(f);
  }
  for (const t of preview.texts) features.push(textFeature(t.at, t.text));
  source.clear(true);
  source.addFeatures(features);
}
