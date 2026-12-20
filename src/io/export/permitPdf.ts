import { GState, jsPDF } from 'jspdf';
import { entryOf, footprintSize } from '../../domain/catalog/footprints';
import { installations, projectHeadCounts, legendEntries, showsItems, type Installation, type LegendKey } from '../../domain/permit/contents';
import { scaleBar, scaleLabel, sheetExtent, sheetLayout, toPaper, type Rect } from '../../domain/permit/sheet';
import { widthProof, type WidthProof } from '../../domain/safety/capacity';
import { symbolPosition } from '../../domain/safety/attach';
import { symbolDef, type SignGroup } from '../../domain/safety/catalog';
import { exitGeometry } from '../../domain/safety/exits';
import { corridorBand, polygonArea, polygonCentroid } from '../../domain/safety/geometry';
import type { PlanSheet, Project, SafetyObject, SafetySymbolKind, Vec2 } from '../../domain/types';
import { ZONE_LABEL } from '../../domain/zones/zones';
import { exportLayers } from './geojson';

/**
 * Permit plan as a vector PDF (stage 11, docs/Genehmigungsplan.md): map field at a true scale,
 * north arrow, scale bar, legend, Aufbautenliste and the title block (Planetikett). The cadastre
 * background comes in as ready-made image tiles; everything else is drawn as vectors.
 */

/**
 * Print palette (docs/Genehmigungsplan.md, section 6): red fences, orange stages, plain areas.
 * Power and water are not part of the permit plans.
 */
const INK = {
  text: '#1a1a1a',
  muted: '#666666',
  line: '#333333',
  grid: '#999999',
  stageFill: '#fde2b8',
  stageLine: '#b86e00',
  standFill: '#ffffff',
  standLine: '#333333',
  pitchFill: '#f0f0f0',
  specialFill: '#e8eef5',
  specialLine: '#2f4f6f',
  item: '#8c8c8c',
  fence: '#d0021b',
  wcFill: '#e1f0f3',
  wcLine: '#2c6e7f',
  storageFill: '#f1e9dc',
  storageLine: '#7a5c32',
  customFill: '#ece9f3',
  customLine: '#5e5480',
  building: '#c8c8c8',
  parcel: '#9a9a9a',
  white: '#ffffff',
  escape: '#00843d',
  signFire: '#c8102e',
  signInfo: '#0057b8',
  signHazard: '#f6c700',
  keepClear: '#d0021b',
  noParking: '#e08a00',
  visitors: '#5a7d9a',
} as const;

const SIGN_COLOR: Record<SignGroup, string> = { fire: INK.signFire, rescue: INK.escape, info: INK.signInfo, hazard: INK.signHazard };

/** Text sizes in pt. Plan labels at least 2.5 mm cap height (section 7). */
const PT = { label: 10, legend: 8, table: 7, blockLabel: 5.5, block: 7.5, small: 6, heading: 10 } as const;
/** pt → mm */
const PT_MM = 25.4 / 72;

export interface BasemapImage {
  /** Place on the page (mm). */
  rect: Rect;
  /** JPEG as data URL. */
  jpeg: string;
}

export interface PermitPdfInput {
  project: Project;
  sheet: PlanSheet;
  /** Cadastre background tiles; empty if not wanted or not loaded. */
  basemap: BasemapImage[];
  /** Source note of the background, printed in the title block. */
  basemapNote: string | null;
  /** Date of printing. */
  createdAt: Date;
}

const germanDate = (d: Date) => d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const isoToGerman = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
};

/** Fill and outline of each zone kind, by the label the GeoJSON layers carry ("art"). */
const ZONE_INK: Record<string, [string, string]> = {
  [ZONE_LABEL.wc]: [INK.wcFill, INK.wcLine],
  [ZONE_LABEL.storage]: [INK.storageFill, INK.storageLine],
  [ZONE_LABEL.custom]: [INK.customFill, INK.customLine],
};
const area = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const metres = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

/** Builds the PDF and returns its bytes. */
export function permitPdf(input: PermitPdfInput): Uint8Array {
  const { sheet } = input;
  const doc = new jsPDF({ unit: 'mm', format: sheet.paper.toLowerCase(), orientation: sheet.orientation, compress: true });
  doc.setProperties({ title: `${sheet.name} – ${input.project.name}`, subject: 'Sonderplan gemäß Versammlungsstättenverordnung', creator: 'Geländeplaner' });
  doc.setLineJoin('round');
  const layout = sheetLayout(sheet);
  const list = sheet.kind === 'belegung' ? installations(input.project) : [];

  drawMap(doc, input, layout.map);
  const rest = drawInfo(doc, input, layout.info, list);
  drawTitleBlock(doc, input, layout.title);
  if (rest.length > 0) drawListPages(doc, rest);
  return new Uint8Array(doc.output('arraybuffer'));
}

