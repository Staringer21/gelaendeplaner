import { PERMIT } from '../config';
import { planExtent, type Extent } from '../planExtent';
import type { PaperFormat, PaperOrientation, Permit, PermitInfo, PlanSheet, Project, SheetKind, Vec2 } from '../types';

/**
 * Plan sheets for the permit application (docs/Genehmigungsplan.md): paper sizes, the layout of a
 * sheet (map field, legend and list column, title block) and the map frame on the ground.
 * All paper measures are millimetres, origin top left, y down (like the PDF page).
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** ISO 216 sizes, portrait (width × height). */
export const PAPER_MM: Record<PaperFormat, [number, number]> = {
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
};

/** Smallest first. */
export const PAPER_FORMATS: readonly PaperFormat[] = ['A3', 'A2', 'A1', 'A0'];

export const SHEET_KIND_LABEL: Record<SheetKind, string> = {
  belegung: 'Belegungs- und Rettungswegeplan',
  aussen: 'Außenanlagenplan',
};

/** Page width and height in mm. */
export function pageSize(paper: PaperFormat, orientation: PaperOrientation): [number, number] {
  const [w, h] = PAPER_MM[paper];
  return orientation === 'portrait' ? [w, h] : [h, w];
}

/** Binding edge on the left (DIN 824 folding), 10 mm elsewhere. */
const MARGIN = { left: 20, top: 10, right: 10, bottom: 10 } as const;
const GAP = 5;
/** Height of the title block (Planetikett). */
export const TITLE_BLOCK_HEIGHT = 112;
/** Legend and list column beside the map (landscape) or band below it (portrait). */
const PANEL: Record<PaperOrientation, Record<PaperFormat, number>> = {
  landscape: { A3: 125, A2: 140, A1: 170, A0: 190 },
  portrait: { A3: 125, A2: 130, A1: 140, A0: 150 },
};

export interface SheetLayout {
  page: { w: number; h: number };
  /** Map field. */
  map: Rect;
  /** Legend and list (Aufbautenliste). */
  info: Rect;
  /** Title block (Planetikett), bottom right. */
  title: Rect;
}

/** Where map, legend/list and title block sit on the page. */
export function sheetLayout(sheet: Pick<PlanSheet, 'paper' | 'orientation'>): SheetLayout {
  const [W, H] = pageSize(sheet.paper, sheet.orientation);
  const panel = PANEL[sheet.orientation][sheet.paper];
  const inner: Rect = { x: MARGIN.left, y: MARGIN.top, w: W - MARGIN.left - MARGIN.right, h: H - MARGIN.top - MARGIN.bottom };
  if (sheet.orientation === 'landscape') {
    const map: Rect = { x: inner.x, y: inner.y, w: inner.w - GAP - panel, h: inner.h };
    const px = map.x + map.w + GAP;
    return {
      page: { w: W, h: H },
      map,
      info: { x: px, y: inner.y, w: panel, h: inner.h - TITLE_BLOCK_HEIGHT - GAP },
      title: { x: px, y: inner.y + inner.h - TITLE_BLOCK_HEIGHT, w: panel, h: TITLE_BLOCK_HEIGHT },
    };
  }
  const map: Rect = { x: inner.x, y: inner.y, w: inner.w, h: inner.h - GAP - panel };
  const py = map.y + map.h + GAP;
  const titleW = Math.min(180, Math.floor(inner.w * 0.55));
  return {
    page: { w: W, h: H },
    map,
    info: { x: inner.x, y: py, w: inner.w - titleW - GAP, h: panel },
    title: { x: inner.x + inner.w - titleW, y: py + panel - TITLE_BLOCK_HEIGHT, w: titleW, h: TITLE_BLOCK_HEIGHT },
  };
}

/** Size of the map field on the ground in metres. */
export function groundSize(sheet: Pick<PlanSheet, 'paper' | 'orientation' | 'scale'>): [number, number] {
  const { map } = sheetLayout(sheet);
  return [(map.w * sheet.scale) / 1000, (map.h * sheet.scale) / 1000];
}

/** The map frame on the ground (north up). */
export function sheetExtent(sheet: Pick<PlanSheet, 'paper' | 'orientation' | 'scale' | 'center'>): Extent {
  const [gw, gh] = groundSize(sheet);
  const [cx, cy] = sheet.center;
  return [cx - gw / 2, cy - gh / 2, cx + gw / 2, cy + gh / 2];
}

