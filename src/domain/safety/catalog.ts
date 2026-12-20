import type { PlanLabelSize, SafetyAreaKind, SafetyObject, SafetySymbolKind } from '../types';

/**
 * German names and simplified signs of the safety objects (docs/Genehmigungsplan.md, sections 3
 * and 4). The signs follow the colour logic of ISO 7010: red for fire fighting, green for rescue,
 * blue for information, yellow for hazards. Map and PDF draw the same code in the same colour group.
 */

export type SignGroup = 'fire' | 'rescue' | 'info' | 'hazard';

export interface SymbolDef {
  kind: SafetySymbolKind;
  /** Name in panels, legend and lists. */
  label: string;
  /** Short code in the sign; plain ASCII plus German letters so the PDF fonts can print it. */
  code: string;
  group: SignGroup;
}

export const SYMBOLS: readonly SymbolDef[] = [
  { kind: 'extinguisherAbc', label: 'Feuerlöscher ABC', code: 'ABC', group: 'fire' },
  { kind: 'extinguisherF', label: 'Fettbrandlöscher (Klasse F)', code: 'F', group: 'fire' },
  { kind: 'extinguisherCo2', label: 'CO2-Löscher', code: 'CO2', group: 'fire' },
  { kind: 'hydrant', label: 'Hydrant', code: 'H', group: 'fire' },
  { kind: 'firstAid', label: 'Erste Hilfe / Sanitätsdienst', code: '+', group: 'rescue' },
  { kind: 'assembly', label: 'Sammelplatz', code: 'SP', group: 'rescue' },
  { kind: 'emergencyLight', label: 'Sicherheitsbeleuchtung', code: 'SB', group: 'rescue' },
  { kind: 'ambulance', label: 'Stellplatz Rettungswagen', code: 'RTW', group: 'rescue' },
  { kind: 'handover', label: 'Übergabepunkt Rettungsdienst', code: 'ÜP', group: 'rescue' },
  { kind: 'security', label: 'Ordnungsdienst / Security', code: 'S', group: 'info' },
  { kind: 'eventControl', label: 'Veranstaltungsleitung', code: 'VL', group: 'info' },
  { kind: 'entry', label: 'Einlass', code: 'E', group: 'info' },
  { kind: 'houseEntrance', label: 'Hauszugang', code: 'HZ', group: 'info' },
  { kind: 'wheelchair', label: 'Barrierefreier Zugang', code: 'BF', group: 'info' },
  { kind: 'toilet', label: 'Toiletten', code: 'WC', group: 'info' },
  { kind: 'toiletAccessible', label: 'Barrierefreies WC', code: 'BWC', group: 'info' },
  { kind: 'cableBridge', label: 'Kabelbrücke', code: 'KB', group: 'hazard' },
  { kind: 'fireplace', label: 'Feuerstelle / Grill', code: 'FS', group: 'hazard' },
  { kind: 'gas', label: 'Gasflaschen', code: 'GAS', group: 'hazard' },
];

const BY_KIND = new Map(SYMBOLS.map((s) => [s.kind, s]));
export const symbolDef = (kind: SafetySymbolKind): SymbolDef => BY_KIND.get(kind) ?? SYMBOLS[0]!;

export const EXTINGUISHERS: ReadonlySet<SafetySymbolKind> = new Set(['extinguisherAbc', 'extinguisherF', 'extinguisherCo2']);
/** Need an extinguisher nearby. */
export const FIRE_SOURCES: ReadonlySet<SafetySymbolKind> = new Set(['fireplace', 'gas']);

export const AREA_LABEL: Record<SafetyAreaKind, string> = {
  besucher: 'Besucherfläche',
  freihalte: 'Freihaltefläche',
  halteverbot: 'Halteverbotszone',
};

/** Longer explanation for the legend. */
export const AREA_LEGEND: Record<SafetyAreaKind, string> = {
  besucher: 'Besucherfläche',
  freihalte: 'Freihaltefläche Feuerwehr / Rettungsdienst',
  halteverbot: 'Halteverbotszone',
};

export const EXIT_LABEL = 'Notausgang';

/** Begrenzung ohne Zaun (outline of the site on the permit plans). */
export const BOUNDARY_LABEL = 'Begrenzung ohne Zaun';

export const LABEL_SIZE_TEXT: Record<PlanLabelSize, string> = { street: 'Straße', number: 'Hausnummer', note: 'Hinweis' };

/** "Notausgang 2", "Feuerlöscher ABC", … for lists and the inspector title. */
export function safetyName(o: SafetyObject): string {
  switch (o.type) {
    case 'area':
      return o.name.trim() || AREA_LABEL[o.kind];
    case 'boundary':
      return BOUNDARY_LABEL;
    case 'exit':
      return o.name.trim() || EXIT_LABEL;
    case 'symbol':
      return symbolDef(o.kind).label;
    case 'dimension':
      return 'Bemaßung';
    case 'label':
      return o.text.trim() || 'Beschriftung';
  }
}

/** Kind of object, e.g. "Freihaltefläche" or "Symbol". */
export function safetyKindName(o: SafetyObject): string {
  switch (o.type) {
    case 'area':
      return AREA_LABEL[o.kind];
    case 'boundary':
      return BOUNDARY_LABEL;
    case 'exit':
      return o.form === 'corridor' ? 'Notausgang mit Korridor' : 'Notausgang im Zaun';
    case 'symbol':
      return 'Symbol';
    case 'dimension':
      return 'Bemaßung';
    case 'label':
      return `Beschriftung (${LABEL_SIZE_TEXT[o.size]})`;
  }
}