// ---------------------------------------------------------------------------------------------
// Drawing helpers

function path(doc: jsPDF, points: Vec2[], closed: boolean) {
  if (points.length < 2) return false;
  doc.moveTo(points[0]![0], points[0]![1]);
  for (const p of points.slice(1)) doc.lineTo(p[0], p[1]);
  if (closed) doc.close();
  return true;
}

function polygon(doc: jsPDF, points: Vec2[], fill: string | null, stroke: string | null, width: number, dash: number[] = []) {
  if (fill) doc.setFillColor(fill);
  if (stroke) {
    doc.setDrawColor(stroke);
    doc.setLineWidth(width);
  }
  doc.setLineDashPattern(dash, 0);
  if (!path(doc, points, true)) return;
  if (fill && stroke) doc.fillStroke();
  else if (fill) doc.fill();
  else doc.stroke();
  doc.setLineDashPattern([], 0);
}

function line(doc: jsPDF, points: Vec2[], color: string, width: number, dash: number[] = []) {
  doc.setDrawColor(color);
  doc.setLineWidth(width);
  doc.setLineDashPattern(dash, 0);
  if (path(doc, points, false)) doc.stroke();
  doc.setLineDashPattern([], 0);
}

function font(doc: jsPDF, size: number, style: 'normal' | 'bold' | 'bolditalic' = 'normal', color: string = INK.text) {
  doc.setFont('helvetica', style);
  doc.setFontSize(size);
  doc.setTextColor(color);
}

/** Text with a white halo so it stays readable on lines and the background. */
function haloText(doc: jsPDF, text: string, x: number, y: number, align: 'left' | 'center' = 'center', angle = 0) {
  const opts = { align, baseline: 'middle', ...(angle ? { angle } : {}) } as const;
  doc.setDrawColor(INK.white);
  doc.setLineWidth(0.8);
  doc.text(text, x, y, { ...opts, renderingMode: 'stroke' });
  doc.text(text, x, y, { ...opts, renderingMode: 'fill' });
}

