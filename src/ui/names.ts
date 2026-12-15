import { entryOf } from '../domain/catalog/footprints';
import type { Footprint, Project, Stand } from '../domain/types';
import type { Issue } from '../domain/validation';

export const standName = (s: Stand | undefined) => (s?.name?.trim() ? `„${s.name}“` : 'ohne Namen');

/** "Zelt 3 × 3", "Stellplatz Foodtruck „Burger Bros“", plus the stand if any. */
export function footprintName(project: Project, fp: Footprint, withStand = true): string {
  const base = entryOf(project, fp).name + (fp.kind === 'pitch' && fp.label ? ` „${fp.label}“` : '');
  if (!withStand || !fp.standId) return base;
  const stand = project.stands.find((s) => s.id === fp.standId);
  return `${base} (Stand ${standName(stand)})`;
}

/** German text for a validation issue. */
export function issueText(project: Project, issue: Issue): string {
  const fp = (id: string | undefined) => project.footprints.find((f) => f.id === id);
  const stand = project.stands.find((s) => s.id === issue.standId);
  switch (issue.code) {
    case 'overlap': {
      const [a, b] = issue.footprintIds.map((id) => fp(id));
      return `Überlappung: ${a ? footprintName(project, a) : '?'} und ${b ? footprintName(project, b) : '?'}`;
    }
    case 'stand-disconnected':
      return `Stand ${standName(stand)} hängt nicht mehr zusammen`;
    case 'stand-not-right-angled':
      return `Stand ${standName(stand)}: Zelte stehen nicht rechtwinklig zueinander`;
    case 'stand-unnamed':
      return `Stand ohne Namen (${issue.footprintIds.length} ${issue.footprintIds.length === 1 ? 'Zelt' : 'Zelte'})`;
    case 'fence-crossing': {
      const f = fp(issue.footprintIds[0]);
      return `${f ? footprintName(project, f) : 'Objekt'} steht auf einem Zaun`;
    }
    case 'fence-gap':
      return `Zaun: Lücke von ${formatDecimal(issue.value ?? 0, 2)} m an einem Stoß (ganze Elemente schließen nicht exakt)`;
  }
}

export const LEVEL_TEXT = { error: 'Fehler', warning: 'Warnung', info: 'Hinweis' } as const;

/** Parses "3,5" or "3.5"; NaN for anything else. */
export function parseDecimal(text: string): number {
  const t = text.trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

export const formatDecimal = (v: number, digits = 2) =>
  v.toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** Fixed number of decimals: "42,0". */
export const formatFixed = (v: number, digits = 1) =>
  v.toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: digits });
