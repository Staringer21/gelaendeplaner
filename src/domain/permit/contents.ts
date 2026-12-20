import { entryOf } from '../catalog/footprints';
import { PERMIT } from '../config';
import { KIND_LABEL, standKindName } from '../names';
import { projectShapeIndex, shapeArea } from '../footprints/shapes';
import { isZoneKind, ZONE_LABEL } from '../zones/zones';
import { itemEntryOf, isClearance } from '../items/catalog';
import { symbolOwnerId } from '../safety/attach';
import { AREA_LEGEND, BOUNDARY_LABEL, EXTINGUISHERS, symbolDef, SYMBOLS } from '../safety/catalog';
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
  /** "Bühne", "Stand", "Toilettenbereich", "Lagerbereich", "Zelt", "Stellplatz", "Sonderbau", … */
  kind: string;
  /** Outer dimensions along the stand's axes, "10,00 × 6,00 m". */
  size: string;
  /** m² */
  area: number;
  /** Operator of a pitch (its label), else empty. */
  operator: string;
  /** Items of a zone and attached extinguishers, e.g. "4 × WC-Kabine, 1 × Feuerlöscher ABC". */
  equipment: string;
  /** Mitwirkende working there (0 if not entered). */
  staff: number;
  /** Where the number goes on the plan: area-weighted centre of its areas. */
  anchor: Vec2;
}

const metres = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dimensionText = (w: number, d: number) => `${metres.format(w)} × ${metres.format(d)} m`;

/** Stages first, then stands, zones (WC, storage, custom), single tents, pitches and special structures. */
const GROUP_ORDER = ['stage', 'stand', 'wc', 'storage', 'custom', 'tent', 'pitch', 'special'] as const;
/** Rows of this height (metres) read west to east, top to bottom, like text on the plan. */
const READING_BAND = 10;

/**
 * All installations, numbered 1…n: one number per stand or stage, one per area outside a stand.
 * Numbers follow the groups above and, inside a group, the reading order on the plan.
 */
export function installations(project: Project): Installation[] {
  const draft: (Omit<Installation, 'no'> & { group: number })[] = [];
  const shapes = projectShapeIndex(project);
  const areaOf = (fp: Footprint) => {
    const s = shapes.byId.get(fp.id);
    return s ? shapeArea(s) : 0;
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

  const equipment = equipmentTexts(project);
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
      equipment: equipment.get(s.id) ?? '',
      staff: s.staff ?? 0,
      anchor: anchorOf(members),
      group: GROUP_ORDER.indexOf(s.kind),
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
      equipment: equipment.get(f.id) ?? '',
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

const counted = (counts: Map<string, number>) => [...counts].map(([name, n]) => `${n} × ${name}`).join(', ');

/** Equipment per owner (stand or single area): items of zones, then attached extinguishers. */
function equipmentTexts(project: Project): Map<string, string> {
  const fps = new Map(project.footprints.map((f) => [f.id, f]));
  const zoneStands = new Set(project.stands.filter((s) => isZoneKind(s.kind)).map((s) => s.id));
  const parts = new Map<string, Map<string, number>>();
  const add = (owner: string, name: string) => {
    const m = parts.get(owner) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + 1);
    parts.set(owner, m);
  };
  for (const item of project.items) {
    const fp = fps.get(item.footprintId);
    const owner = fp?.standId ?? (fp && isZoneKind(fp.kind) ? fp.id : undefined);
    const entry = itemEntryOf(project, item);
    if (owner && (zoneStands.has(owner) || (fp && isZoneKind(fp.kind))) && !isClearance(entry)) add(owner, entry.name);
  }
  for (const o of project.safety) {
    if (o.type !== 'symbol' || !EXTINGUISHERS.has(o.kind)) continue;
    const owner = symbolOwnerId(project, o);
    if (owner) add(owner, symbolDef(o.kind).label);
  }
  return new Map([...parts].map(([owner, m]) => [owner, counted(m)]));
}

export type LegendKey =
  | 'building'
  | 'parcel'
  | 'stage'
  | 'stand'
  | 'wc'
  | 'storage'
  | 'custom'
  | 'pitch'
  | 'special'
  | 'entrance'
  | 'item'
  | 'fence'
  | 'fenceMovable'
  | 'boundary'
  | 'number'
  | 'areaBesucher'
  | 'areaFreihalte'
  | 'areaHalteverbot'
  | 'exit'
  | 'exitFence'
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

/** Fence runs the permit plans show: only the ones marked as Außenbegrenzung. */
export const permitFences = (project: Pick<Project, 'fences'>) => project.fences.filter((r) => r.boundary);

/** Legend of a sheet: only symbols that the plan actually uses (section 6). */
export function legendEntries(project: Project, sheet: PlanSheet): LegendEntry[] {
  const out: LegendEntry[] = [];
  const add = (key: LegendKey, text: string, when = true) => {
    if (when) out.push({ key, text });
  };
  const kinds = new Set(project.footprints.map((f) => f.kind));
  const hasStand = project.stands.some((s) => s.kind === 'stand') || kinds.has('tent');
  const arrows = project.footprints.some((f) => entryOf(project, f).symbol === 'arrow');
  const fences = permitFences(project);

  add('number', 'Nr. des Aufbaus, siehe Aufbautenliste', project.footprints.length > 0);
  add('stage', 'Bühne / Bühnenfläche', kinds.has('stage'));
  add('stand', 'Stand, Zelt', hasStand);
  add('wc', ZONE_LABEL.wc, kinds.has('wc'));
  add('storage', ZONE_LABEL.storage, kinds.has('storage'));
  add('custom', ZONE_LABEL.custom, kinds.has('custom'));
  add('pitch', 'Stellplatz (Foodtruck, Wagen)', kinds.has('pitch'));
  add('special', 'Sonderbau', kinds.has('special'));
  add('entrance', 'Eingang, Laufrichtung', arrows);
  add('item', 'Möblierung (Tische, Bänke, Theken)', showsItems(sheet) && project.items.length > 0);
  add('fence', `Außenbegrenzung Bauzaun, Höhe ${decimal.format(project.permit.info.fenceHeight)} m`, fences.length > 0);
  add('fenceMovable', 'Bauzaun-Element beweglich (Tor)', fences.some((r) => r.rollers.length > 0));
  const safety = project.safety;
  add('boundary', BOUNDARY_LABEL, safety.some((o) => o.type === 'boundary'));
  const areas = new Set(safety.flatMap((o) => (o.type === 'area' ? [o.kind] : [])));
  add('areaBesucher', AREA_LEGEND.besucher, areas.has('besucher'));
  add('areaFreihalte', AREA_LEGEND.freihalte, areas.has('freihalte'));
  add('areaHalteverbot', AREA_LEGEND.halteverbot, areas.has('halteverbot'));
  add('exit', 'Notausgang mit Fluchtweg-Korridor, Schild zeigt die Fluchtrichtung', safety.some((o) => o.type === 'exit' && o.form === 'corridor'));
  add('exitFence', 'Notausgang im Bauzaun (Breiten siehe Breitennachweis)', safety.some((o) => o.type === 'exit' && o.form === 'fence'));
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
