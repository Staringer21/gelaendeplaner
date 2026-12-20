import { itemEntryOf } from '../domain/items/catalog';
import type { Medium, Project } from '../domain/types';
import { isZoneKind } from '../domain/zones/zones';
import { footprintName, nodeName, standKindName, standName } from '../domain/names';
import type { CableError } from '../domain/network/cables';
import type { Issue } from '../domain/validation';
import { safetyName } from '../domain/safety/catalog';

export { footprintName, hasFootprintLabel, KIND_LABEL, nodeName, standKindName, standName } from '../domain/names';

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
      return `${standOf(project, issue.standId)}: ${item(project, issue.itemIds?.[0])} steht außerhalb ${isZoneKind(project.stands.find((s) => s.id === issue.standId)?.kind ?? '') ? 'der Fläche' : 'der Zelte'}`;
    case 'item-wrong-place':
      return `${standOf(project, issue.standId)}: ${item(project, issue.itemIds?.[0])} ist hier nicht erlaubt`;
    case 'item-overlap': {
      const [a, b] = (issue.itemIds ?? []).map((id) => project.items.find((i) => i.id === id));
      const clear = [a, b].find((i) => i && itemEntryOf(project, i).clearance);
      const other = clear === a ? b : a;
      const stand = standOf(project, issue.standId);
      if (clear && other) return `${stand}: ${itemEntryOf(project, other).name} steht im ${itemEntryOf(project, clear).name}`;
      return `${stand}: Überlappung ${item(project, issue.itemIds?.[0])} und ${item(project, issue.itemIds?.[1])}`;
    }
    case 'exit-blocked': {
      const f = fp(issue.footprintIds[0]);
      return `${f ? footprintName(project, f) : 'Objekt'} steht im Korridor von ${safety(project, issue.safetyIds?.[0])}`;
    }
    case 'exit-fence':
      return `${safety(project, issue.safetyIds?.[0])}: der Korridor führt durch einen Zaun ohne Notausgang`;
    case 'area-blocked': {
      const f = fp(issue.footprintIds[0]);
      return `${f ? footprintName(project, f) : 'Objekt'} steht in der ${safety(project, issue.safetyIds?.[0])}`;
    }
    case 'exit-narrow':
      return `${safety(project, issue.safetyIds?.[0])}: lichte Breite ${formatDecimal(issue.value ?? 0)} m, mindestens 1,20 m nötig`;
    case 'exits-few':
      return issue.value ? `Nur ${issue.value} Ausgang: mindestens 2 voneinander unabhängige Ausgänge nötig` : 'Keine Ausgänge eingezeichnet: mindestens 2 nötig';
    case 'exit-capacity':
      return `Ausgänge zu schmal: ${formatInteger(issue.value ?? 0)} Personen mehr als die Breiten zulassen`;
    case 'cable-exit':
      return `${segmentName(project, issue.segmentIds?.[0])} kreuzt ${safety(project, issue.safetyIds?.[0])} ohne Kabelbrücke`;
    case 'fire-no-extinguisher':
      return `${safety(project, issue.safetyIds?.[0])}: kein Feuerlöscher im Umkreis von 10 m`;
  }
}

function safety(project: Project, id: string | undefined): string {
  const o = project.safety.find((x) => x.id === id);
  return o ? safetyName(o) : 'Objekt';
}

function segmentName(project: Project, id: string | undefined): string {
  const s = project.segments.find((x) => x.id === id);
  return s?.medium === 'water' ? 'Schlauch' : 'Kabel';
}

export const formatInteger = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 0 });

function item(project: Project, id: string | undefined): string {
  const i = id ? project.items.find((x) => x.id === id) : undefined;
  return i ? itemEntryOf(project, i).name : 'Item';
}

function standOf(project: Project, id: string | undefined): string {
  const s = id ? project.stands.find((x) => x.id === id) : undefined;
  return s ? `${standKindName(s)} ${standName(s)}` : 'Stand';
}

const node = (project: Project, id: string | undefined) => {
  const n = project.nodes.find((x) => x.id === id);
  return n ? nodeName(project, n) : 'Objekt';
};

export const formatPercent = (v: number) => `${Math.round(v * 100)} %`;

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
