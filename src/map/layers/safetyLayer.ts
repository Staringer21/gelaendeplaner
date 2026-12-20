import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import MultiPolygon from 'ol/geom/MultiPolygon';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import type VectorSource from 'ol/source/Vector';
import { Fill, Icon, RegularShape, Stroke, Style, Text } from 'ol/style';
import { polylineLength } from '../../domain/network/graph';
import { symbolPosition } from '../../domain/safety/attach';
import { EXIT_LABEL, symbolDef, type SignGroup } from '../../domain/safety/catalog';
import { exitGeometry } from '../../domain/safety/exits';
import { corridorBand, pointAlong, polygonArea, safetyAnchor, type SafetyContext } from '../../domain/safety/geometry';
import type { PlanLabel, SafetyObject, Vec2 } from '../../domain/types';
import { mapTheme, withAlpha } from '../theme';

/**
 * Safety objects on the map (stage 12): areas with name and m², exits (corridors as green bands
 * with the exit sign at the start and the escape arrow at the end, fence exits as a green opening),
 * boundaries without fence, signs as small coloured plates with a code, dimensions and free
 * labels. Drawn above the plan; the preview layer reuses `safetyFeatures`.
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

const exitSignCache = new Map<string, Style>();

/** Notausgang sign: green plate with a running figure and a door (after ISO 7010 E001). */
function exitSign(at: Vec2, selected: boolean): Feature {
  const t = mapTheme();
  const green = t.rettungsweg;
  const key = `${green}|${t.halo}|${selected ? t.selected : ''}`;
  let style = exitSignCache.get(key);
  if (!style) {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20" viewBox="0 0 30 20">` +
      `<rect x="1" y="1" width="28" height="18" rx="2" fill="${green}" stroke="${selected ? t.selected : t.halo}" stroke-width="${selected ? 2 : 1.2}"/>` +
      `<rect x="19.5" y="3.5" width="7" height="13" fill="none" stroke="#fff" stroke-width="1.4"/>` +
      `<circle cx="11" cy="4.6" r="1.9" fill="#fff"/>` +
      `<path d="M10.2 7.4 L8.4 11.6 L5.2 14.6 M8.4 11.6 L11.4 13.4 L11 17.2 M10.2 7.4 L13.6 10 L16.6 9.2 M10.2 8.2 L6.4 9.2" ` +
      `stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    style = new Style({ zIndex: 52, image: new Icon({ src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width: 30, height: 20 }) });
    exitSignCache.set(key, style);
  }
  const f = new Feature(new Point(at));
  f.setStyle(style);
  return f;
}

/** Arrow from `from` in direction `angle`, `reach` metres long. */
function escapeArrow(from: Vec2, angle: number, reach: number, color: string): Feature[] {
  const tip: Vec2 = [from[0] + Math.cos(angle) * reach, from[1] + Math.sin(angle) * reach];
  const shaft = new Feature(new LineString([from, tip]));
  shaft.setStyle(new Style({ zIndex: 35, stroke: new Stroke({ color, width: 3 }) }));
  return [shaft, arrowHead(tip, angle, color, 8)];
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
export function safetyFeatures(ctx: SafetyContext, objects: readonly SafetyObject[], opts: SafetyRenderOptions): Feature[] {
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
          out.push(label(safetyAnchor(ctx, o)!, `${name} · ${whole.format(polygonArea(o.points))} m²`, { color: sel ? SEL : t.label, z: 30 }));
        }
        break;
      }
      case 'boundary': {
        if (o.points.length < 2) break;
        const f = new Feature(new LineString(o.points));
        f.setStyle(new Style({ zIndex: 20, stroke: new Stroke({ color: sel ? SEL : t.zaun, width: sel ? 3.5 : 2.5, lineDash: [12, 4, 2, 4] }) }));
        out.push(f);
        break;
      }
      case 'exit': {
        const g = exitGeometry(ctx, o);
        if (!g) break;
        const green = sel ? SEL : t.rettungsweg;
        if (o.form === 'corridor') {
          if (o.points.length < 2) break;
          const band = new Feature(new MultiPolygon(corridorBand(o).map((ring) => [ring])));
          band.setStyle(
            new Style({ zIndex: 10, fill: new Fill({ color: withAlpha(green, 0.32) }), stroke: new Stroke({ color: green, width: sel ? 2.5 : 1.5 }) }),
          );
          out.push(band);
          const axis = new Feature(new LineString(o.points));
          axis.setStyle(new Style({ zIndex: 11, stroke: new Stroke({ color: withAlpha(green, 0.9), width: 1, lineDash: [6, 6] }) }));
          out.push(axis);
          // Small arrows every ~80 px along the corridor point in the escape direction.
          const len = polylineLength(o.points);
          const n = Math.floor(len / Math.max(80 * r, 1));
          for (let i = 1; i <= n; i++) {
            const { point, angle } = pointAlong(o.points, (i * len) / (n + 1));
            out.push(arrowHead(point, angle, green, 5, 12));
          }
          if (opts.labels) {
            const mid = pointAlong(o.points, len / 2);
            out.push(
              label(mid.point, `${o.name.trim() || EXIT_LABEL} · ${metresText(o.width)}`, { rotation: readableRotation(mid.angle), color: sel ? SEL : t.label, z: 41 }),
            );
          }
        } else {
          const opening = new Feature(new LineString(g.path));
          opening.setStyle(new Style({ zIndex: 34, stroke: new Stroke({ color: green, width: 6, lineCap: 'butt' }) }));
          out.push(opening);
          if (opts.labels) out.push(label(g.sign, `${o.name.trim() || EXIT_LABEL} · ${metresText(g.width)}`, { offsetY: 20, color: sel ? SEL : t.label, z: 42 }));
        }
        out.push(...escapeArrow(g.arrowAt, g.arrow, Math.max(g.corridor ? 2 : g.width * 0.6, 30 * r), green));
        out.push(exitSign(g.sign, sel));
        break;
      }
      case 'symbol': {
        const at = symbolPosition(ctx, o);
        if (!at) break;
        const def = symbolDef(o.kind);
        const hazard = def.group === 'hazard';
        const f = new Feature(new Point(at));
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
        if (opts.labels && o.note.trim()) out.push(label(at, o.note.trim(), { font: t.fontSmall, offsetY: 20, z: 43 }));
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

export function renderSafety(source: VectorSource, ctx: SafetyContext, objects: readonly SafetyObject[], opts: SafetyRenderOptions) {
  source.clear(true);
  source.addFeatures(safetyFeatures(ctx, objects, opts));
}
