import { SAFETY } from '../config';
import { isOwnerFootprint } from '../network/editing';
import type { Project, SafetyExit } from '../types';
import { EXIT_LABEL } from './catalog';
import { corridorOpenings, exitWidth } from './exits';

/**
 * Head counts and the width proof (Breitennachweis) of the exits. Visitors are entered by hand;
 * Mitwirkende are the staff of all stands, stages and single areas plus a surcharge for everybody
 * else (permit.info.staff).
 */

/** Width that counts for the proof: whole steps of 0.60 m, nothing below 1.20 m. */
export function countableWidth(width: number): number {
  if (!(width >= SAFETY.minWidth - 1e-9)) return 0;
  const steps = Math.floor(width / SAFETY.widthStep + 1e-9);
  return Math.round(steps * SAFETY.widthStep * 100) / 100;
}

/** Persons an exit of this clear width can take: 300 per step of 0.60 m (600 per 1.20 m). */
export function exitCapacity(width: number): number {
  return Math.round((countableWidth(width) / SAFETY.widthStep) * SAFETY.personsPerStep);
}

export interface StaffCount {
  /** Sum over stands, stages and single areas. */
  objects: number;
  /** Further Mitwirkende entered in the title block data. */
  extra: number;
  total: number;
}

/** Mitwirkende of the whole event. */
export function staffCount(project: Project): StaffCount {
  let objects = 0;
  for (const s of project.stands) objects += s.staff ?? 0;
  for (const f of project.footprints) if (!f.standId && isOwnerFootprint(f)) objects += f.staff ?? 0;
  const extra = project.permit.info.staff ?? 0;
  return { objects, extra, total: objects + extra };
}

export interface PersonCount {
  /** Undefined until entered. */
  visitors?: number;
  staff: StaffCount;
  /** Visitors plus all Mitwirkende. */
  total: number;
}

export function personCount(project: Project): PersonCount {
  const visitors = project.permit.info.visitors;
  const staff = staffCount(project);
  return { ...(visitors !== undefined ? { visitors } : {}), staff, total: (visitors ?? 0) + staff.total };
}

export interface ExitRow {
  id: string;
  name: string;
  /** Fence exits the corridor of this row passes through; they count here, not on their own. */
  through: string[];
  /** Clear width (m). */
  width: number;
  /** Width that counts (m). */
  countable: number;
  capacity: number;
  /** Persons assigned to this exit, in proportion to its capacity. */
  persons: number;
}

export interface WidthProof {
  rows: ExitRow[];
  persons: number;
  capacity: number;
  /** Enough exits, every one at least 1.20 m, and enough capacity for all persons. */
  ok: boolean;
  enoughExits: boolean;
  enoughCapacity: boolean;
}

/** Exits in a stable order: by name with numbers in natural order, then by id. */
export function sortedExits(project: Project): SafetyExit[] {
  return project.safety
    .filter((o): o is SafetyExit => o.type === 'exit')
    .sort((a, b) => exitName(a).localeCompare(exitName(b), 'de', { numeric: true }) || a.id.localeCompare(b.id));
}

export const exitName = (e: SafetyExit) => e.name.trim() || EXIT_LABEL;

/**
 * Breitennachweis: every exit's countable width and capacity; the persons are spread over the
 * exits in proportion to their capacity (largest remainder, so the shares add up exactly).
 * A corridor that leads through a fence exit is one way out: it counts once, with the narrower
 * of the two widths.
 */
export function widthProof(project: Project): WidthProof {
  const persons = personCount(project).total;
  const exits = sortedExits(project);
  const merged = new Set<string>();
  const rows: ExitRow[] = [];
  for (const e of exits) {
    if (e.form !== 'corridor') continue;
    for (const f of corridorOpenings(project, e)) merged.add(f.id);
  }
  for (const e of exits) {
    if (merged.has(e.id)) continue;
    const through = e.form === 'corridor' ? corridorOpenings(project, e) : [];
    const width = Math.min(exitWidth(project, e), ...through.map((f) => exitWidth(project, f)));
    rows.push({
      id: e.id,
      name: exitName(e),
      through: through.map((f) => f.id),
      width,
      countable: countableWidth(width),
      capacity: exitCapacity(width),
      persons: 0,
    });
  }
  const capacity = rows.reduce((s, r) => s + r.capacity, 0);
  if (capacity > 0 && persons > 0) {
    const shares = rows.map((r) => (persons * r.capacity) / capacity);
    rows.forEach((r, i) => (r.persons = Math.floor(shares[i]!)));
    let left = persons - rows.reduce((s, r) => s + r.persons, 0);
    const order = rows.map((_, i) => i).sort((a, b) => shares[b]! - Math.floor(shares[b]!) - (shares[a]! - Math.floor(shares[a]!)) || a - b);
    for (const i of order) {
      if (left <= 0) break;
      rows[i]!.persons += 1;
      left -= 1;
    }
  }
  const enoughExits = rows.length >= SAFETY.minExits;
  const enoughCapacity = persons <= capacity;
  const wide = rows.every((r) => r.countable > 0);
  return { rows, persons, capacity, ok: enoughExits && enoughCapacity && wide, enoughExits, enoughCapacity };
}
