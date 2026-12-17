import { footprintName, nodeName, standKindName } from './names';
import { consumerLabel } from './reports/reports';
import type { NetworkNode, Project } from './types';

export interface SearchHit {
  ref: { type: 'stand' | 'footprint' | 'node'; id: string };
  label: string;
  /** "Stand", "Bühne", "Stellplatz", "Steckdose", "Stromverbraucher" … */
  kind: string;
}

/** Lower case without accents: "Crêpes" and "crepes" match, "Straße" and "strasse" too. */
export const fold = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss');

const NODE_KIND: Record<NetworkNode['medium'], Record<NetworkNode['type'], string>> = {
  power: { source: 'Steckdose', distributor: 'Verteiler', consumer: 'Stromverbraucher' },
  water: { source: 'Zapfstelle', distributor: 'Wasserverteiler', consumer: 'Wasserverbraucher' },
};

/** Everything that can be searched for on site: stands and stages, labelled areas, network nodes. */
function candidates(project: Project): SearchHit[] {
  const out: SearchHit[] = [];
  for (const s of project.stands) {
    if (s.name?.trim()) out.push({ ref: { type: 'stand', id: s.id }, label: s.name.trim(), kind: standKindName(s) });
  }
  for (const f of project.footprints) {
    // Tents are found through their stand; loose ones have nothing to search for.
    if (f.kind === 'tent' || (f.standId && f.kind === 'stage')) continue;
    out.push({ ref: { type: 'footprint', id: f.id }, label: footprintName(project, f), kind: f.kind === 'pitch' ? 'Stellplatz' : f.kind === 'special' ? 'Sonderbau' : 'Bühnenfläche' });
  }
  for (const n of project.nodes) {
    const label = n.type === 'consumer' ? consumerLabel(project, n) : nodeName(project, n);
    out.push({ ref: { type: 'node', id: n.id }, label, kind: NODE_KIND[n.medium][n.type] });
  }
  return out;
}

const collator = new Intl.Collator('de');

/**
 * Hits for a search text: every word must occur in the name or the kind ("strom bier" finds the
 * power consumers of the beer stand). Names starting with the text come first.
 */
export function searchPlan(project: Project, query: string, limit = 20): SearchHit[] {
  const q = fold(query.trim());
  if (!q) return [];
  const words = q.split(/\s+/);
  const ranked: { hit: SearchHit; rank: number }[] = [];
  for (const hit of candidates(project)) {
    const label = fold(hit.label);
    const text = `${label} ${fold(hit.kind)}`;
    if (!words.every((w) => text.includes(w))) continue;
    const rank = label.startsWith(q) ? 0 : new RegExp(`(^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(label) ? 1 : 2;
    ranked.push({ hit, rank });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank || collator.compare(a.hit.label, b.hit.label))
    .slice(0, limit)
    .map((r) => r.hit);
}
