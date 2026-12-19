import { jsPDF } from 'jspdf';
import { entryOf, footprintSize } from '../../domain/catalog/footprints';
import { headCounts, installations, legendEntries, showsItems, type Installation, type LegendKey } from '../../domain/permit/contents';
import { scaleBar, scaleLabel, sheetExtent, sheetLayout, toPaper, type Rect } from '../../domain/permit/sheet';
import type { PlanSheet, Project, Vec2 } from '../../domain/types';
import { exportLayers } from './geojson';

/**
 * Permit plan as a vector PDF (stage 11, docs/Genehmigungsplan.md): map field at a true scale,
 * north arrow, scale bar, legend, Aufbautenliste and the title block (Planetikett). The cadastre
 * background comes in as ready-made image tiles; everything else is drawn as vectors.
 */

/** Print palette (docs/Genehmigungsplan.md, section 6): red fences, orange stages, plain areas. */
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
  power: '#a85400',
  water: '#1f6fd1',
  building: '#c8c8c8',
  parcel: '#9a9a9a',
  white: '#ffffff',
} as const;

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
const area = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const kw = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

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

function font(doc: jsPDF, size: number, style: 'normal' | 'bold' = 'normal', color: string = INK.text) {
  doc.setFont('helvetica', style);
  doc.setFontSize(size);
  doc.setTextColor(color);
}

