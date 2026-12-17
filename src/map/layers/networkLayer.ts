import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import type VectorSource from 'ol/source/Vector';
import { Circle as CircleStyle, Fill, RegularShape, Stroke, Style, Text } from 'ol/style';
import { NETWORK } from '../../domain/config';
import {
  cableLength,
  networkIndex,
  polylineLength,
  reachesSource,
  segmentRating,
  slicePolyline,
  upstream as upstreamOf,
} from '../../domain/network/graph';
import { nodeUtilization } from '../../domain/network/report';
import type { Medium, NetworkNode, Project } from '../../domain/types';
import { formatDecimal, nodeName } from '../../ui/names';
import { visibleAt } from '../displaySettings';
import { SELECTION_COLOR } from './footprintLayer';

/** Cable length labels appear at or below this resolution (m/px). */

export const MEDIUM_COLOR: Record<Medium, string> = { power: '#f57c00', water: '#1e88e5' };
const PATH_COLOR = 'rgba(255, 213, 79, 0.9)';
const HALO = 'rgba(255, 255, 255, 0.85)';

/** Utilisation colours: green below 80 %, yellow up to 100 %, red above. */
export function utilizationColor(u: number | undefined): string {
  if (u === undefined) return '#9e9e9e';
  if (u > 1) return '#e53935';
  if (u >= NETWORK.warnUtilization) return '#fbc02d';
  return '#43a047';
}

const cache = new Map<string, Style | Style[]>();
function cached<T extends Style | Style[]>(key: string, make: () => T): T {
  let s = cache.get(key);
  if (!s) {
    s = make();
    cache.set(key, s);
  }
  return s as T;
}

export function cableStyle(color: string, width: number, opts: { selected?: boolean; path?: boolean; faded?: boolean; error?: boolean }) {
  const key = `cable|${color}|${width}|${!!opts.selected}|${!!opts.path}|${!!opts.faded}|${!!opts.error}`;
  return cached(key, () => {
    const styles: Style[] = [];
    if (opts.path) styles.push(new Style({ zIndex: 1, stroke: new Stroke({ color: PATH_COLOR, width: width + 9 }) }));
    if (opts.selected) styles.push(new Style({ zIndex: 2, stroke: new Stroke({ color: SELECTION_COLOR, width: width + 5 }) }));
    styles.push(new Style({ zIndex: 3, stroke: new Stroke({ color: HALO, width: width + 2.5 }) }));
    styles.push(
      new Style({
        zIndex: 4,
        stroke: new Stroke({
          color: opts.error ? '#d32f2f' : opts.faded ? 'rgba(120,120,120,0.5)' : color,
          width,
          lineDash: opts.faded || opts.error ? [6, 4] : undefined,
        }),
      }),
    );
    return styles;
  });
}

export function nodeStyle(
  type: NetworkNode['type'],
  medium: Medium,
  fill: string,
  opts: { selected?: boolean; off?: boolean; unconnected?: boolean; path?: boolean },
): Style[] {
  const key = `node|${type}|${medium}|${fill}|${!!opts.selected}|${!!opts.off}|${!!opts.unconnected}|${!!opts.path}`;
  return cached(key, () => {
    const stroke = new Stroke({ color: opts.unconnected ? '#d32f2f' : '#263238', width: opts.unconnected ? 2.5 : 1.5 });
    const fillStyle = new Fill({ color: opts.off ? '#ffffff' : fill });
    const image =
      type === 'source'
        ? new RegularShape({ points: 4, radius: 10, angle: Math.PI / 4, fill: fillStyle, stroke })
        : type === 'distributor'
          ? new RegularShape({ points: 4, radius: 9, angle: 0, fill: fillStyle, stroke })
          : new CircleStyle({ radius: 6, fill: fillStyle, stroke });
    const styles: Style[] = [];
    if (opts.path || opts.selected) {
      styles.push(
        new Style({
          zIndex: 9,
          image: new CircleStyle({
            radius: type === 'consumer' ? 10 : 14,
            fill: new Fill({ color: opts.selected ? 'rgba(21, 101, 192, 0.25)' : PATH_COLOR }),
            stroke: opts.selected ? new Stroke({ color: SELECTION_COLOR, width: 2 }) : undefined,
          }),
        }),
      );
    }
    styles.push(new Style({ zIndex: 10, image }));
    return styles;
  });
}

