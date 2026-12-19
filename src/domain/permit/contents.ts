import { entryOf, footprintSize } from '../catalog/footprints';
import { PERMIT } from '../config';
import { KIND_LABEL, standKindName } from '../names';
import { projectShapeIndex } from '../footprints/shapes';
import { ownerTotals } from '../reports/reports';
import { AREA_LEGEND, symbolDef, SYMBOLS } from '../safety/catalog';
import { staffCount } from '../safety/capacity';
import type { Footprint, PermitInfo, PlanSheet, Project, SafetySymbolKind, Vec2 } from '../types';

/**
 * What a permit plan shows besides the drawing: numbered installations (Aufbautenliste), the
 * legend entries actually used and the head counts (docs/Genehmigungsplan.md, sections 3 and 5).
 */

export interface Installation {
  /** Number on the plan and in the list. */
  no: number;
  /** Stand id, or footprint id for a single area. */
  id: string;
  footprintIds: string[];
  name: string;
  /** "Bühne", "Stand", "Zelt", "Stellplatz", "Sonderbau". */
  kind: string;
  /** Outer dimensions along the stand's axes, "10,00 × 6,00 m". */
  size: string;
  /** m² */
  area: number;
  /** Operator of a pitch (its label), else empty. */
  operator: string;
  /** Demand of the switched-on power consumers in kW. */
  powerKw: number;
  /** Mitwirkende working there (0 if not entered). */
  staff: number;
  /** Where the number goes on the plan: area-weighted centre of its areas. */
  anchor: Vec2;
}

const metres = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dimensionText = (w: number, d: number) => `${metres.format(w)} × ${metres.format(d)} m`;

/** Stages first, then stands, single tents, pitches and special structures. */
const GROUP_ORDER = ['stage', 'stand', 'tent', 'pitch', 'special'] as const;
/** Rows of this height (metres) read west to east, top to bottom, like text on the plan. */
const READING_BAND = 10;

/**
 * All installations, numbered 1…n: one number per stand or stage, one per area outside a stand.
 * Numbers follow the groups above and, inside a group, the reading order on the plan.
 */
export function installations(project: Project): Installation[] {
  const draft: (Omit<Installation, 'no'> & { group: number })[] = [];
  const areaOf = (fp: Footprint) => {
    const { width, depth } = footprintSize(project, fp);
    return width * depth;
  };
  const anchorOf = (fps: Footprint[]): Vec2 => {
    let sum = 0;
    let x = 0;
    let y = 0;
    for (const f of fps) {
      const a = areaOf(f);
      sum += a;
      x += f.placement.center[0] * a;
      y += f.placement.center[1] * a;
    }
    return sum > 0 ? [x / sum, y / sum] : (fps[0]?.placement.center ?? [0, 0]);
  };
  const shapes = projectShapeIndex(project);
  /** Width × depth of the box around all areas, measured along the first area's axes. */
  const outer = (fps: Footprint[]) => {
    const r = fps[0]!.placement.rotation;
    const ux: Vec2 = [Math.cos(r), Math.sin(r)];
    const uy: Vec2 = [-Math.sin(r), Math.cos(r)];
    const xs: number[] = [];
    const ys: number[] = [];
    for (const f of fps) {
      for (const [x, y] of shapes.byId.get(f.id)?.corners ?? []) {
        xs.push(x * ux[0] + y * ux[1]);
        ys.push(x * uy[0] + y * uy[1]);
      }
    }
    const round = (v: number) => Math.round(v * 100) / 100;
    return dimensionText(round(Math.max(...xs) - Math.min(...xs)), round(Math.max(...ys) - Math.min(...ys)));
  };

  for (const s of project.stands) {
    const members = project.footprints.filter((f) => f.standId === s.id);
    if (members.length === 0) continue;
    const kind = standKindName(s);
    draft.push({
      id: s.id,
      footprintIds: members.map((f) => f.id),
      name: s.name?.trim() || `${kind} ohne Namen`,
      kind,
      size: outer(members),
      area: members.reduce((a, f) => a + areaOf(f), 0),
      operator: '',
      powerKw: ownerTotals(project, s.id, 'power').kw,
      staff: s.staff ?? 0,
      anchor: anchorOf(members),
      group: GROUP_ORDER.indexOf(s.kind === 'stage' ? 'stage' : 'stand'),
    });
  }
  for (const f of project.footprints) {
    if (f.standId) continue;
    const entry = entryOf(project, f);
    draft.push({
      id: f.id,
      footprintIds: [f.id],
      name: f.kind === 'special' && f.label?.trim() ? f.label.trim() : entry.name,
      kind: f.kind === 'stage' ? 'Bühne' : KIND_LABEL[f.kind],
      size: outer([f]),
      area: areaOf(f),
      operator: f.kind === 'pitch' ? (f.label?.trim() ?? '') : '',
      powerKw: ownerTotals(project, f.id, 'power').kw,
      staff: f.kind === 'tent' ? 0 : (f.staff ?? 0),
      anchor: f.placement.center,
      group: GROUP_ORDER.indexOf(f.kind),
    });
  }

  draft.sort(
    (a, b) =>
      a.group - b.group ||
      Math.floor(-a.anchor[1] / READING_BAND) - Math.floor(-b.anchor[1] / READING_BAND) ||
      a.anchor[0] - b.anchor[0] ||
      a.id.localeCompare(b.id),
  );
  return draft.map(({ group: _group, ...rest }, i) => {
    void _group;
    return { ...rest, no: i + 1 };
  });
}