/** Corners of the map frame, counter-clockwise from bottom left. */
export function sheetCorners(sheet: Pick<PlanSheet, 'paper' | 'orientation' | 'scale' | 'center'>): Vec2[] {
  const [x0, y0, x1, y1] = sheetExtent(sheet);
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/** Paper position (mm) of a ground point inside the map field. */
export function toPaper(sheet: Pick<PlanSheet, 'paper' | 'orientation' | 'scale' | 'center'>, p: Vec2): Vec2 {
  const { map } = sheetLayout(sheet);
  const [x0, , , y1] = sheetExtent(sheet);
  return [map.x + ((p[0] - x0) * 1000) / sheet.scale, map.y + ((y1 - p[1]) * 1000) / sheet.scale];
}

const extentCenter = ([x0, y0, x1, y1]: Extent): Vec2 => [(x0 + x1) / 2, (y0 + y1) / 2];

/**
 * Smallest paper (and the better orientation) whose map field holds the extent at this scale.
 * Null if even A0 is too small.
 */
export function fitPaper(extent: Extent, scale: number): { paper: PaperFormat; orientation: PaperOrientation } | null {
  const w = extent[2] - extent[0];
  const h = extent[3] - extent[1];
  for (const paper of PAPER_FORMATS) {
    const fits = (['landscape', 'portrait'] as const)
      .map((orientation) => {
        const [gw, gh] = groundSize({ paper, orientation, scale });
        return { orientation, fits: gw >= w && gh >= h, spare: Math.min(gw - w, gh - h) };
      })
      .filter((o) => o.fits)
      .sort((a, b) => b.spare - a.spare);
    if (fits[0]) return { paper, orientation: fits[0].orientation };
  }
  return null;
}

/** Plan content around which a new sheet is placed; a small margin keeps outlines off the frame. */
export const contentExtent = (project: Project): Extent => planExtent(project, PERMIT.frameMargin);

/** True if some plan content lies outside the sheet's map frame. */
export function contentOutside(project: Project, sheet: PlanSheet): boolean {
  const [a0, b0, a1, b1] = planExtent(project, 0);
  const [x0, y0, x1, y1] = sheetExtent(sheet);
  return a0 < x0 || b0 < y0 || a1 > x1 || b1 > y1;
}

/** A new sheet of a kind: default scale, centred on the plan, smallest paper that holds it. */
export function newSheet(id: string, kind: SheetKind, project: Project, today: string): PlanSheet {
  const scale = PERMIT.scales[kind];
  const extent = contentExtent(project);
  const fit = fitPaper(extent, scale) ?? { paper: 'A0' as const, orientation: 'landscape' as const };
  return {
    id,
    name: SHEET_KIND_LABEL[kind],
    kind,
    paper: fit.paper,
    orientation: fit.orientation,
    scale,
    center: extentCenter(extent),
    basemap: 'kataster',
    version: '1',
    date: today,
    changes: '',
  };
}

/** Re-centres a sheet on the plan content and picks the smallest fitting paper. */
export function fitSheetToContent(project: Project, sheet: PlanSheet): Pick<PlanSheet, 'center' | 'paper' | 'orientation'> {
  const extent = contentExtent(project);
  const fit = fitPaper(extent, sheet.scale);
  return { center: extentCenter(extent), paper: fit?.paper ?? sheet.paper, orientation: fit?.orientation ?? sheet.orientation };
}

/** Hint when the scale does not match what the office asks for, else null. */
export function scaleWarning(sheet: Pick<PlanSheet, 'kind' | 'scale'>): string | null {
  if (sheet.kind === 'belegung' && sheet.scale > PERMIT.scales.belegung) {
    return 'Für den Belegungsplan verlangt das Amt mindestens 1:200.';
  }
  if (sheet.kind === 'aussen' && sheet.scale !== PERMIT.scales.aussen) return 'Der Außenanlagenplan wird im Maßstab 1:500 verlangt.';
  return null;
}

const integer = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

/** "1:200 @ A1": scale with paper format, as the office wants it (Genehmigungsplan, section 2). */
export function scaleLabel(sheet: Pick<PlanSheet, 'scale' | 'paper'>): string {
  return `1:${integer.format(sheet.scale)} @ ${sheet.paper}`;
}

/** Scale bar: a round length of at most `maxMm` on paper, split into equal parts. */
export function scaleBar(scale: number, maxMm: number): { metres: number; mm: number; parts: number } {
  const maxMetres = (maxMm * scale) / 1000;
  const power = 10 ** Math.floor(Math.log10(maxMetres));
  const lead = [5, 2, 1].find((f) => f * power <= maxMetres) ?? 1;
  const metres = lead * power;
  return { metres, mm: (metres * 1000) / scale, parts: lead === 2 ? 4 : 5 };
}

/** Title block data of a new project: everything empty, a 2 m construction fence. */
export function emptyPermitInfo(): PermitInfo {
  return {
    eventName: '',
    eventDate: '',
    venue: '',
    address: '',
    parcel: '',
    authorName: '',
    authorAddress: '',
    authorPhone: '',
    authorEmail: '',
    fenceHeight: PERMIT.fenceHeight,
  };
}

export const emptyPermit = (): Permit => ({ info: emptyPermitInfo(), sheets: [] });

export interface BasemapTile {
  /** Place on the page (mm). */
  rect: Rect;
  /** Ground extent of this tile. */
  extent: Extent;
  /** Image size to request. */
  width: number;
  height: number;
}

/**
 * Splits the map field into image tiles for the background: each at most `maxPx` pixels wide and
 * high at the given print resolution, so that no server or browser canvas limit is hit.
 */
export function basemapTiles(sheet: Pick<PlanSheet, 'paper' | 'orientation' | 'scale' | 'center'>, dpi: number, maxPx = 2048): BasemapTile[] {
  const { map } = sheetLayout(sheet);
  const [x0, , , y1] = sheetExtent(sheet);
  const pxPerMm = dpi / 25.4;
  const tileMm = maxPx / pxPerMm;
  const cols = Math.ceil(map.w / tileMm);
  const rows = Math.ceil(map.h / tileMm);
  const tiles: BasemapTile[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const rect: Rect = { x: map.x + c * tileMm, y: map.y + r * tileMm, w: Math.min(tileMm, map.w - c * tileMm), h: Math.min(tileMm, map.h - r * tileMm) };
      const gx0 = x0 + ((rect.x - map.x) * sheet.scale) / 1000;
      const gy1 = y1 - ((rect.y - map.y) * sheet.scale) / 1000;
      tiles.push({
        rect,
        extent: [gx0, gy1 - (rect.h * sheet.scale) / 1000, gx0 + (rect.w * sheet.scale) / 1000, gy1],
        width: Math.max(1, Math.round(rect.w * pxPerMm)),
        height: Math.max(1, Math.round(rect.h * pxPerMm)),
      });
    }
  }
  return tiles;
}
