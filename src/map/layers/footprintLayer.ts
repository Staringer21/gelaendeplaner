import Feature from 'ol/Feature';
import MultiLineString from 'ol/geom/MultiLineString';
import MultiPolygon from 'ol/geom/MultiPolygon';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import type VectorSource from 'ol/source/Vector';
import { Fill, Icon, Stroke, Style, Text } from 'ol/style';
import type { FeatureLike } from 'ol/Feature';
import { entryOf } from '../../domain/catalog/footprints';
import { projectShapeIndex, type Shape } from '../../domain/footprints/shapes';
import { localToWorld } from '../../domain/geometry/rect';
import { standShapes } from '../../domain/stands/grouping';
import { unionOutline } from '../../domain/stands/outline';
import { centroidOf } from '../../domain/stands/snapping';
import type { Project } from '../../domain/types';
import { visibleAt } from '../displaySettings';
import { mapTheme, withAlpha } from '../theme';

/** Selection colour of all map layers (amber, DESIGN.md §5). */
export const selectionColor = () => mapTheme().selected;

export interface RenderState {
  selectedFootprints: Set<string>;
  selectedStands: Set<string>;
  conflicts: Set<string>;
  /** Footprints being dragged: drawn faded. */
  moving: Set<string>;
  labels: boolean;
}

/** Loose tents have no colour of their own: they are drawn in the plain tent outline colour. */
const LOOSE = 'loose';

const styleCache = new Map<string, Style>();
const cached = (key: string, make: () => Style) => {
  let s = styleCache.get(key);
  if (!s) {
    s = make();
    styleCache.set(key, s);
  }
  return s;
};

/** Map label: Inter 12/500 (stands 13/600), light text with a 3 px dark halo (DESIGN.md §5). */
export function labelStyle(text: string, bold: boolean) {
  const t = mapTheme();
  return new Style({
    zIndex: 4,
    text: new Text({
      text,
      font: bold ? t.fontStrong : t.font,
      fill: new Fill({ color: t.label }),
      stroke: new Stroke({ color: t.halo, width: 3 }),
      overflow: true,
    }),
  });
}

/** Lucide "lock" above a locked stand's name (no emoji on the map). */
function lockStyle(): Style {
  const t = mapTheme();
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24">` +
    `<circle cx="12" cy="12" r="12" fill="${t.halo}"/>` +
    `<g fill="none" stroke="${t.label}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(4.8 4.8) scale(0.6)">` +
    `<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></g></svg>`;
  return new Style({ zIndex: 4, image: new Icon({ src: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, displacement: [0, 20] }) });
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
      const shape = cached(key, () => {
        // Outlines first (DESIGN.md §5); stands and areas keep their colour as outline plus a light
        // fill so they stay apart on the aerial image (stage 10 decision "Mischform").
        const t = mapTheme();
        const base = color === LOOSE ? t.tent : color;
        const stroke = selected ? t.selected : conflict ? t.danger : base;
        const fill = selected ? withAlpha(t.selected, 0.25) : conflict ? withAlpha(t.danger, 0.3) : withAlpha(base, color === LOOSE ? 0.08 : moving ? 0.1 : 0.2);
        return new Style({
          zIndex: selected ? 2 : 1,
          fill: new Fill({ color: fill }),
          stroke: new Stroke({ color: stroke, width: selected ? 2 : 1.5, lineDash: moving ? [4, 4] : undefined }),
        });
      });
      const styles: Style[] = [shape];
      const arrow = feature.get('arrow') as MultiLineString | undefined;
      if (arrow) styles.push(arrowStyle(arrow, selected));
      const label = feature.get('label') as string | undefined;
      if (label && labelsOn() && visibleAt('labels', resolution)) styles.push(cached(`label|${label}`, () => labelStyle(label, false)));
      return styles.length === 1 ? shape : styles;
    }
    if (type === 'stand-outline') {
      const selected = !!feature.get('selected');
      const color = feature.get('color') as string;
      return cached(`outline|${selected}|${color}`, () => {
        const t = mapTheme();
        return new Style({ zIndex: 3, stroke: new Stroke({ color: selected ? t.selected : color, width: selected ? 3 : 2.5 }) });
      });
    }
    if (type === 'stand-label') {
      if (!labelsOn() || !visibleAt('labels', resolution)) return undefined;
      const name = feature.get('name') as string;
      const label = cached(`stand-label|${name}`, () => labelStyle(name, true));
      return feature.get('locked') ? [label, cached('lock', lockStyle)] : label;
    }
    return undefined;
  };
}

/** Walking-direction arrow (special structures with `symbol: 'arrow'`); geometry per feature. */
function arrowStyle(geometry: MultiLineString, selected: boolean): Style {
  return new Style({
    zIndex: 2,
    geometry,
    stroke: new Stroke({ color: selected ? mapTheme().selected : mapTheme().label, width: 2.5, lineCap: 'round', lineJoin: 'round' }),
  });
}

/** Arrow along the local +y axis of a shape: shaft plus head, sized to fit the rectangle. */
export function arrowGeometry(shape: Shape): MultiLineString {
  const len = shape.depth * 0.7;
  const head = Math.min(len * 0.35, shape.width * 0.3);
  const w = (local: [number, number]) => localToWorld(shape.placement, local);
  return new MultiLineString([
    [w([0, -len / 2]), w([0, len / 2])],
    [w([-head, len / 2 - head]), w([0, len / 2]), w([head, len / 2 - head])],
  ]);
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
      const key: unknown[] = [fp, entry];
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
      if (entry.symbol === 'arrow') {
        if (f.get('arrowKey') !== shape) {
          f.set('arrow', arrowGeometry(shape));
          f.set('arrowKey', shape);
        }
      } else if (f.get('arrow')) {
        f.unset('arrow');
        f.unset('arrowKey');
      }
      const stand = fp.standId ? standsById.get(fp.standId) : undefined;
      setIfChanged(f, 'color', stand ? stand.color : fp.kind === 'tent' ? LOOSE : entry.color);
      // Pitches show their operator, special structures their designation or type; tents and
      // stage areas have none (their stand carries the name).
      setIfChanged(f, 'label', fp.kind === 'pitch' ? fp.label : fp.kind === 'special' ? fp.label?.trim() || entry.name : undefined);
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
      setIfChanged(item!.outline, 'color', stand.color);
      const name = stand.kind === 'stage' && stand.name ? `♪ ${stand.name}` : (stand.name ?? '');
      setIfChanged(item!.label, 'name', name);
      setIfChanged(item!.label, 'locked', !!stand.locked);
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