/** Cuts a text to a width, with an ellipsis. */
function fit(doc: jsPDF, text: string, width: number): string {
  if (doc.getTextWidth(text) <= width) return text;
  let t = text;
  while (t.length > 1 && doc.getTextWidth(`${t}…`) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

// ---------------------------------------------------------------------------------------------
// Map field

function drawMap(doc: jsPDF, input: PermitPdfInput, map: Rect) {
  const { project, sheet } = input;
  const P = (p: Vec2) => toPaper(sheet, p);
  const layers = exportLayers(project);

  doc.saveGraphicsState();
  doc.rect(map.x, map.y, map.w, map.h, null);
  doc.clip();
  doc.discardPath();

  for (const tile of input.basemap) doc.addImage(tile.jpeg, 'JPEG', tile.rect.x, tile.rect.y, tile.rect.w, tile.rect.h, undefined, 'FAST');
  drawSafetyAreas(doc, project.safety, P);

  // Areas: stages orange, stands white (covering the background), pitches grey, structures blue-grey.
  for (const f of layers.flaechen.features) {
    const ring = (f.geometry as { coordinates: Vec2[][] }).coordinates[0]!.map(P);
    const kind = f.properties.art;
    const [fill, stroke] =
      kind === 'Bühnenfläche'
        ? [INK.stageFill, INK.stageLine]
        : kind === 'Stellplatz'
          ? [INK.pitchFill, INK.standLine]
          : kind === 'Sonderbau'
            ? [INK.specialFill, INK.specialLine]
            : (ZONE_INK[kind as string] ?? [INK.standFill, INK.standLine]);
    polygon(doc, ring, fill, stroke, 0.25);
  }
  // Stand outlines on top, a bit stronger.
  for (const f of layers.staende.features) {
    const art = f.properties.art;
    const color = art === 'Bühne' ? INK.stageLine : (ZONE_INK[art as string]?.[1] ?? INK.standLine);
    for (const poly of (f.geometry as { coordinates: Vec2[][][] }).coordinates) {
      for (const ring of poly) polygon(doc, ring.map(P), null, color, 0.5);
    }
  }
  if (showsItems(sheet)) {
    for (const f of layers.items.features) {
      const ring = (f.geometry as { coordinates: Vec2[][] }).coordinates[0]!.map(P);
      polygon(doc, ring, null, INK.item, 0.12, f.properties.freiraum ? [0.6, 0.6] : []);
    }
  }
  drawEntranceArrows(doc, project, P);

  // Only the outer fences (Außenbegrenzung): red dashed, movable elements dotted. Power and water
  // networks are not part of the permit plans.
  for (const f of layers.zaun_elemente.features) {
    if (!f.properties.aussenbegrenzung) continue;
    const pts = (f.geometry as { coordinates: Vec2[] }).coordinates.map(P);
    if (f.properties.beweglich) line(doc, pts, INK.fence, 0.5, [0.4, 0.8]);
    else line(doc, pts, INK.fence, 0.5, [2.5, 1]);
  }
  // Boundaries without fence: dash-dot in the fence colour.
  for (const o of project.safety) {
    if (o.type === 'boundary') line(doc, o.points.map(P), INK.fence, 0.5, BOUNDARY_DASH);
  }

  drawSafetyObjects(doc, project, sheet, P);

  // Numbers of the installations, stage names with their outer dimensions (section 3.1).
  const [x0, y0, x1, y1] = sheetExtent(sheet);
  for (const inst of installations(project)) {
    const [ax, ay] = inst.anchor;
    if (ax < x0 || ax > x1 || ay < y0 || ay > y1) continue;
    const [x, y] = P(inst.anchor);
    numberBox(doc, String(inst.no), x, y);
    if (inst.kind === 'Bühne') {
      font(doc, PT.label, 'bold');
      haloText(doc, inst.name, x, y + 5);
      font(doc, PT.label - 1);
      haloText(doc, inst.size, x, y + 9);
    }
  }
  doc.restoreGraphicsState();

  // Frame, north arrow and scale bar.
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(INK.text);
  doc.setLineWidth(0.5);
  doc.rect(map.x, map.y, map.w, map.h, 'S');
  northArrow(doc, map.x + map.w - 14, map.y + 6);
  drawScaleBar(doc, sheet, map.x + 6, map.y + map.h - 6);
}

function drawEntranceArrows(doc: jsPDF, project: Project, P: (p: Vec2) => Vec2) {
  for (const f of project.footprints) {
    if (entryOf(project, f).symbol !== 'arrow') continue;
    const { depth } = footprintSize(project, f);
    const r = f.placement.rotation;
    const dir: Vec2 = [-Math.sin(r), Math.cos(r)];
    const [cx, cy] = f.placement.center;
    const half = depth * 0.35;
    arrow(doc, P([cx - dir[0] * half, cy - dir[1] * half]), P([cx + dir[0] * half, cy + dir[1] * half]), INK.specialLine);
  }
}

// ---------------------------------------------------------------------------------------------
// Safety objects (stage 12)

/** Paper angle (degrees, counter-clockwise) of a world direction, turned to read left to right. */
function readableDeg(rad: number): number {
  let deg = (rad * 180) / Math.PI;
  while (deg > 90) deg -= 180;
  while (deg <= -90) deg += 180;
  return deg;
}

/** Diagonal hatching inside a ring (paper coordinates). */
function hatch(doc: jsPDF, ring: Vec2[], color: string, spacing = 1.6) {
  if (ring.length < 3) return;
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const h = y1 - y0;
  doc.saveGraphicsState();
  path(doc, ring, true);
  doc.clip();
  doc.discardPath();
  for (let c = x0 - h; c < x1; c += spacing) line(doc, [[c, y1], [c + h, y0]], color, 0.15);
  doc.restoreGraphicsState();
}

/** Areas lie under everything: visitors outlined, fire lanes hatched red, no-parking zones hatched orange. */
function drawSafetyAreas(doc: jsPDF, objects: SafetyObject[], P: (p: Vec2) => Vec2) {
  for (const o of objects) {
    if (o.type !== 'area' || o.points.length < 3) continue;
    const ring = o.points.map(P);
    if (o.kind === 'besucher') polygon(doc, ring, null, INK.visitors, 0.35, [3, 1.5]);
    else {
      const color = o.kind === 'freihalte' ? INK.keepClear : INK.noParking;
      hatch(doc, ring, color);
      polygon(doc, ring, null, color, 0.4, [1.5, 1]);
    }
  }
}

function areaLabels(doc: jsPDF, objects: SafetyObject[], P: (p: Vec2) => Vec2) {
  for (const o of objects) {
    if (o.type !== 'area' || o.points.length < 3) continue;
    const [x, y] = P(polygonCentroid(o.points));
    const name = o.name.trim() || (o.kind === 'besucher' ? 'Besucherfläche' : o.kind === 'freihalte' ? 'Freihaltefläche' : 'Halteverbot');
    font(doc, PT.legend, 'bold', o.kind === 'besucher' ? INK.visitors : o.kind === 'freihalte' ? INK.keepClear : INK.noParking);
    haloText(doc, name, x, y - 1.8);
    font(doc, PT.legend, 'normal', INK.text);
    haloText(doc, `${whole.format(polygonArea(o.points))} m²`, x, y + 1.8);
  }
}

const BOUNDARY_DASH = [3, 0.8, 0.6, 0.8];

/** Exits, signs, dimensions and labels above the plan. */
function drawSafetyObjects(doc: jsPDF, project: Project, sheet: PlanSheet, P: (p: Vec2) => Vec2) {
  const objects = project.safety;
  const metresOf = (paperMm: number) => (paperMm * sheet.scale) / 1000;
  areaLabels(doc, objects, P);
  // Exit corridors: translucent green band with outline; the sign at the end shows the direction.
  for (const o of objects) {
    if (o.type !== 'exit' || o.form !== 'corridor' || o.points.length < 2) continue;
    for (const ring of corridorBand(o)) {
      doc.saveGraphicsState();
      doc.setGState(new GState({ opacity: 0.35 }));
      polygon(doc, ring.map(P), INK.escape, null, 0);
      doc.restoreGraphicsState();
      polygon(doc, ring.map(P), null, INK.escape, 0.3);
    }
  }
  for (const o of objects) {
    if (o.type === 'exit') {
      const g = exitGeometry(project, o);
      if (!g) continue;
      // Sign with the direction arrow: at the corridor end, or just outside the opened fence.
      // No name or width: the widths stand in the width proof.
      let at = g.sign;
      if (!g.corridor) {
        line(doc, g.path.map(P), INK.escape, 1.4);
        const off = metresOf(5);
        at = [g.sign[0] + Math.cos(g.arrow) * off, g.sign[1] + Math.sin(g.arrow) * off];
      }
      const [sx, sy] = P(at);
      exitSign(doc, sx, sy, g.arrow);
    } else if (o.type === 'symbol') {
      const at = symbolPosition(project, o);
      if (!at) continue;
      const [x, y] = P(at);
      sign(doc, o.kind, x, y);
      if (o.note.trim()) {
        font(doc, PT.small, 'normal');
        haloText(doc, o.note.trim(), x, y + 4.2);
      }
    } else if (o.type === 'dimension') {
      const a = P(o.from);
      const b = P(o.to);
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const t: Vec2 = [-Math.sin(ang) * 1.2, Math.cos(ang) * 1.2];
      line(doc, [a, b], INK.text, 0.25);
      for (const p of [a, b]) line(doc, [[p[0] - t[0], p[1] - t[1]], [p[0] + t[0], p[1] + t[1]]], INK.text, 0.25);
      const lenM = Math.hypot(o.to[0] - o.from[0], o.to[1] - o.from[1]);
      const worldAngle = Math.atan2(o.to[1] - o.from[1], o.to[0] - o.from[0]);
      const off: Vec2 = [Math.sin(worldAngle) * -1.8, Math.cos(worldAngle) * -1.8];
      font(doc, PT.small, 'normal');
      haloText(doc, `${metres.format(lenM)} m`, (a[0] + b[0]) / 2 + off[0], (a[1] + b[1]) / 2 + off[1], 'center', readableDeg(worldAngle));
    } else if (o.type === 'label') {
      const [x, y] = P(o.position);
      if (o.size === 'street') font(doc, 11, 'bolditalic');
      else if (o.size === 'number') font(doc, PT.legend, 'bold');
      else font(doc, PT.table);
      haloText(doc, o.text.trim() || 'Beschriftung', x, y, 'center', (o.rotation * 180) / Math.PI);
    }
  }
}

/** Notausgang sign: green plate with a running figure and a door (after ISO 7010 E001). */
/**
 * Notausgang sign with its direction arrow (as on the map): green plate, running figure and door on
 * one half, the arrow on the half it points to. `angle` counter-clockwise from east.
 */
function exitSign(doc: jsPDF, x: number, y: number, angle: number, w = 9.2) {
  const h = (w * 22) / 46;
  const k = w / 46;
  const left = Math.cos(angle) < -1e-6;
  doc.setFillColor(INK.escape);
  doc.setDrawColor(INK.white);
  doc.setLineWidth(0.25);
  doc.rect(x - w / 2, y - h / 2, w, h, 'FD');
  // Figure and door in a 30 × 20 box, scaled to 0.78, mirrored when the arrow points left.
  const f = 0.78 * k;
  const ox = left ? x - w / 2 + 45 * k : x - w / 2 + 1 * k;
  const sx = left ? -f : f;
  const X = (v: number) => ox + v * sx;
  const Y = (v: number) => y - h / 2 + 2.5 * k + v * f;
  doc.setLineWidth(1.4 * f);
  doc.rect(Math.min(X(19.5), X(26.5)), Y(3.5), 7 * f, 13 * f, 'S');
  doc.setFillColor(INK.white);
  doc.circle(X(11), Y(4.6), 1.9 * f, 'F');
  doc.setLineCap('round');
  doc.setLineWidth(1.8 * f);
  const strokes: [number, number][][] = [
    [[10.2, 7.4], [8.4, 11.6], [5.2, 14.6]],
    [[8.4, 11.6], [11.4, 13.4], [11, 17.2]],
    [[10.2, 7.4], [13.6, 10], [16.6, 9.2]],
    [[10.2, 8.2], [6.4, 9.2]],
  ];
  for (const st of strokes) {
    if (path(doc, st.map(([a, b]): Vec2 => [X(a), Y(b)]), false)) doc.stroke();
  }
  doc.setLineCap('butt');
  // Arrow: shaft and head along +x, turned by the angle (paper y points down).
  const cx = x - w / 2 + (left ? 12 : 34) * k;
  const turn = ([u, v]: Vec2): Vec2 => [cx + (u * Math.cos(angle) - v * Math.sin(angle)) * k, y - (u * Math.sin(angle) + v * Math.cos(angle)) * k];
  doc.setLineWidth(2.6 * k);
  if (path(doc, [turn([-6.5, 0]), turn([2, 0])], false)) doc.stroke();
  polygon(doc, [turn([1, 5]), turn([7.5, 0]), turn([1, -5])], INK.white, null, 0);
}

/** Simplified safety sign: square plate (fire red, rescue green, info blue) or yellow triangle. */
function sign(doc: jsPDF, kind: SafetySymbolKind, x: number, y: number, s = 4.4) {
  const def = symbolDef(kind);
  const color = SIGN_COLOR[def.group];
  if (def.group === 'hazard') {
    polygon(doc, [[x, y - s * 0.62], [x + s * 0.62, y + s * 0.45], [x - s * 0.62, y + s * 0.45]], color, INK.text, 0.25);
    font(doc, def.code.length > 2 ? 4 : 5, 'bold', INK.text);
    doc.text(def.code, x, y + s * 0.18, { align: 'center', baseline: 'middle' });
    return;
  }
  doc.setFillColor(color);
  doc.setDrawColor(INK.white);
  doc.setLineWidth(0.25);
  doc.rect(x - s / 2, y - s / 2, s, s, 'FD');
  font(doc, def.code.length > 2 ? 4.5 : 6, 'bold', INK.white);
  doc.text(def.code, x, y, { align: 'center', baseline: 'middle' });
}

function arrow(doc: jsPDF, from: Vec2, to: Vec2, color: string, width = 0.5) {
  line(doc, [from, to], color, width);
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const ux = (to[0] - from[0]) / len;
  const uy = (to[1] - from[1]) / len;
  const head = Math.min(2.5, len * 0.5);
  doc.setFillColor(color);
  polygon(
    doc,
    [to, [to[0] - ux * head - uy * head * 0.6, to[1] - uy * head + ux * head * 0.6], [to[0] - ux * head + uy * head * 0.6, to[1] - uy * head - ux * head * 0.6]],
    color,
    null,
    0,
  );
}

function numberBox(doc: jsPDF, text: string, x: number, y: number) {
  font(doc, PT.label, 'bold');
  const w = Math.max(5, doc.getTextWidth(text) + 2);
  const h = 5;
  doc.setFillColor(INK.white);
  doc.setDrawColor(INK.text);
  doc.setLineWidth(0.3);
  doc.rect(x - w / 2, y - h / 2, w, h, 'FD');
  doc.text(text, x, y, { align: 'center', baseline: 'middle' });
}

function northArrow(doc: jsPDF, x: number, y: number) {
  // White plate, then a split arrow (left half black) with "N" above.
  doc.setFillColor(INK.white);
  doc.setDrawColor(INK.grid);
  doc.setLineWidth(0.2);
  doc.rect(x - 1, y - 1, 10, 20, 'FD');
  font(doc, PT.label, 'bold');
  doc.text('N', x + 4, y + 3.2, { align: 'center', baseline: 'middle' });
  const top: Vec2 = [x + 4, y + 6];
  const bottom: Vec2 = [x + 4, y + 17];
  polygon(doc, [top, [x + 1, bottom[1]], [x + 4, bottom[1] - 3]], INK.text, INK.text, 0.2);
  polygon(doc, [top, [x + 7, bottom[1]], [x + 4, bottom[1] - 3]], INK.white, INK.text, 0.2);
}

function drawScaleBar(doc: jsPDF, sheet: PlanSheet, x: number, bottom: number) {
  const bar = scaleBar(sheet.scale, 60);
  const h = 1.6;
  const y = bottom - 5;
  doc.setFillColor(INK.white);
  doc.setDrawColor(INK.grid);
  doc.setLineWidth(0.2);
  doc.rect(x - 2, y - 7, bar.mm + 16, 13, 'FD');
  const part = bar.mm / bar.parts;
  doc.setDrawColor(INK.text);
  for (let i = 0; i < bar.parts; i++) {
    doc.setFillColor(i % 2 === 0 ? INK.text : INK.white);
    doc.rect(x + i * part, y, part, h, 'FD');
  }
  font(doc, PT.small);
  doc.text('0', x, y - 1, { align: 'center' });
  doc.text(`${bar.metres.toLocaleString('de-DE')} m`, x + bar.mm, y - 1, { align: 'center' });
  font(doc, PT.small, 'bold');
  doc.text(`Maßstab ${scaleLabel(sheet)}`, x, y + h + 3);
}

// ---------------------------------------------------------------------------------------------
// Legend and list

/** Draws the legend and as much of the list as fits; returns the rows left over. */
function drawInfo(doc: jsPDF, input: PermitPdfInput, box: Rect, list: Installation[]): Installation[] {
  let y = box.y + 4;
  font(doc, PT.heading, 'bold');
  doc.text('Legende', box.x, y);
  y += 3;
  for (const entry of legendEntries(input.project, input.sheet)) {
    y += 5.5;
    legendSymbol(doc, entry.key, box.x, y - 2.5, 12, 4, entry.symbol);
    font(doc, PT.legend);
    doc.text(fit(doc, entry.text, box.w - 16), box.x + 15, y - 0.5, { baseline: 'middle' });
  }
  if (input.sheet.kind !== 'belegung') return [];

  const proof = widthProof(input.project);
  if (proof.rows.length > 0 || input.project.permit.info.visitors !== undefined) y = drawProof(doc, box.x, y + 9, box.w, proof);

  y += 9;
  font(doc, PT.heading, 'bold');
  doc.text('Aufbautenliste', box.x, y);
  y += 2;
  if (list.length === 0) {
    font(doc, PT.legend, 'normal', INK.muted);
    doc.text('Keine Aufbauten im Plan.', box.x, y + 5);
    return [];
  }
  const rowH = 4.2;
  const fits = Math.max(0, Math.floor((box.y + box.h - y - rowH) / rowH));
  const shown = list.length > fits ? list.slice(0, Math.max(0, fits - 1)) : list;
  y = table(doc, box.x, y, box.w, shown);
  if (shown.length < list.length) {
    font(doc, PT.table, 'normal', INK.muted);
    doc.text(`Fortsetzung: Anlage Aufbautenliste (Nr. ${list[shown.length]!.no} bis ${list.at(-1)!.no})`, box.x, y + 3.5);
  }
  return list.slice(shown.length);
}

/** Breitennachweis: one row per exit, a sum row and the verdict; returns the y below it. */
function drawProof(doc: jsPDF, x: number, y: number, width: number, proof: WidthProof): number {
  font(doc, PT.heading, 'bold');
  doc.text('Breitennachweis Ausgänge', x, y);
  const cols: Column[] = [
    { title: 'Ausgang', share: 0.36 },
    { title: 'lichte Breite', share: 0.17, align: 'right' },
    { title: 'anrechenbar', share: 0.17, align: 'right' },
    { title: 'Kapazität', share: 0.15, align: 'right' },
    { title: 'Personen', share: 0.15, align: 'right' },
  ];
  const rows = proof.rows.map((r) => [r.name, `${metres.format(r.width)} m`, `${metres.format(r.countable)} m`, whole.format(r.capacity), whole.format(r.persons)]);
  rows.push(['Summe', '', '', whole.format(proof.capacity), whole.format(proof.persons)]);
  y = grid(doc, x, y + 2, width, cols, rows, true);
  const verdict = proof.ok
    ? `Ausreichend: ${whole.format(proof.capacity)} Plätze für ${whole.format(proof.persons)} Personen (1,20 m je 600 Personen, Schritte 0,60 m).`
    : !proof.enoughExits
      ? 'Nicht ausreichend: mindestens 2 voneinander unabhängige Ausgänge nötig.'
      : !proof.enoughCapacity
        ? `Nicht ausreichend: ${whole.format(proof.persons - proof.capacity)} Personen mehr als die Ausgänge zulassen.`
        : 'Nicht ausreichend: ein Ausgang ist schmaler als 1,20 m.';
  font(doc, PT.table, 'bold', proof.ok ? INK.escape : INK.fence);
  doc.text(fit(doc, verdict, width), x, y + 3.5);
  return y + 3.5;
}

interface Column {
  title: string;
  share: number;
  align?: 'right';
}

const COLUMNS: (Column & { cell: (i: Installation) => string })[] = [
  { title: 'Nr.', share: 0.05, cell: (i) => String(i.no) },
  { title: 'Bezeichnung', share: 0.2, cell: (i) => i.name },
  { title: 'Art', share: 0.11, cell: (i) => i.kind },
  { title: 'Maße', share: 0.16, cell: (i) => i.size },
  { title: 'm²', share: 0.07, align: 'right', cell: (i) => area.format(i.area) },
  { title: 'Betreiber', share: 0.11, cell: (i) => i.operator },
  { title: 'Ausstattung', share: 0.24, cell: (i) => i.equipment },
  { title: 'Pers.', share: 0.06, align: 'right', cell: (i) => (i.staff > 0 ? whole.format(i.staff) : '') },
];

/** Aufbautenliste rows; returns the y below the last row. */
function table(doc: jsPDF, x: number, y: number, width: number, rows: Installation[]): number {
  return grid(
    doc,
    x,
    y,
    width,
    COLUMNS,
    rows.map((r) => COLUMNS.map((c) => c.cell(r))),
  );
}

/** Table with a header row (and a bold last row if `total`); returns the y below the last row. */
function grid(doc: jsPDF, x: number, y: number, width: number, columns: Column[], rows: string[][], total = false): number {
  const rowH = 4.2;
  const pad = 0.8;
  const cols = columns.map((c) => ({ ...c, w: c.share * width }));
  const drawRow = (cells: string[], bold: boolean) => {
    let cx = x;
    font(doc, PT.table, bold ? 'bold' : 'normal');
    cols.forEach((c, i) => {
      const t = fit(doc, cells[i] ?? '', c.w - 2 * pad);
      if (c.align === 'right') doc.text(t, cx + c.w - pad, y + rowH - 1.2, { align: 'right' });
      else doc.text(t, cx + pad, y + rowH - 1.2);
      cx += c.w;
    });
    y += rowH;
    line(doc, [[x, y], [x + width, y]], bold ? INK.text : INK.grid, bold ? 0.3 : 0.1);
  };
  drawRow(cols.map((c) => c.title), true);
  rows.forEach((r, i) => drawRow(r, total && i === rows.length - 1));
  return y;
}

/** Rows that did not fit on the sheet go to A4 pages ("Anlage"). */
function drawListPages(doc: jsPDF, rows: Installation[]) {
  const perPage = 58;
  for (let i = 0; i < rows.length; i += perPage) {
    doc.addPage('a4', 'portrait');
    font(doc, PT.heading, 'bold');
    doc.text('Anlage: Aufbautenliste (Fortsetzung)', 20, 18);
    table(doc, 20, 24, 180, rows.slice(i, i + perPage));
  }
}

function legendSymbol(doc: jsPDF, key: LegendKey, x: number, y: number, w: number, h: number, symbol?: SafetySymbolKind) {
  const box: Vec2[] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  const mid = y + h / 2;
  switch (key) {
    case 'number':
      numberBox(doc, '1', x + w / 2, mid);
      return;
    case 'stage':
      return polygon(doc, box, INK.stageFill, INK.stageLine, 0.4);
    case 'stand':
      return polygon(doc, box, INK.standFill, INK.standLine, 0.4);
    case 'wc':
      return polygon(doc, box, INK.wcFill, INK.wcLine, 0.4);
    case 'storage':
      return polygon(doc, box, INK.storageFill, INK.storageLine, 0.4);
    case 'custom':
      return polygon(doc, box, INK.customFill, INK.customLine, 0.4);
    case 'pitch':
      return polygon(doc, box, INK.pitchFill, INK.standLine, 0.25);
    case 'special':
      return polygon(doc, box, INK.specialFill, INK.specialLine, 0.25);
    case 'entrance':
      polygon(doc, box, INK.specialFill, INK.specialLine, 0.25);
      return arrow(doc, [x + 2, mid], [x + w - 2, mid], INK.specialLine);
    case 'item':
      return polygon(doc, [[x + 1, y + 1], [x + w - 1, y + 1], [x + w - 1, y + h - 1], [x + 1, y + h - 1]], null, INK.item, 0.12);
    case 'fence':
      return line(doc, [[x, mid], [x + w, mid]], INK.fence, 0.5, [2.5, 1]);
    case 'fenceMovable':
      return line(doc, [[x, mid], [x + w, mid]], INK.fence, 0.5, [0.4, 0.8]);
    case 'boundary':
      return line(doc, [[x, mid], [x + w, mid]], INK.fence, 0.5, BOUNDARY_DASH);
    case 'building':
      return polygon(doc, box, INK.building, null, 0);
    case 'areaBesucher':
      return polygon(doc, box, null, INK.visitors, 0.35, [3, 1.5]);
    case 'areaFreihalte':
      hatch(doc, box, INK.keepClear, 1.2);
      return polygon(doc, box, null, INK.keepClear, 0.4, [1.5, 1]);
    case 'areaHalteverbot':
      hatch(doc, box, INK.noParking, 1.2);
      return polygon(doc, box, null, INK.noParking, 0.4, [1.5, 1]);
    case 'exit':
      doc.saveGraphicsState();
      doc.setGState(new GState({ opacity: 0.35 }));
      polygon(doc, box, INK.escape, null, 0);
      doc.restoreGraphicsState();
      polygon(doc, box, null, INK.escape, 0.3);
      return exitSign(doc, x + w - 3.2, mid, 0, 6.2);
    case 'exitFence':
      line(doc, [[x + 1.5, y], [x + 1.5, y + h]], INK.escape, 1.4);
      return exitSign(doc, x + w - 3.2, mid, 0, 6.2);
    case 'symbol':
      if (symbol) sign(doc, symbol, x + w / 2, mid, 3.8);
      return;
    case 'dimension':
      line(doc, [[x + 1, mid], [x + w - 1, mid]], INK.text, 0.25);
      line(doc, [[x + 1, mid - 1], [x + 1, mid + 1]], INK.text, 0.25);
      return line(doc, [[x + w - 1, mid - 1], [x + w - 1, mid + 1]], INK.text, 0.25);
    case 'parcel':
      line(doc, [[x, mid], [x + w, mid]], INK.parcel, 0.25);
      font(doc, PT.small - 1, 'normal', INK.parcel);
      doc.text('123/4', x + w / 2, mid - 0.6, { align: 'center' });
      return;
  }
}

// ---------------------------------------------------------------------------------------------
// Title block (Planetikett, section 5)

function drawTitleBlock(doc: jsPDF, input: PermitPdfInput, box: Rect) {
  const { info } = input.project.permit;
  const { sheet } = input;
  const half = box.w / 2;
  const rows = [16, 18, 26, 16, 28, 8];
  const ys = rows.reduce<number[]>((acc, h) => [...acc, acc.at(-1)! + h], [box.y]);
  const counts = projectHeadCounts(input.project);
  const or = (v: string) => v.trim() || '–';

  doc.setFillColor(INK.white);
  doc.setDrawColor(INK.text);
  doc.setLineWidth(0.5);
  doc.rect(box.x, box.y, box.w, box.h, 'FD');
  doc.setLineWidth(0.25);
  for (const y of ys.slice(1, -1)) line(doc, [[box.x, y], [box.x + box.w, y]], INK.text, 0.25);
  for (let r = 0; r < 3; r++) line(doc, [[box.x + half, ys[r]!], [box.x + half, ys[r + 1]!]], INK.text, 0.25);

  const field = (x: number, y: number, w: number, label: string, lines: string[], bold = 0) => {
    font(doc, PT.blockLabel, 'bold', INK.muted);
    doc.text(label.toUpperCase(), x + 1.5, y + 3);
    let ly = y + 6.6;
    lines.forEach((t, i) => {
      font(doc, PT.block, i < bold ? 'bold' : 'normal');
      doc.text(fit(doc, t, w - 3), x + 1.5, ly);
      ly += PT.block * PT_MM * 1.25;
    });
  };

  field(box.x, ys[0]!, half, 'Veranstaltung', [or(info.eventName), or(info.eventDate)], 1);
  field(box.x + half, ys[0]!, half, 'Personenzahlen', [counts.line, counts.total], 0);
  field(box.x, ys[1]!, half, 'Objekt', [or(info.venue), or(info.address), `Flurstück ${or(info.parcel)}`], 1);
  field(box.x + half, ys[1]!, half, 'Verwendungszweck', ['Sonderplan gemäß', 'Versammlungsstättenverordnung'], 0);
  field(
    box.x,
    ys[2]!,
    half,
    'Planbezeichnung',
    [or(sheet.name), `Version ${or(sheet.version)} vom ${isoToGerman(sheet.date)}`, `Maßstab ${scaleLabel(sheet)}`, `Norden oben`],
    1,
  );
  field(box.x + half, ys[2]!, half, 'Planersteller', [or(info.authorName), or(info.authorAddress), or(info.authorPhone), or(info.authorEmail)], 1);

  const changes = sheet.changes
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  field(box.x, ys[3]!, box.w, 'Änderungsindex', changes.length ? changes.slice(-2) : [`${or(sheet.version)}: erste Fassung`], 0);
  field(box.x, ys[4]!, box.w, 'Genehmigungsvermerk der Behörde', [], 0);

  font(doc, PT.small - 0.5, 'normal', INK.muted);
  const note = [input.basemapNote ? `Plangrundlage: ${input.basemapNote.replace(/^Kataster: /, '')}` : 'Ohne Plangrundlage', `Gedruckt am ${germanDate(input.createdAt)} mit Geländeplaner`];
  doc.text(fit(doc, note[0]!, box.w - 3), box.x + 1.5, ys[5]! + 3);
  doc.text(note[1]!, box.x + 1.5, ys[5]! + 6);
}
