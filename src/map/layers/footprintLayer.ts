import Feature from 'ol/Feature';
import MultiPolygon from 'ol/geom/MultiPolygon';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import type VectorSource from 'ol/source/Vector';
import { Fill, Stroke, Style, Text } from 'ol/style';
import type { FeatureLike } from 'ol/Feature';
import { entryOf } from '../../domain/catalog/footprints';
import { projectShapeIndex } from '../../domain/footprints/shapes';
import { LOOSE_TENT_COLOR } from '../../domain/stands/colors';
import { standShapes } from '../../domain/stands/grouping';
import { unionOutline } from '../../domain/stands/outline';
import { centroidOf } from '../../domain/stands/snapping';
import type { Project } from '../../domain/types';

/** Stand names and object labels appear at or below this resolution (m/px). */
export const LABEL_MAX_RESOLUTION = 0.5;

export const SELECTION_COLOR = '#1565c0';
const CONFLICT_COLOR = '#d32f2f';

export interface RenderState {
  selectedFootprints: Set<string>;
  selectedStands: Set<string>;
  conflicts: Set<string>;
  /** Footprints being dragged: drawn faded. */
  moving: Set<string>;
  labels: boolean;
}

function rgba(hex: string, alpha: number) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const styleCache = new Map<string, Style>();
const cached = (key: string, make: () => Style) => {
  let s = styleCache.get(key);
  if (!s) {
    s = make();
    styleCache.set(key, s);
  }
  return s;
};

function labelStyle(text: string, bold: boolean) {
  return new Style({
    zIndex: 4,
    text: new Text({
      text,
      font: `${bold ? '600 14px' : '12px'} system-ui, sans-serif`,
      fill: new Fill({ color: '#1f2a24' }),
      stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 3 }),
      overflow: true,
    }),
  });
}

/** Style function for the footprint layer; reads the properties set by `FootprintRenderer`. */
export function footprintStyle(labelsOn: () => boolean) {
  return (feature: FeatureLike, resolution: number): Style | Style[] | undefined => {
    const type = feature.get('type') as string;
    if (type === 'footprint') {
      const color = feature.get('color') as string;
      const conflict = !!feature.get('conflict');
      const selected = !!feature.get('selected');
      const moving = !!feature.get('moving');
      const key = `fp|${color}|${conflict}|${selected}|${moving}`;
      const shape = cached(
        key,
        () =>
          new Style({
            zIndex: selected ? 2 : 1,
            fill: new Fill({ color: conflict ? rgba(CONFLICT_COLOR, 0.45) : rgba(color, moving ? 0.25 : 0.7) }),
            stroke: new Stroke({
              color: selected ? SELECTION_COLOR : conflict ? CONFLICT_COLOR : 'rgba(40,40,40,0.9)',
              width: selected ? 3 : 1.25,
              lineDash: moving ? [4, 4] : undefined,
            }),
          }),
      );
      const label = feature.get('label') as string | undefined;
      if (!label || !labelsOn() || resolution > LABEL_MAX_RESOLUTION) return shape;
      return [shape, cached(`label|${label}`, () => labelStyle(label, false))];
    }
    if (type === 'stand-outline') {
      const selected = !!feature.get('selected');
      return cached(
        `outline|${selected}`,
        () =>
          new Style({
            zIndex: 3,
            stroke: new Stroke({ color: selected ? SELECTION_COLOR : '#1f2a24', width: selected ? 3.5 : 2.5 }),
          }),
      );
    }
    if (type === 'stand-label') {
      if (!labelsOn() || resolution > LABEL_MAX_RESOLUTION) return undefined;
      const name = feature.get('name') as string;
      return cached(`stand-label|${name}`, () => labelStyle(name, true));
    }
    return undefined;
  };
}

function setIfChanged(feature: Feature, key: string, value: unknown) {
  if (feature.get(key) !== value) feature.set(key, value);
}

/**
 * Keeps the footprint layer in sync with the project. Footprint features are only touched when
 * their footprint, catalog entry or render flags change; stand outlines are rebuilt per stand
 * when its tents change.
 */
export class FootprintRenderer {
  private readonly source: VectorSource;
  private readonly footprints = new Map<string, { key: unknown[]; feature: Feature }>();
  private readonly stands = new Map<string, { key: unknown[]; outline: Feature; label: Feature }>();

  constructor(source: VectorSource) {
    this.source = source;
  }

  sync(project: Project, state: RenderState) {
    const index = projectShapeIndex(project);
    const standsById = new Map(project.stands.map((s) => [s.id, s]));
    const seen = new Set<string>();

    for (const fp of project.footprints) {
      seen.add(fp.id);
      const entry = entryOf(project, fp);
      const shape = index.byId.get(fp.id)!;
      const key = [fp, entry];
      let item = this.footprints.get(fp.id);
      if (!item) {
        const feature = new Feature({ type: 'footprint', geometry: new Polygon([shape.corners]) });
        feature.setId(fp.id);
        item = { key, feature };
        this.footprints.set(fp.id, item);
        this.source.addFeature(feature);
      } else if (item.key[0] !== fp || item.key[1] !== entry) {
        (item.feature.getGeometry() as Polygon).setCoordinates([shape.corners]);
        item.key = key;
      }
      const f = item.feature;
      const stand = fp.standId ? standsById.get(fp.standId) : undefined;
      setIfChanged(f, 'color', fp.kind === 'tent' ? (stand?.color ?? LOOSE_TENT_COLOR) : entry.color);
      // Only pitches show a label (operator); tents have none (stage 3).
      setIfChanged(f, 'label', fp.kind === 'pitch' ? fp.label : undefined);
      setIfChanged(f, 'conflict', state.conflicts.has(fp.id));
      setIfChanged(f, 'selected', state.selectedFootprints.has(fp.id));
      setIfChanged(f, 'moving', state.moving.has(fp.id));
    }
    for (const [id, item] of this.footprints) {
      if (seen.has(id)) continue;
      this.source.removeFeature(item.feature);
      this.footprints.delete(id);
    }

    const seenStands = new Set<string>();
    for (const stand of project.stands) {
      seenStands.add(stand.id);
      const shapes = standShapes(project, stand);
      const key = [stand, ...shapes.map((s) => project.footprints.find((f) => f.id === s.id))];
      let item = this.stands.get(stand.id);
      const changed = !item || item.key.length !== key.length || item.key.some((k, i) => k !== key[i]);
      if (changed) {
        const outline = unionOutline(shapes);
        const center = centroidOf(shapes);
        if (!item) {
          const o = new Feature({ type: 'stand-outline', geometry: new MultiPolygon(outline) });
          const l = new Feature({ type: 'stand-label', geometry: new Point(center) });
          item = { key, outline: o, label: l };
          this.stands.set(stand.id, item);
          this.source.addFeatures([o, l]);
        } else {
          (item.outline.getGeometry() as MultiPolygon).setCoordinates(outline);
          (item.label.getGeometry() as Point).setCoordinates(center);
          item.key = key;
        }
      }
      setIfChanged(item!.outline, 'selected', state.selectedStands.has(stand.id));
      setIfChanged(item!.label, 'name', stand.locked ? `🔒 ${stand.name ?? ''}`.trim() : (stand.name ?? ''));
    }
    for (const [id, item] of this.stands) {
      if (seenStands.has(id)) continue;
      this.source.removeFeatures([item.outline, item.label]);
      this.stands.delete(id);
    }
  }

  /** Clears everything, e.g. when another project is opened. */
  reset() {
    this.source.clear();
    this.footprints.clear();
    this.stands.clear();
  }
}
