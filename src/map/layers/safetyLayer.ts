import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import MultiPolygon from 'ol/geom/MultiPolygon';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import type VectorSource from 'ol/source/Vector';
import { Fill, RegularShape, Stroke, Style, Text } from 'ol/style';
import { polylineLength } from '../../domain/network/graph';
import { symbolDef, type SignGroup } from '../../domain/safety/catalog';
import { pointAlong, polygonArea, routeBand, safetyAnchor } from '../../domain/safety/geometry';
import type { PlanLabel, SafetyObject, Vec2 } from '../../domain/types';
import { mapTheme, withAlpha } from '../theme';

/**
 * Safety objects on the map (stage 12): areas with name and m², escape routes as green bands,
 * exits with their opening and escape arrow, signs as small coloured plates with a code,
 * dimensions and free labels. Drawn above the plan; the preview layer reuses `safetyFeatures`.
 */

export interface SafetyRenderOptions {
  selected: ReadonlySet<string>;
  /** Objects being moved: drawn by the preview, hidden here. */
  faded: ReadonlySet<string>;
  labels: boolean;
  resolution: number;
}

const decimal = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
export const metresText = (v: number) => `${decimal.format(v)} m`;

export function signColor(group: SignGroup): string {
  const t = mapTheme();
  return group === 'fire' ? t.signFire : group === 'rescue' ? t.rettungsweg : group === 'info' ? t.signInfo : t.signHazard;
}

/** OpenLayers turns text clockwise; the plan stores counter-clockwise radians. Keep text upright. */
function readableRotation(angle: number): number {
  let a = -angle;
  while (a > Math.PI / 2) a -= Math.PI;
  while (a < -Math.PI / 2) a += Math.PI;
  return a;
}

function label(at: Vec2, text: string, opts: { font?: string; rotation?: number; offsetY?: number; color?: string; z?: number } = {}): Feature {
  const t = mapTheme();
  const f = new Feature(new Point(at));
  f.setStyle(
    new Style({
      zIndex: opts.z ?? 40,
      text: new Text({
        text,
        font: opts.font ?? t.font,
        rotation: opts.rotation ?? 0,
        offsetY: opts.offsetY ?? 0,
        fill: new Fill({ color: opts.color ?? t.label }),
        stroke: new Stroke({ color: t.halo, width: 3 }),
        overflow: true,
      }),
    }),
  );
  return f;
}

function arrowHead(at: Vec2, angle: number, color: string, radius = 6, z = 36): Feature {
  const f = new Feature(new Point(at));
  f.setStyle(
    new Style({
      zIndex: z,
      image: new RegularShape({
        points: 3,
        radius,
        // A triangle points up at rotation 0; OpenLayers rotates clockwise.
        rotation: Math.PI / 2 - angle,
        fill: new Fill({ color }),
        stroke: new Stroke({ color: mapTheme().halo, width: 1 }),
      }),
    }),
  );
  return f;
}

const LABEL_FONT: Record<PlanLabel['size'], () => string> = {
  street: () => `italic 600 15px ${fontFamily()}`,
  number: () => `600 12px ${fontFamily()}`,
  note: () => `500 11px ${fontFamily()}`,
};

function fontFamily(): string {
  const m = /px (.*)$/.exec(mapTheme().font);
  return m?.[1] ?? 'sans-serif';
}

