import type { Cell, Column, Report } from '../../domain/reports/table';

/**
 * CSV for German Excel/LibreOffice: semicolon separator, decimal comma, CRLF, UTF-8 with BOM
 * (Festlegung Etappe 9). A report with several tables becomes one file with a title line per table.
 */
export const CSV_BOM = '\uFEFF';

/** Text starting like a formula is prefixed with an apostrophe, so spreadsheets show it as text. */
const FORMULA_START = /^[=+\-@\t\r]/;

function textCell(v: string): string {
  const t = FORMULA_START.test(v) ? `'${v}` : v;
  return /[";\r\n]|^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function csvCell(value: Cell, column?: Column): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    return value.toFixed(column?.digits ?? 0).replace('.', ',');
  }
  return textCell(value);
}

const line = (cells: string[]) => cells.join(';');

export function reportCsv(report: Report): string {
  const lines: string[] = [];
  report.tables.forEach((table, i) => {
    if (i > 0) lines.push('');
    if (report.tables.length > 1) lines.push(textCell(table.title));
    lines.push(line(table.columns.map((c) => textCell(c.label))));
    for (const row of table.rows) lines.push(line(row.cells.map((v, j) => csvCell(v, table.columns[j]))));
  });
  return CSV_BOM + lines.join('\r\n') + '\r\n';
}
