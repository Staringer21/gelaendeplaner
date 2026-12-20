import Feature from 'ol/Feature';
import Circle from 'ol/geom/Circle';
import LineString from 'ol/geom/LineString';
import Polygon from 'ol/geom/Polygon';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Fill, Stroke, Style, Text } from 'ol/style';
import Point from 'ol/geom/Point';
import { Circle as CircleStyle, RegularShape } from 'ol/style';
import type { Preview } from '../tools/types';
import { fenceFeatures, textFeature } from './fenceLayer';
import { cableStyle, nodeStyle } from './networkLayer';
import { mapTheme, withAlpha } from '../theme';
import { safetyFeatures } from './safetyLayer';
import type { SafetyContext } from '../../domain/safety/geometry';

const T = mapTheme();
const SEL = T.selected;

const midpointStyle = new Style({
  zIndex: 20,
  image: new CircleStyle({ radius: 4, fill: new Fill({ color: T.halo }), stroke: new Stroke({ color: SEL, width: 1.5 }) }),
});

const rectOk = new Style({
  fill: new Fill({ color: withAlpha(SEL, 0.25) }),
  stroke: new Stroke({ color: SEL, width: 2, lineDash: [6, 4] }),
});
const rectConflict = new Style({
  fill: new Fill({ color: withAlpha(T.danger, 0.35) }),
  stroke: new Stroke({ color: T.danger, width: 2, lineDash: [6, 4] }),
});
const snapLine = new Style({ stroke: new Stroke({ color: T.snap, width: 3 }) });
const box = new Style({
  fill: new Fill({ color: withAlpha(SEL, 0.08) }),
  stroke: new Stroke({ color: SEL, width: 1, lineDash: [4, 4] }),
});
const handleLine = new Style({ stroke: new Stroke({ color: SEL, width: 1.5 }) });
/** Square handle in the accent colour (DESIGN.md §5). */
const handleDot = new Style({
  fill: new Fill({ color: SEL }),
  stroke: new Stroke({ color: T.halo, width: 1.5 }),
});

/** Fence end or kink that can be dragged or snapped to. */
const pointStyle = new Style({
  zIndex: 20,
  image: new RegularShape({
    points: 4,
    radius: 6,
    angle: Math.PI / 4,
    fill: new Fill({ color: SEL }),
    stroke: new Stroke({ color: T.halo, width: 1.5 }),
  }),
});
const activePointStyle = new Style({
  zIndex: 21,
  image: new CircleStyle({ radius: 9, fill: new Fill({ color: withAlpha(T.snap, 0.25) }), stroke: new Stroke({ color: T.snap, width: 3 }) }),
});

/** Layer for tool previews; drawn above the plan and not part of the layer switcher. */
export function createPreviewLayer() {
  return new VectorLayer({ source: new VectorSource(), zIndex: 100, updateWhileInteracting: true, updateWhileAnimating: true });
}

/** Handle radius in pixels. */
const HANDLE_RADIUS_PX = 7;

/** `ctx` places fence exits and attached signs of the preview (the main map passes the project). */
export function renderPreview(source: VectorSource, preview: Preview, resolution: number, ctx?: SafetyContext) {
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
    features.push(...fenceFeatures(preview.fences.runs, preview.fences.elementLength, { color: SEL }));
  }
  for (const pt of preview.points) {
    const f = new Feature(new Point(pt.at));
    f.setStyle(pt.active ? activePointStyle : pointStyle);
    features.push(f);
  }
  for (const c of preview.cables) {
    if (c.points.length < 2) continue;
    const f = new Feature(new LineString(c.points));
    f.setStyle(cableStyle(SEL, 3, { error: c.error }));
    features.push(f);
  }
  for (const n of preview.nodes) {
    const f = new Feature(new Point(n.at));
    f.setStyle(nodeStyle(n.type, 'power', n.error ? withAlpha(T.danger, 0.8) : withAlpha(SEL, 0.6), {}));
    features.push(f);
  }
  for (const m of preview.midpoints) {
    const f = new Feature(new Point(m));
    f.setStyle(midpointStyle);
    features.push(f);
  }
  if (preview.safety?.length && ctx) {
    features.push(
      ...safetyFeatures(ctx, preview.safety, { selected: new Set(preview.safety.map((o) => o.id)), faded: new Set(), labels: true, resolution }),
    );
  }
  for (const t of preview.texts) features.push(textFeature(t.at, t.text));
  if (preview.measure) features.push(...measureFeatures(preview.measure));
  source.clear(true);
  source.addFeatures(features);
}

/** "Messen": light line with a dark halo, small vertex squares, lengths at the segments, sum at the end. */
function measureFeatures(m: NonNullable<Preview['measure']>): Feature[] {
  const t = mapTheme();
  const features: Feature[] = [];
  if (m.points.length > 1) {
    const line = new Feature(new LineString(m.points));
    line.setStyle([
      new Style({ zIndex: 30, stroke: new Stroke({ color: t.halo, width: 5 }) }),
      new Style({ zIndex: 31, stroke: new Stroke({ color: t.label, width: 2, lineDash: [8, 4] }) }),
    ]);
    features.push(line);
  }
  const vertex = new Style({
    zIndex: 32,
    image: new RegularShape({ points: 4, radius: 4.5, angle: Math.PI / 4, fill: new Fill({ color: t.label }), stroke: new Stroke({ color: t.halo, width: 1.5 }) }),
  });
  for (const p of m.points) {
    const f = new Feature(new Point(p));
    f.setStyle(vertex);
    features.push(f);
  }
  for (const l of m.labels) {
    const f = new Feature(new Point(l.at));
    f.setStyle(
      new Style({
        zIndex: 33,
        text: new Text({
          text: l.text,
          font: l.total ? t.fontStrong : t.font,
          offsetY: l.total ? -18 : -12,
          fill: new Fill({ color: t.label }),
          stroke: l.total ? undefined : new Stroke({ color: t.halo, width: 3 }),
          backgroundFill: l.total ? new Fill({ color: t.surface }) : undefined,
          backgroundStroke: l.total ? new Stroke({ color: t.border, width: 1 }) : undefined,
          padding: l.total ? [3, 6, 3, 6] : undefined,
        }),
      }),
    );
    features.push(f);
  }
  return features;
}
