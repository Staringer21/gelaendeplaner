/**
 * Report tables: plain rows of text and numbers, shown in the app and written as CSV.
 * Numbers stay numbers here; formatting (decimal comma, digits) happens when displaying.
 */

export type Cell = string | number | null;

export interface Column {
  label: string;
  /** Numbers: decimals shown (default 0). */
  digits?: number;
  /** Numeric column: right-aligned, formatted. */
  numeric?: boolean;
}

/** What a row is about, so the app can jump to it on the map. */
export interface RowRef {
  /** `fence` names a chain by the id of its first run. */
  type: 'stand' | 'footprint' | 'node' | 'segment' | 'fence';
  id: string;
}

export interface Row {
  cells: Cell[];
  ref?: RowRef;
  /** Sum or total line. */
  total?: boolean;
}

export interface ReportTable {
  title: string;
  columns: Column[];
  rows: Row[];
  /** Shown instead of an empty table. */
  empty: string;
}

export type ReportId = 'stands' | 'tents' | 'items' | 'power' | 'cables' | 'water' | 'fences' | 'extinguishers' | 'specials';

export interface Report {
  id: ReportId;
  title: string;
  /** File name without extension, e.g. "standliste". */
  file: string;
  tables: ReportTable[];
}

export const text = (label: string): Column => ({ label });
export const num = (label: string, digits = 0): Column => ({ label, digits, numeric: true });
