import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import MultiPoint from 'ol/geom/MultiPoint';
import Point from 'ol/geom/Point';
import type VectorSource from 'ol/source/Vector';
import { Circle as CircleStyle, Fill, RegularShape, Stroke, Style, Text } from 'ol/style';
import { elementSegments, footPoints } from '../../domain/fences/geometry';
import type { FenceJoint } from '../../domain/fences/chains';
import type { FenceRun, Vec2 } from '../../domain/types';
import { formatDecimal } from '../../ui/names';
import { visibleAt } from '../displaySettings';
import { mapTheme, withAlpha } from '../theme';

/*
 * Fences use --map-zaun as a solid line with a dark halo. DESIGN.md suggests a dotted line, but
 * movable elements are drawn dashed (PLAN.md, "Bewegliche Elemente"); a dotted fence would hide
 * that difference.
 */

export interface FenceDrawOptions {
  /** Runs of selected chains. */
  selected?: ReadonlySet<string>;
  /** Highlighted element. */
  element?: { runId: string; index: number };
  /** Drawn faded (being dragged; the preview shows the new geometry). */
  faded?: ReadonlySet<string>;
  /** Preview colour instead of the fence colour. */
  color?: string;
  /** Feet marks across the fence (only when zoomed in far enough). Default: drawn. */
  ticks?: boolean;
}

const styleCache = new Map<string, Style | Style[]>();
function cached<T extends Style | Style[]>(key: string, make: () => T): T {
  let s = styleCache.get(key);
  if (!s) {
    s = make();
    styleCache.set(key, s);
  }
  return s as T;
}

function lineStyles(color: string, movable: boolean, faded: boolean, highlighted: boolean): Style[] {
  return cached(`line|${color}|${movable}|${faded}|${highlighted}`, () => {
    const dash = movable ? [8, 6] : undefined;
    const styles: Style[] = [];
    const t = mapTheme();
    if (highlighted) styles.push(new Style({ zIndex: 1, stroke: new Stroke({ color: withAlpha(t.selected, 0.55), width: 10 }) }));
    styles.push(new Style({ zIndex: 2, stroke: new Stroke({ color: withAlpha(t.halo, 0.85), width: faded ? 3 : 5.5, lineDash: dash }) }));
    styles.push(
      new Style({
        zIndex: 3,
        stroke: new Stroke({ color: faded ? withAlpha(color, 0.35) : color, width: faded ? 1.5 : 2.5, lineDash: dash }),
      }),
    );
    return styles;
  });
}

/** Short marks across the fence at element boundaries (feet). Rotation in whole degrees for the cache. */
function tickStyle(color: string, direction: number): Style {
  const deg = Math.round((direction * 180) / Math.PI);
  return cached(
    `tick|${color}|${deg}`,
    () =>
      new Style({
        zIndex: 4,
        image: new RegularShape({
          points: 2,
          radius: 6,
          angle: 0,
          rotation: (-deg * Math.PI) / 180,
          rotateWithView: true,
          stroke: new Stroke({ color, width: 2 }),
        }),
      }),
  );
}

/** Wheel: small circle with its axle along the element. */
function wheelStyle(color: string, direction: number): Style[] {
  const deg = Math.round((direction * 180) / Math.PI);
  return cached(`wheel|${color}|${deg}`, () => [
    new Style({
      zIndex: 5,
      image: new CircleStyle({ radius: 5, fill: new Fill({ color: mapTheme().halo }), stroke: new Stroke({ color, width: 2 }) }),
    }),
    new Style({
      zIndex: 6,
      image: new RegularShape({
        points: 2,
        radius: 9,
        angle: Math.PI / 2,
        rotation: (-deg * Math.PI) / 180,
        rotateWithView: true,
        stroke: new Stroke({ color, width: 1.5 }),
      }),
    }),
  ]);
}

/** Features of fence runs: one line per element, feet marks, wheels. */
export function fenceFeatures(runs: readonly FenceRun[], elementLength: number, opts: FenceDrawOptions = {}): Feature[] {
  const features: Feature[] = [];
  for (const run of runs) {
    const selected = !!opts.selected?.has(run.id);
    const faded = !!opts.faded?.has(run.id);
    const color = opts.color ?? (selected ? mapTheme().selected : mapTheme().zaun);
    const segments = elementSegments(run, elementLength);
    const movable = new Map(run.rollers.map((r) => [r.elementIndex, r.side]));
    for (let i = 0; i < run.count; i++) {
      const f = new Feature(new LineString(segments[i]!));
      const highlighted = opts.element?.runId === run.id && opts.element.index === i;
      f.setStyle(lineStyles(color, movable.has(i), faded, highlighted));
      features.push(f);
    }
    if (faded) continue;
    if (opts.ticks !== false) {
      const ticks = new Feature(new MultiPoint(footPoints(run, elementLength)));
      ticks.setStyle(tickStyle(color, run.direction));
      features.push(ticks);
    }
    for (const [i, side] of movable) {
      if (i >= run.count) continue;
      const at = side === 'start' ? segments[i]![0] : segments[i]![1];
      const w = new Feature(new Point(at));
      w.setStyle(wheelStyle(color, run.direction));
      features.push(w);
    }
  }
  return features;
}

const gapLine = new Style({ zIndex: 7, stroke: new Stroke({ color: mapTheme().danger, width: 2, lineDash: [3, 3] }) });

/** Residual gaps between joined runs (rings that whole elements cannot close exactly). */
export function gapFeatures(gaps: readonly FenceJoint[], labels: boolean): Feature[] {
  return gaps.map((g) => {
    const f = new Feature(new LineString([g.point, g.gapTo]));
    const text = `Lücke ${formatDecimal(g.gap, 2)} m`;
    f.setStyle((_feature, resolution) =>
      labels && visibleAt('labels', resolution)
        ? [gapLine, cached(`gap-label|${text}`, () => labelStyle(text))]
        : gapLine,
    );
    return f;
  });
}

function labelStyle(text: string): Style {
  return new Style({
    zIndex: 8,
    text: new Text({
      text,
      font: mapTheme().font,
      offsetY: -12,
      fill: new Fill({ color: mapTheme().danger }),
      stroke: new Stroke({ color: mapTheme().halo, width: 3 }),
      overflow: true,
    }),
  });
}

/** Text next to a point, e.g. "12 Elemente · 42,0 m · Maus +0,8 m" while drawing. */
export function textFeature(at: Vec2, text: string): Feature {
  const f = new Feature(new Point(at));
  f.setStyle(
    cached(
      `text|${text}`,
      () =>
        new Style({
          zIndex: 10,
          text: new Text({
            text,
            font: mapTheme().fontStrong,
            offsetX: 14,
            offsetY: -14,
            textAlign: 'left',
            fill: new Fill({ color: mapTheme().label }),
            backgroundFill: new Fill({ color: mapTheme().surface }),
            backgroundStroke: new Stroke({ color: mapTheme().border, width: 1 }),
            padding: [3, 6, 3, 6],
          }),
        }),
    ),
  );
  return f;
}

/** Redraws the fence layer. Fences are few (hundreds of elements), so a full rebuild is cheap. */
export function renderFences(
  source: VectorSource,
  runs: readonly FenceRun[],
  elementLength: number,
  gaps: readonly FenceJoint[],
  opts: FenceDrawOptions & { labels: boolean; resolution: number },
) {
  source.clear(true);
  opts = { ...opts, ticks: visibleAt('fenceTicks', opts.resolution) };
  source.addFeatures([...fenceFeatures(runs, elementLength, opts), ...gapFeatures(gaps, opts.labels)]);
}