/** Features of the given objects; `selected` ones are drawn in the selection colour. */
export function safetyFeatures(objects: readonly SafetyObject[], opts: SafetyRenderOptions): Feature[] {
  const t = mapTheme();
  const SEL = t.selected;
  const out: Feature[] = [];
  const r = opts.resolution;

  for (const o of objects) {
    if (opts.faded.has(o.id)) continue;
    const sel = opts.selected.has(o.id);
    switch (o.type) {
      case 'area': {
        if (o.points.length < 2) break;
        const ring = [...o.points, o.points[0]!];
        const color = o.kind === 'freihalte' ? t.danger : o.kind === 'halteverbot' ? t.warn : t.muted;
        const f = new Feature(o.points.length >= 3 ? new Polygon([ring]) : new LineString(o.points));
        f.setStyle(
          new Style({
            zIndex: sel ? 5 : 1,
            fill: new Fill({ color: withAlpha(sel ? SEL : color, o.kind === 'besucher' ? 0.06 : 0.14) }),
            stroke: new Stroke({ color: sel ? SEL : color, width: sel ? 2.5 : 1.5, lineDash: o.kind === 'besucher' ? [8, 5] : [4, 4] }),
          }),
        );
        out.push(f);
        if (opts.labels && o.points.length >= 3) {
          const name = o.name.trim() || (o.kind === 'besucher' ? 'Besucherfläche' : o.kind === 'freihalte' ? 'Freihaltefläche' : 'Halteverbot');
          out.push(label(safetyAnchor(o), `${name} · ${whole.format(polygonArea(o.points))} m²`, { color: sel ? SEL : t.label, z: 30 }));
        }
        break;
      }
      case 'route': {
        if (o.points.length < 2) break;
        const green = sel ? SEL : t.rettungsweg;
        const band = new Feature(new MultiPolygon(routeBand(o).map((ring) => [ring])));
        band.setStyle(
          new Style({ zIndex: 10, fill: new Fill({ color: withAlpha(green, 0.32) }), stroke: new Stroke({ color: green, width: sel ? 2.5 : 1.5 }) }),
        );
        out.push(band);
        const axis = new Feature(new LineString(o.points));
        axis.setStyle(new Style({ zIndex: 11, stroke: new Stroke({ color: withAlpha(green, 0.9), width: 1, lineDash: [6, 6] }) }));
        out.push(axis);
        // Arrows every ~80 px point in the escape direction (drawing order).
        const len = polylineLength(o.points);
        const step = Math.max(80 * r, 1);
        const n = Math.max(1, Math.floor(len / step));
        for (let i = 1; i <= n; i++) {
          const { point, angle } = pointAlong(o.points, i === n ? len - Math.min(len * 0.05, 4 * r) : (i * len) / (n + 1));
          out.push(arrowHead(point, angle, green, 6, 12));
        }
        if (opts.labels) {
          const mid = pointAlong(o.points, len / 2);
          const name = o.name.trim() || 'Rettungsweg';
          out.push(label(mid.point, `${name} · ${metresText(o.width)}`, { rotation: readableRotation(mid.angle), offsetY: 0, color: sel ? SEL : t.label, z: 41 }));
        }
        break;
      }
      case 'exit': {
        const green = sel ? SEL : t.rettungsweg;
        const d: Vec2 = [Math.cos(o.direction), Math.sin(o.direction)];
        const n: Vec2 = [-d[1], d[0]];
        const h = o.width / 2;
        const [x, y] = o.position;
        const opening = new Feature(new LineString([[x - n[0] * h, y - n[1] * h], [x + n[0] * h, y + n[1] * h]]));
        opening.setStyle(new Style({ zIndex: 34, stroke: new Stroke({ color: green, width: 5, lineCap: 'butt' }) }));
        out.push(opening);
        const reach = Math.max(o.width, 28 * r);
        const tip: Vec2 = [x + d[0] * reach, y + d[1] * reach];
        const shaft = new Feature(new LineString([o.position, tip]));
        shaft.setStyle(new Style({ zIndex: 35, stroke: new Stroke({ color: green, width: 2.5 }) }));
        out.push(shaft);
        out.push(arrowHead(tip, o.direction, green, 7));
        if (opts.labels) {
          const name = o.name.trim() || (o.kind === 'tor' ? 'Tor' : 'Notausgang');
          out.push(label(o.position, `${name} · ${metresText(o.width)}`, { offsetY: 16, color: sel ? SEL : t.label, z: 42 }));
        }
        break;
      }
      case 'symbol': {
        const def = symbolDef(o.kind);
        const hazard = def.group === 'hazard';
        const f = new Feature(new Point(o.position));
        f.setStyle([
          new Style({
            zIndex: 50,
            image: new RegularShape({
              points: hazard ? 3 : 4,
              radius: hazard ? 14 : 12,
              angle: hazard ? 0 : Math.PI / 4,
              fill: new Fill({ color: signColor(def.group) }),
              stroke: new Stroke({ color: sel ? SEL : t.halo, width: sel ? 3 : 1.5 }),
            }),
          }),
          new Style({
            zIndex: 51,
            text: new Text({
              text: def.code,
              font: `700 ${def.code.length > 2 ? 8 : 10}px ${fontFamily()}`,
              offsetY: hazard ? 3 : 1,
              fill: new Fill({ color: hazard ? t.halo : t.label }),
            }),
          }),
        ]);
        out.push(f);
        if (opts.labels && o.note.trim()) out.push(label(o.position, o.note.trim(), { font: t.fontSmall, offsetY: 20, z: 43 }));
        break;
      }
      case 'dimension': {
        const color = sel ? SEL : t.label;
        const a = o.from;
        const b = o.to;
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const n: Vec2 = [-Math.sin(angle) * 6 * r, Math.cos(angle) * 6 * r];
        const f = new Feature(new LineString([a, b]));
        f.setStyle(new Style({ zIndex: 45, stroke: new Stroke({ color, width: 1.5 }) }));
        out.push(f);
        for (const p of [a, b]) {
          const tick = new Feature(new LineString([[p[0] - n[0], p[1] - n[1]], [p[0] + n[0], p[1] + n[1]]]));
          tick.setStyle(new Style({ zIndex: 45, stroke: new Stroke({ color, width: 1.5 }) }));
          out.push(tick);
        }
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        out.push(label([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], metresText(len), { rotation: readableRotation(angle), offsetY: -9, color, z: 46 }));
        break;
      }
      case 'label': {
        const text = o.text.trim() || 'Beschriftung';
        out.push(label(o.position, text, { font: LABEL_FONT[o.size](), rotation: -o.rotation, color: sel ? SEL : t.label, z: 47 }));
        break;
      }
    }
  }
  return out;
}

export function renderSafety(source: VectorSource, objects: readonly SafetyObject[], opts: SafetyRenderOptions) {
  source.clear(true);
  source.addFeatures(safetyFeatures(objects, opts));
}
