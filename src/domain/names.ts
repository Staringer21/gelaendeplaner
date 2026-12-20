import { entryOf } from './catalog/footprints';
import type { Footprint, NetworkNode, Project, Stand } from './types';
import { isZoneKind, ZONE_LABEL } from './zones/zones';

/** German display names shared by the UI and the reports. */

export const standName = (s: Stand | undefined) => (s?.name?.trim() ? `„${s.name}“` : 'ohne Namen');

export const KIND_LABEL: Record<Footprint['kind'], string> = {
  tent: 'Zelt',
  pitch: 'Stellplatz',
  stage: 'Bühnenfläche',
  special: 'Sonderbau',
  ...ZONE_LABEL,
};

/** "Stand", "Bühne" or the zone kind ("Toilettenbereich", …). */
export const standKindName = (s: Pick<Stand, 'kind'> | undefined) =>
  !s || s.kind === 'stand' ? 'Stand' : s.kind === 'stage' ? 'Bühne' : ZONE_LABEL[s.kind];

/** Pitches and special structures carry a free label (operator, designation). */
export const hasFootprintLabel = (kind: Footprint['kind']) => kind === 'pitch' || kind === 'special';

/** "Zelt 3 × 3", "Stellplatz Foodtruck „Burger Bros“", plus the stand if any. */
export function footprintName(project: Project, fp: Footprint, withStand = true): string {
  const base = entryOf(project, fp).name + (hasFootprintLabel(fp.kind) && fp.label ? ` „${fp.label}“` : '');
  const stand = fp.standId ? project.stands.find((s) => s.id === fp.standId) : undefined;
  // A zone is its own stand: its name says it all.
  if (isZoneKind(fp.kind) && stand) return `${standKindName(stand)} ${standName(stand)}`;
  if (!withStand || !stand) return base;
  return `${base} (${standKindName(stand)} ${standName(stand)})`;
}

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

/** "Stand „Crêpes“", "Bühne „Hauptbühne“" or the name of a pitch / special structure. */
export function ownerName(project: Project, ownerId: string | undefined): string | undefined {
  const stand = project.stands.find((s) => s.id === ownerId);
  if (stand) return `${standKindName(stand)} ${standName(stand)}`;
  const fp = project.footprints.find((f) => f.id === ownerId);
  return fp ? footprintName(project, fp) : undefined;
}