export type LegendKey =
  | 'building'
  | 'parcel'
  | 'stage'
  | 'stand'
  | 'pitch'
  | 'special'
  | 'entrance'
  | 'item'
  | 'fence'
  | 'fenceMovable'
  | 'powerCable'
  | 'powerNode'
  | 'waterHose'
  | 'waterNode'
  | 'number'
  | 'areaBesucher'
  | 'areaFreihalte'
  | 'areaHalteverbot'
  | 'route'
  | 'exit'
  | 'symbol'
  | 'dimension';

export interface LegendEntry {
  key: LegendKey;
  text: string;
  /** Which sign, for `symbol` entries. */
  symbol?: SafetySymbolKind;
}

const decimal = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whether a sheet draws the items in the tents (tables, benches): only at detailed scales. */
export const showsItems = (sheet: Pick<PlanSheet, 'kind' | 'scale'>) => sheet.kind === 'belegung' && sheet.scale <= PERMIT.itemMaxScale;

/** Legend of a sheet: only symbols that the plan actually uses (section 6). */
export function legendEntries(project: Project, sheet: PlanSheet): LegendEntry[] {
  const out: LegendEntry[] = [];
  const add = (key: LegendKey, text: string, when = true) => {
    if (when) out.push({ key, text });
  };
  const kinds = new Set(project.footprints.map((f) => f.kind));
  const hasStand = project.stands.some((s) => s.kind === 'stand') || kinds.has('tent');
  const arrows = project.footprints.some((f) => entryOf(project, f).symbol === 'arrow');
  const net = (medium: 'power' | 'water', types: string[]) =>
    project.nodes.some((n) => n.medium === medium && types.includes(n.type));

  add('number', 'Nr. des Aufbaus, siehe Aufbautenliste', project.footprints.length > 0);
  add('stage', 'Bühne / Bühnenfläche', kinds.has('stage'));
  add('stand', 'Stand, Zelt', hasStand);
  add('pitch', 'Stellplatz (Foodtruck, Wagen)', kinds.has('pitch'));
  add('special', 'Sonderbau', kinds.has('special'));
  add('entrance', 'Eingang, Laufrichtung', arrows);
  add('item', 'Möblierung (Tische, Bänke, Theken)', showsItems(sheet) && project.items.length > 0);
  add('fence', `Absperrung Bauzaun, Höhe ${decimal.format(project.permit.info.fenceHeight)} m`, project.fences.length > 0);
  add('fenceMovable', 'Bauzaun-Element beweglich (Tor)', project.fences.some((r) => r.rollers.length > 0));
  add('powerCable', 'Stromkabel', project.segments.some((s) => s.medium === 'power'));
  add('powerNode', 'Stromeinspeisung / Verteiler', net('power', ['source', 'distributor']));
  add('waterHose', 'Wasserschlauch', project.segments.some((s) => s.medium === 'water'));
  add('waterNode', 'Wasserentnahme / Verteiler', net('water', ['source', 'distributor']));
  const safety = project.safety;
  const areas = new Set(safety.flatMap((o) => (o.type === 'area' ? [o.kind] : [])));
  add('areaBesucher', AREA_LEGEND.besucher, areas.has('besucher'));
  add('areaFreihalte', AREA_LEGEND.freihalte, areas.has('freihalte'));
  add('areaHalteverbot', AREA_LEGEND.halteverbot, areas.has('halteverbot'));
  add('route', 'Rettungsweg mit Breite', safety.some((o) => o.type === 'route'));
  add('exit', 'Notausgang / Tor mit lichter Breite, Fluchtrichtung', safety.some((o) => o.type === 'exit'));
  const used = new Set(safety.flatMap((o) => (o.type === 'symbol' ? [o.kind] : [])));
  for (const def of SYMBOLS) if (used.has(def.kind)) out.push({ key: 'symbol', text: symbolDef(def.kind).label, symbol: def.kind });
  add('dimension', 'Bemaßung in m', safety.some((o) => o.type === 'dimension'));
  add('building', 'Gebäude (Kataster)', sheet.basemap === 'kataster');
  add('parcel', 'Flurstücksgrenze mit Nummer (Kataster)', sheet.basemap === 'kataster');
  return out;
}

const count = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

/**
 * Head counts of the project: visitors as entered, Mitwirkende summed over stands and areas plus
 * the surcharge ("–" while neither is entered).
 */
export function projectHeadCounts(project: Project): { line: string; total: string } {
  const info = project.permit.info;
  const staff = staffCount(project);
  const known = info.staff !== undefined || staff.objects > 0;
  return headCounts({ ...(info.visitors !== undefined ? { visitors: info.visitors } : {}), ...(known ? { staff: staff.total } : {}) });
}

/** Head counts for the title block: "1.240 Besucher & 85 Mitwirkende", "1.325 gesamt". */
export function headCounts(info: Pick<PermitInfo, 'visitors' | 'staff'>): { line: string; total: string } {
  const v = info.visitors;
  const s = info.staff;
  if (v === undefined && s === undefined) return { line: 'Besucher und Mitwirkende: noch offen', total: '' };
  const part = (n: number | undefined, label: string) => `${n === undefined ? '–' : count.format(n)} ${label}`;
  return { line: `${part(v, 'Besucher')} & ${part(s, 'Mitwirkende')}`, total: `${count.format((v ?? 0) + (s ?? 0))} gesamt` };
}