function textStyle(text: string, offsetY: number) {
  return new Style({
    zIndex: 11,
    text: new Text({
      text,
      font: '12px system-ui, sans-serif',
      offsetY,
      fill: new Fill({ color: '#1f2a24' }),
      stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 3 }),
      overflow: true,
    }),
  });
}

export interface NetworkDrawOptions {
  medium: Medium;
  selectedNodes: ReadonlySet<string>;
  selectedSegments: ReadonlySet<string>;
  /** Cables and nodes on the way from the selection to its source. */
  path: { segments: ReadonlySet<string>; nodes: ReadonlySet<string> };
  /** Drawn faded (being moved; the preview shows the new place). */
  faded: ReadonlySet<string>;
  labels: boolean;
  resolution: number;
}

export function renderNetwork(source: VectorSource, project: Project, o: NetworkDrawOptions): void {
  const ix = networkIndex(project);
  const features: Feature[] = [];
  const color = MEDIUM_COLOR[o.medium];

  // Parallel cables lie exactly on the cables they follow: a bundle looks like one line.
  for (const s of project.segments) {
    if (s.medium !== o.medium) continue;
    const points = ix.routes.get(s.id) ?? [];
    if (points.length < 2) continue;
    const rating = segmentRating(ix, s);
    const f = new Feature(new LineString(points));
    f.setStyle(
      cableStyle(color, rating === 32 ? 4 : 2.5, {
        selected: o.selectedSegments.has(s.id),
        path: o.path.segments.has(s.id),
        faded: o.faded.has(s.id),
      }),
    );
    f.set('segmentId', s.id);
    features.push(f);
    if (o.labels && visibleAt('cableLabels', o.resolution)) {
      const route = ix.routes.get(s.id) ?? [];
      const own = route.slice(Math.max(0, route.length - s.vertices.length - 2));
      const mid = slicePolyline(own, polylineLength(own) / 2).at(-1)!;
      const t = new Feature(new Point(mid));
      t.setStyle(textStyle(`${formatDecimal(cableLength(polylineLength(route)), 1)} m`, -10));
      features.push(t);
    }
  }

  for (const n of project.nodes) {
    if (n.medium !== o.medium) continue;
    const at = ix.positions.get(n.id);
    if (!at) continue;
    const fill =
      n.type === 'consumer'
        ? color
        : o.medium === 'power'
          ? utilizationColor(nodeUtilization(project, n.id))
          : '#bbdefb';
    const f = new Feature(new Point(at));
    f.setStyle(
      nodeStyle(n.type, n.medium, o.faded.has(n.id) ? 'rgba(200,200,200,0.6)' : fill, {
        selected: o.selectedNodes.has(n.id),
        off: n.type === 'consumer' && !!n.off,
        unconnected: n.type === 'consumer' && !n.off && !reachesSource(ix, n.id),
        path: o.path.nodes.has(n.id),
      }),
    );
    f.set('nodeId', n.id);
    features.push(f);
    if (o.labels && visibleAt('labels', o.resolution) && !(n.type === 'consumer' && n.foodTruck)) {
      const label = new Feature(new Point(at));
      // Water labels above the point, power labels below: both media may share a spot (toilet trailer).
      const offset = (n.type === 'consumer' ? 16 : 20) * (o.medium === 'water' ? -1 : 1);
      label.setStyle(textStyle(nodeName(project, n), offset));
      features.push(label);
    }
  }
  source.clear(true);
  source.addFeatures(features);
}

/** Cables and feeding nodes from the selected nodes and cables up to their sources. */
export function selectionPath(project: Project, nodeIds: string[], segmentIds: string[]) {
  const ix = networkIndex(project);
  const segments = new Set<string>();
  const nodes = new Set<string>();
  const up = (nodeId: string) => {
    for (const s of upstreamOf(ix, nodeId)) {
      segments.add(s.id);
      nodes.add(s.from.nodeId);
    }
  };
  for (const id of nodeIds) up(id);
  for (const id of segmentIds) {
    const s = ix.segments.get(id);
    if (!s) continue;
    nodes.add(s.from.nodeId);
    up(s.from.nodeId);
  }
  return { segments, nodes };
}
