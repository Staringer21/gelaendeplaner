import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import MultiPolygon from 'ol/geom/MultiPolygon';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import type VectorSource from 'ol/source/Vector';
import { Fill, Icon, RegularShape, Stroke, Style, Text } from 'ol/style';
import { symbolPosition } from '../../domain/safety/attach';
import { symbolDef, type SignGroup } from '../../domain/safety/catalog';
import { exitGeometry } from '../../domain/safety/exits';
import { corridorBand, polygonArea, safetyAnchor, type SafetyContext } from '../../domain/safety/geometry';
import type { PlanLabel, SafetyObject, Vec2 } from '../../domain/types';
import { mapTheme, withAlpha } from '../theme';

/**
 * Safety objects on the map (stage 12): areas with name and m², exits (corridors as green bands
 * with the Notausgang sign and its direction arrow at the end, fence exits as a green opening with
 * the sign outside; no labels),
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

const exitSignCache = new Map<string, Style>();

/** Running figure and door (after ISO 7010 E001), drawn in a 30 × 20 box, white. */
const FIGURE =
  `<rect x="19.5" y="3.5" width="7" height="13" fill="none" stroke="#fff" stroke-width="1.4"/>` +
  `<circle cx="11" cy="4.6" r="1.9" fill="#fff"/>` +
  `<path d="M10.2 7.4 L8.4 11.6 L5.2 14.6 M8.4 11.6 L11.4 13.4 L11 17.2 M10.2 7.4 L13.6 10 L16.6 9.2 M10.2 8.2 L6.4 9.2" ` +
  `stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;

/** Which of the two exit signs: the Notausgang sign (figure and door) or the arrow sign. */
export type ExitSignKind = 'exit' | 'arrow';

const SIGN_SIZE: Record<ExitSignKind, [number, number]> = { exit: [28, 22], arrow: [22, 22] };

/**
 * The exit signs as SVG, white on a green plate: `exit` shows the running figure and the door
 * (mirrored when the escape direction points west), `arrow` only the arrow turned to `angle`
 * (radians, counter-clockwise from east).
 */
export function exitSignSvg(kind: ExitSignKind, angle: number, green: string, outline: string, outlineWidth: number): string {
  const [w, h] = SIGN_SIZE[kind];
  let inner: string;
  if (kind === 'exit') {
    const left = Math.cos(angle) < -1e-6;
    inner = left ? `<g transform="translate(26 2.5) scale(-0.78 0.78)">${FIGURE}</g>` : `<g transform="translate(2 2.5) scale(0.78)">${FIGURE}</g>`;
  } else {
    const deg = Math.round((angle * 180) / Math.PI);
    inner =
      `<g transform="translate(11 11) rotate(${-deg})">` +
      `<path d="M-6.5 0 H2" stroke="#fff" stroke-width="2.6" stroke-linecap="butt"/>` +
      `<path d="M1 -5 L7.5 0 L1 5 Z" fill="#fff"/></g>`;
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="2" fill="${green}" stroke="${outline}" stroke-width="${outlineWidth}"/>` +
    inner +
    `</svg>`
  );
}

/** One exit sign at `at`; `angle` is the escape direction. */
function exitSign(kind: ExitSignKind, at: Vec2, angle: number, selected: boolean): Feature {
  const t = mapTheme();
  const green = t.rettungsweg;
  // The figure only knows east or west; the arrow every degree.
  const dir = kind === 'exit' ? (Math.cos(angle) < -1e-6 ? 'w' : 'e') : String(Math.round((angle * 180) / Math.PI));
  const key = `${kind}|${green}|${t.halo}|${selected ? t.selected : ''}|${dir}`;
  let style = exitSignCache.get(key);
  if (!style) {
    const svg = exitSignSvg(kind, angle, green, selected ? t.selected : t.halo, selected ? 2 : 1.2);
    const [width, height] = SIGN_SIZE[kind];
    style = new Style({ zIndex: 52, image: new Icon({ src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width, height }) });
    exitSignCache.set(key, style);
  }
  const f = new Feature(new Point(at));
  f.setStyle(style);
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
          // Notausgang sign at the start, the arrow sign at the end.
          out.push(exitSign('exit', g.sign, g.arrow, sel));
          if (g.arrowAt) out.push(exitSign('arrow', g.arrowAt, g.arrow, sel));
        } else {
          const opening = new Feature(new LineString(g.path));
          opening.setStyle(new Style({ zIndex: 34, stroke: new Stroke({ color: green, width: 6, lineCap: 'butt' }) }));
          out.push(opening);
          // The Notausgang sign stands just outside the fence, in the escape direction; no arrow sign.
          const off = 18 * r;
          out.push(exitSign('exit', [g.sign[0] + Math.cos(g.arrow) * off, g.sign[1] + Math.sin(g.arrow) * off], g.arrow, sel));
        }
        // No name or width on the map: the width proof in the "Sicherheit" tab lists them.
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
