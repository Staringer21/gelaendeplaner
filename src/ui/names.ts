import { entryOf } from '../domain/catalog/footprints';
import { itemEntryOf } from '../domain/items/catalog';
import type { Footprint, Medium, NetworkNode, Project, Stand } from '../domain/types';
import type { CableError } from '../domain/network/cables';
import type { Issue } from '../domain/validation';

export const standName = (s: Stand | undefined) => (s?.name?.trim() ? `„${s.name}“` : 'ohne Namen');

export const KIND_LABEL: Record<Footprint['kind'], string> = {
  tent: 'Zelt',
  pitch: 'Stellplatz',
  stage: 'Bühnenfläche',
  special: 'Sonderbau',
};

/** "Stand" or "Bühne". */
export const standKindName = (s: Pick<Stand, 'kind'> | undefined) => (s?.kind === 'stage' ? 'Bühne' : 'Stand');

/** Pitches and special structures carry a free label (operator, designation). */
export const hasFootprintLabel = (kind: Footprint['kind']) => kind === 'pitch' || kind === 'special';

/** "Zelt 3 × 3", "Stellplatz Foodtruck „Burger Bros“", plus the stand if any. */
export function footprintName(project: Project, fp: Footprint, withStand = true): string {
  const base = entryOf(project, fp).name + (hasFootprintLabel(fp.kind) && fp.label ? ` „${fp.label}“` : '');
  if (!withStand || !fp.standId) return base;
  const stand = project.stands.find((s) => s.id === fp.standId);
  return `${base} (${standKindName(stand)} ${standName(stand)})`;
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
      return `${standKindName(stand)} ${standName(stand)} hängt nicht mehr zusammen`;
    case 'stand-not-right-angled':
      return `${standKindName(stand)} ${standName(stand)}: ${stand?.kind === 'stage' ? 'Flächen' : 'Zelte'} stehen nicht rechtwinklig zueinander`;
    case 'stand-unnamed': {
      const n = issue.footprintIds.length;
      const parts = stand?.kind === 'stage' ? (n === 1 ? 'Fläche' : 'Flächen') : n === 1 ? 'Zelt' : 'Zelte';
      return `${standKindName(stand)} ohne Namen (${n} ${parts})`;
    }
    case 'stage-no-power': {
      const f = fp(issue.footprintIds[0]);
      const what = stand ? `Bühne ${standName(stand)}` : f ? footprintName(project, f) : 'Bühne';
      return `${what} hat keinen angeschlossenen Stromverbraucher`;
    }
    case 'fence-crossing': {
      const f = fp(issue.footprintIds[0]);
      return `${f ? footprintName(project, f) : 'Objekt'} steht auf einem Zaun`;
    }
    case 'fence-gap':
      return `Zaun: Lücke von ${formatDecimal(issue.value ?? 0, 2)} m an einem Stoß (ganze Elemente schließen nicht exakt)`;
    case 'consumer-unconnected':
      return `${node(project, issue.nodeIds?.[0])} ist nicht angeschlossen`;
    case 'consumer-no-demand':
      return `${node(project, issue.nodeIds?.[0])}: Leistung fehlt`;
    case 'outlet-overload':
      return `${node(project, issue.nodeIds?.[0])}: Anschluss überlastet (${formatPercent(issue.value ?? 0)})`;
    case 'distributor-overload':
      return `${node(project, issue.nodeIds?.[0])}: Eingang überlastet (${formatPercent(issue.value ?? 0)})`;
    case 'adapter':
      return `${node(project, issue.nodeIds?.[0])}: Adapter nötig (Stecker passt nicht zum Anschluss)`;
    case 'item-outside':
      return `${standOf(project, issue.standId)}: ${item(project, issue.itemIds?.[0])} steht außerhalb der Zelte`;
    case 'item-overlap': {
      const [a, b] = (issue.itemIds ?? []).map((id) => project.items.find((i) => i.id === id));
      const clear = [a, b].find((i) => i && itemEntryOf(project, i).clearance);
      const other = clear === a ? b : a;
      const stand = standOf(project, issue.standId);
      if (clear && other) return `${stand}: ${itemEntryOf(project, other).name} steht im ${itemEntryOf(project, clear).name}`;
      return `${stand}: Überlappung ${item(project, issue.itemIds?.[0])} und ${item(project, issue.itemIds?.[1])}`;
    }
  }
}

function item(project: Project, id: string | undefined): string {
  const i = id ? project.items.find((x) => x.id === id) : undefined;
  return i ? itemEntryOf(project, i).name : 'Item';
}

function standOf(project: Project, id: string | undefined): string {
  const s = id ? project.stands.find((x) => x.id === id) : undefined;
  return s ? `Stand ${standName(s)}` : 'Stand';
}

const node = (project: Project, id: string | undefined) => {
  const n = project.nodes.find((x) => x.id === id);
  return n ? nodeName(project, n) : 'Objekt';
};

export const formatPercent = (v: number) => `${Math.round(v * 100)} %`;

/** "Steckdose 1", "Verteiler 2", "Foodtruck „Burger Bros“", or the given name. */
export function nodeName(project: Project, n: NetworkNode): string {
  if (n.type !== 'consumer' && n.name?.trim()) return n.name;
  if (n.type === 'consumer') {
    if (n.name.trim()) return n.name;
    if (n.foodTruck) {
      const pitch = project.footprints.find((f) => f.id === n.anchor?.footprintId);
      return pitch?.label ? `Foodtruck „${pitch.label}“` : 'Foodtruck';
    }
    return 'Verbraucher';
  }
  const same = project.nodes.filter((x) => x.type === n.type && x.medium === n.medium);
  const index = same.findIndex((x) => x.id === n.id) + 1;
  const base = n.type === 'source' ? (n.medium === 'power' ? 'Steckdose' : 'Zapfstelle') : n.medium === 'power' ? 'Verteiler' : 'Wasserverteiler';
  return `${base} ${index}`;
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

/** Why a cable cannot be drawn like this (cable tool). */
const HOSE_ERROR_TEXT: Partial<Record<CableError, string>> = {
  'two-feeds': 'Zwei Zapfstellen lassen sich nicht verbinden',
  'feed-to-line': 'Eine Zapfstelle wird nicht an eine Leitung angeschlossen',
  'already-connected': 'Schon angeschlossen: jeder Verbraucher und Verteilereingang nimmt nur einen Schlauch',
  unknown: 'Hier kann kein Schlauch enden',
};

/** Why a cable (power) or hose (water) cannot be drawn like this. */
export const cableErrorText = (err: CableError, medium: Medium): string =>
  (medium === 'water' ? HOSE_ERROR_TEXT[err] : undefined) ?? CABLE_ERROR_TEXT[err];

export const CABLE_ERROR_TEXT: Record<CableError, string> = {
  'same-node': 'Start und Ziel sind dasselbe Objekt',
  'two-feeds': 'Zwei Steckdosen lassen sich nicht verbinden',
  'two-consumers': 'Zwei Verbraucher lassen sich nicht verbinden',
  'two-lines': 'Zwei Leitungen lassen sich nicht verbinden',
  'feed-to-line': 'Eine Steckdose wird nicht an eine Leitung angeschlossen',
  medium: 'Strom und Wasser lassen sich nicht verbinden',
  'already-connected': 'Schon angeschlossen: jeder Verbraucher und Verteilereingang nimmt nur ein Kabel',
  'no-free-outlet': 'Anschluss belegt: kein freier Anschluss mehr',
  cycle: 'Das ergäbe einen Ring: ein Verteiler kann sich nicht selbst speisen',
  unknown: 'Hier kann kein Kabel enden',
};