/** Text with a white halo so it stays readable on lines and the background. */
function haloText(doc: jsPDF, text: string, x: number, y: number, align: 'left' | 'center' = 'center') {
  const opts = { align, baseline: 'middle' } as const;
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

  // Areas: stages orange, stands white (covering the background), pitches grey, structures blue-grey.
  for (const f of layers.flaechen.features) {
    const ring = (f.geometry as { coordinates: Vec2[][] }).coordinates[0]!.map(P);
    const kind = f.properties.art;
    const [fill, stroke] =
      kind === 'Bühnenfläche' ? [INK.stageFill, INK.stageLine] : kind === 'Stellplatz' ? [INK.pitchFill, INK.standLine] : kind === 'Sonderbau' ? [INK.specialFill, INK.specialLine] : [INK.standFill, INK.standLine];
    polygon(doc, ring, fill, stroke, 0.25);
  }
  // Stand outlines on top, a bit stronger.
  for (const f of layers.staende.features) {
    const stage = f.properties.art === 'Bühne';
    for (const poly of (f.geometry as { coordinates: Vec2[][][] }).coordinates) {
      for (const ring of poly) polygon(doc, ring.map(P), null, stage ? INK.stageLine : INK.standLine, 0.5);
    }
  }
  if (showsItems(sheet)) {
    for (const f of layers.items.features) {
      const ring = (f.geometry as { coordinates: Vec2[][] }).coordinates[0]!.map(P);
      polygon(doc, ring, null, INK.item, 0.12, f.properties.freiraum ? [0.6, 0.6] : []);
    }
  }
  drawEntranceArrows(doc, project, P);

  // Networks below the fences: thin, dashed.
  for (const f of layers.wasser_schlaeuche.features) line(doc, (f.geometry as { coordinates: Vec2[] }).coordinates.map(P), INK.water, 0.3, [0.8, 0.6]);
  for (const f of layers.strom_kabel.features) line(doc, (f.geometry as { coordinates: Vec2[] }).coordinates.map(P), INK.power, 0.3, [2, 1]);
  for (const f of layers.wasser_knoten.features) {
    if (f.properties.typ === 'Verbraucher') continue;
    const [x, y] = P((f.geometry as { coordinates: Vec2 }).coordinates);
    waterSymbol(doc, x, y);
  }
  for (const f of layers.strom_knoten.features) {
    if (f.properties.typ === 'Verbraucher') continue;
    const [x, y] = P((f.geometry as { coordinates: Vec2 }).coordinates);
    powerSymbol(doc, x, y);
  }

  // Fences: red dashed; movable elements dotted.
  for (const f of layers.zaun_elemente.features) {
    const pts = (f.geometry as { coordinates: Vec2[] }).coordinates.map(P);
    if (f.properties.beweglich) line(doc, pts, INK.fence, 0.5, [0.4, 0.8]);
    else line(doc, pts, INK.fence, 0.5, [2.5, 1]);
  }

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

function arrow(doc: jsPDF, from: Vec2, to: Vec2, color: string) {
  line(doc, [from, to], color, 0.5);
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

/** Lightning in a small square: power source or distributor. */
function powerSymbol(doc: jsPDF, x: number, y: number, s = 3.2) {
  doc.setFillColor(INK.white);
  doc.setDrawColor(INK.power);
  doc.setLineWidth(0.3);
  doc.rect(x - s / 2, y - s / 2, s, s, 'FD');
  const k = s / 3.2;
  polygon(
    doc,
    [
      [x + 0.3 * k, y - 1.3 * k],
      [x - 0.7 * k, y + 0.2 * k],
      [x - 0.05 * k, y + 0.2 * k],
      [x - 0.3 * k, y + 1.3 * k],
      [x + 0.7 * k, y - 0.2 * k],
      [x + 0.05 * k, y - 0.2 * k],
    ],
    INK.power,
    null,
    0,
  );
}

/** Blue ring: water tap or distributor. */
function waterSymbol(doc: jsPDF, x: number, y: number) {
  doc.setFillColor(INK.white);
  doc.setDrawColor(INK.water);
  doc.setLineWidth(0.5);
  doc.circle(x, y, 1.3, 'FD');
  doc.setFillColor(INK.water);
  doc.circle(x, y, 0.5, 'F');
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
    legendSymbol(doc, entry.key, box.x, y - 2.5, 12, 4);
    font(doc, PT.legend);
    doc.text(fit(doc, entry.text, box.w - 16), box.x + 15, y - 0.5, { baseline: 'middle' });
  }
  if (input.sheet.kind !== 'belegung') return [];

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

const COLUMNS: { title: string; share: number; align?: 'right'; cell: (i: Installation) => string }[] = [
  { title: 'Nr.', share: 0.07, cell: (i) => String(i.no) },
  { title: 'Bezeichnung', share: 0.27, cell: (i) => i.name },
  { title: 'Art', share: 0.13, cell: (i) => i.kind },
  { title: 'Maße', share: 0.2, cell: (i) => i.size },
  { title: 'm²', share: 0.09, align: 'right', cell: (i) => area.format(i.area) },
  { title: 'Betreiber', share: 0.14, cell: (i) => i.operator },
  { title: 'kW', share: 0.1, align: 'right', cell: (i) => (i.powerKw > 0 ? kw.format(i.powerKw) : '') },
];

/** Table with a header row; returns the y below the last row. */
function table(doc: jsPDF, x: number, y: number, width: number, rows: Installation[]): number {
  const rowH = 4.2;
  const pad = 0.8;
  const cols = COLUMNS.map((c) => ({ ...c, w: c.share * width }));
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
  for (const r of rows) drawRow(cols.map((c) => c.cell(r)), false);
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

function legendSymbol(doc: jsPDF, key: LegendKey, x: number, y: number, w: number, h: number) {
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
    case 'powerCable':
      return line(doc, [[x, mid], [x + w, mid]], INK.power, 0.3, [2, 1]);
    case 'powerNode':
      return powerSymbol(doc, x + w / 2, mid);
    case 'waterHose':
      return line(doc, [[x, mid], [x + w, mid]], INK.water, 0.3, [0.8, 0.6]);
    case 'waterNode':
      return waterSymbol(doc, x + w / 2, mid);
    case 'building':
      return polygon(doc, box, INK.building, null, 0);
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
  const counts = headCounts(info);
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
