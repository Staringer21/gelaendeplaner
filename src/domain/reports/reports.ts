import { entryOf, footprintSize, isFittable } from '../catalog/footprints';
import { chainRuns, fenceChains } from '../fences/chains';
import { fenceMaterial } from '../fences/material';
import { projectShapeIndex } from '../footprints/shapes';
import { normalizeAngle } from '../geometry/vec';
import { isClearance, itemEntryOf } from '../items/catalog';
import { nodeName, ownerName, standKindName } from '../names';
import { consumerOwnerId } from '../network/editing';
import { consumersBelow, distributorUtilization, isActiveConsumer, networkIndex, outletLoads, reachesSource } from '../network/graph';
import { cableSummary } from '../network/report';
import { symbolOwnerId } from '../safety/attach';
import { EXTINGUISHERS, symbolDef } from '../safety/catalog';
import { standArea } from '../stands/grouping';
import type { ConsumerNode, Medium, NetworkNode, Project, Stand } from '../types';
import { num, text, type Report, type Row } from './table';

/** All reports of the plan ("Auswertungen"), computed from the document. */
export function buildReports(project: Project): Report[] {
  return [
    standReport(project),
    tentReport(project),
    itemReport(project),
    powerReport(project),
    cableReport(project, 'power'),
    waterReport(project),
    fenceReport(project),
    extinguisherReport(project),
    specialReport(project),
  ];
}

// ---------------------------------------------------------------------------------------------
// Helpers

const collator = new Intl.Collator('de');

/** Display name of a stand or stage without quotes; empty for unnamed ones. */
const plainName = (s: Stand) => s.name?.trim() ?? '';

const STAND_ORDER: Record<Stand['kind'], number> = { stand: 0, wc: 1, storage: 2, custom: 3, stage: 4 };

/** Stands first, then zones and stages; by name, unnamed last. */
function sortedStands(project: Project): Stand[] {
  return [...project.stands].sort(
    (a, b) =>
      STAND_ORDER[a.kind] - STAND_ORDER[b.kind] ||
      Number(!plainName(a)) - Number(!plainName(b)) ||
      collator.compare(plainName(a), plainName(b)),
  );
}

const standLabel = (s: Stand) => plainName(s) || `${standKindName(s)} ohne Namen`;

/** "Ton (Bühne „Hauptbühne“)": consumer names are only unique together with their owner. */
export function consumerLabel(project: Project, n: NetworkNode): string {
  const name = nodeName(project, n);
  if (n.type !== 'consumer' || n.foodTruck) return name;
  const owner = ownerName(project, consumerOwnerId(project, n));
  // "Toilettenwagen (Toilettenwagen)" says nothing more than once.
  return owner && owner !== name ? `${name} (${owner})` : name;
}

/** "2 × Zelt 3 × 3, 1 × Zelt 6 × 3" */
export function countText(names: string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([n, c]) => `${c} × ${n}`).join(', ');
}

/** Switched-on consumers of one medium that belong to an owner, and their demand. */
export function ownerTotals(project: Project, ownerId: string, medium: Medium) {
  let count = 0;
  let kw = 0;
  for (const n of project.nodes) {
    if (n.medium !== medium || !isActiveConsumer(n) || consumerOwnerId(project, n) !== ownerId) continue;
    count++;
    kw += n.demandKw ?? 0;
  }
  return { count, kw };
}

/** Item counts per catalog name, without free areas. */
function itemNames(project: Project, standId?: string): string[] {
  const fps = new Map(project.footprints.map((f) => [f.id, f]));
  return project.items
    .filter((i) => standId === undefined || fps.get(i.footprintId)?.standId === standId)
    .map((i) => itemEntryOf(project, i))
    .filter((e) => !isClearance(e))
    .map((e) => e.name);
}

/** Names of the extinguishers attached to an owner (stand or single area), e.g. "Feuerlöscher ABC". */
function extinguisherNames(project: Project, ownerId?: string): string[] {
  return project.safety.flatMap((o) =>
    o.type === 'symbol' && EXTINGUISHERS.has(o.kind) && (ownerId === undefined || symbolOwnerId(project, o) === ownerId) ? [symbolDef(o.kind).label] : [],
  );
}

function countRows(names: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].sort((a, b) => collator.compare(a[0], b[0]));
}

const ratingText = (r?: number) => (r ? `CEE ${r} A` : '');
const yes = (b: boolean) => (b ? 'ja' : '');
const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;

// ---------------------------------------------------------------------------------------------
// Reports

function standReport(project: Project): Report {
  const shapes = projectShapeIndex(project);
  const rows: Row[] = sortedStands(project).map((s) => {
    const members = project.footprints.filter((f) => f.standId === s.id);
    const power = ownerTotals(project, s.id, 'power');
    const water = ownerTotals(project, s.id, 'water');
    const area = standArea(members.map((f) => shapes.byId.get(f.id)!).filter(Boolean));
    return {
      cells: [
        standLabel(s),
        standKindName(s),
        countText(members.map((f) => entryOf(project, f).name)),
        round(area, 1),
        isFittable(s.kind) ? itemNames(project, s.id).length : null,
        power.count,
        round(power.kw, 2),
        water.count,
        countText(extinguisherNames(project, s.id)),
      ],
      ref: { type: 'stand', id: s.id },
    };
  });
  const pitches: Row[] = project.footprints
    .filter((f) => f.kind === 'pitch')
    .map((f) => {
      const size = footprintSize(project, f);
      const power = ownerTotals(project, f.id, 'power');
      return {
        cells: [entryOf(project, f).name, f.label ?? '', size.width, size.depth, power.count, round(power.kw, 2), countText(extinguisherNames(project, f.id))],
        ref: { type: 'footprint', id: f.id },
      };
    });
  return {
    id: 'stands',
    title: 'Standliste',
    file: 'standliste',
    tables: [
      {
        title: 'Stände, Sonderbereiche und Bühnen',
        columns: [
          text('Name'),
          text('Art'),
          text('Zelte / Flächen'),
          num('Fläche (m²)', 1),
          num('Items'),
          num('Stromverbraucher'),
          num('Leistung (kW)', 2),
          num('Wasseranschlüsse'),
          text('Feuerlöscher'),
        ],
        rows,
        empty: 'Noch keine Stände.',
      },
      {
        title: 'Stellplätze',
        columns: [
          text('Stellplatz'),
          text('Betreiber'),
          num('Breite (m)', 2),
          num('Tiefe (m)', 2),
          num('Stromverbraucher'),
          num('Leistung (kW)', 2),
          text('Feuerlöscher'),
        ],
        rows: pitches,
        empty: 'Keine Stellplätze.',
      },
    ],
  };
}

function tentReport(project: Project): Report {
  const tents = project.footprints.filter((f) => f.kind === 'tent');
  const byEntry = new Map<string, { inStand: number; loose: number }>();
  for (const t of tents) {
    const name = entryOf(project, t).name;
    const c = byEntry.get(name) ?? { inStand: 0, loose: 0 };
    if (t.standId) c.inStand++;
    else c.loose++;
    byEntry.set(name, c);
  }
  const total: Row[] = [...byEntry]
    .sort((a, b) => collator.compare(a[0], b[0]))
    .map(([name, c]) => ({ cells: [name, c.inStand + c.loose, c.inStand, c.loose] }));
  if (total.length > 1) {
    const inStand = tents.filter((t) => t.standId).length;
    total.push({ cells: ['Gesamt', tents.length, inStand, tents.length - inStand], total: true });
  }
  const perStand: Row[] = sortedStands(project)
    .filter((s) => s.kind === 'stand')
    .flatMap((s) =>
      countRows(tents.filter((t) => t.standId === s.id).map((t) => entryOf(project, t).name)).map(([name, n]) => ({
        cells: [standLabel(s), name, n],
        ref: { type: 'stand' as const, id: s.id },
      })),
    );
  return {
    id: 'tents',
    title: 'Zeltliste',
    file: 'zeltliste',
    tables: [
      { title: 'Gesamt', columns: [text('Zelt'), num('Anzahl'), num('in Ständen'), num('lose')], rows: total, empty: 'Keine Zelte.' },
      { title: 'Je Stand', columns: [text('Stand'), text('Zelt'), num('Anzahl')], rows: perStand, empty: 'Keine Stände.' },
    ],
  };
}

function itemReport(project: Project): Report {
  const all = itemNames(project);
  const total: Row[] = countRows(all).map(([name, n]) => ({ cells: [name, n] }));
  if (total.length > 1) total.push({ cells: ['Gesamt', all.length], total: true });
  const perStand: Row[] = sortedStands(project)
    .filter((s) => isFittable(s.kind))
    .flatMap((s) =>
      countRows(itemNames(project, s.id)).map(([name, n]) => ({ cells: [standLabel(s), name, n], ref: { type: 'stand' as const, id: s.id } })),
    );
  return {
    id: 'items',
    title: 'Itemliste',
    file: 'itemliste',
    tables: [
      { title: 'Gesamt', columns: [text('Item'), num('Anzahl')], rows: total, empty: 'Keine Items (Freiräume zählen nicht).' },
      { title: 'Je Stand', columns: [text('Stand'), text('Item'), num('Anzahl')], rows: perStand, empty: 'Keine Items in Ständen.' },
    ],
  };
}

function powerReport(project: Project): Report {
  const ix = networkIndex(project);
  const feeders = project.nodes.filter((n) => n.medium === 'power' && n.type !== 'consumer');
  const rows: Row[] = [];
  for (const n of feeders) {
    const ref = { type: 'node' as const, id: n.id };
    const input = distributorUtilization(ix, n.id);
    if (n.type === 'distributor') {
      const load = outletLoads(ix, n.id).reduce((s, o) => s + o.loadKw, 0);
      rows.push({
        cells: [nodeName(project, n), `Eingang ${ratingText(n.inputRating)}`.trim(), '', round(load, 2), input !== undefined ? round(input * 100, 0) : null, ''],
        ref,
      });
    }
    outletLoads(ix, n.id).forEach((o, i) => {
      const to = o.segment ? ix.nodes.get(o.segment.to.nodeId) : undefined;
      const below = o.segment ? consumersBelow(ix, o.segment.to.nodeId) : [];
      rows.push({
        cells: [
          nodeName(project, n),
          `${i + 1}: ${ratingText(o.outlet.rating)}`,
          to ? consumerLabel(project, to) : 'frei',
          round(o.loadKw, 2),
          o.utilization !== undefined && o.segment ? round(o.utilization * 100, 0) : null,
          below.map((c) => consumerLabel(project, c)).join(', '),
        ],
        ref,
      });
    });
  }
  const consumers = project.nodes.filter((n): n is ConsumerNode => n.type === 'consumer' && n.medium === 'power');
  const on = consumers.filter((c) => !c.off);
  const connected = on.filter((c) => reachesSource(ix, c.id));
  const open = on.filter((c) => !reachesSource(ix, c.id));
  const kw = (list: ConsumerNode[]) => round(list.reduce((s, c) => s + (c.demandKw ?? 0), 0), 2);
  return {
    id: 'power',
    title: 'Stromlast',
    file: 'stromlast',
    tables: [
      {
        title: 'Je Anschluss',
        columns: [text('Steckdose / Verteiler'), text('Anschluss'), text('Kabel nach'), num('Last (kW)', 2), num('Auslastung (%)'), text('Verbraucher dahinter')],
        rows,
        empty: 'Noch keine Steckdosen.',
      },
      {
        title: 'Verbraucher',
        columns: [text(''), num('Anzahl'), num('Leistung (kW)', 2)],
        rows: [
          { cells: ['angeschlossen', connected.length, kw(connected)] },
          { cells: ['nicht angeschlossen', open.length, kw(open)] },
          { cells: ['ausgeschaltet', consumers.length - on.length, null] },
          { cells: ['Gesamt (eingeschaltet)', on.length, kw(on)], total: true },
        ],
        empty: '',
      },
    ],
  };
}

function cableReport(project: Project, medium: Medium): Report {
  const power = medium === 'power';
  const sum = cableSummary(project, medium);
  const rows: Row[] = sum.rows.map((r, i) => ({
    cells: [
      i + 1,
      ...(power ? [ratingText(r.rating)] : []),
      nodeName(project, project.nodes.find((n) => n.id === r.fromId)!),
      consumerLabel(project, project.nodes.find((n) => n.id === r.toId)!),
      r.length,
      yes(r.parallel),
      ...(power ? [yes(r.adapter)] : []),
    ],
    ref: { type: 'segment', id: r.segmentId },
  }));
  const byType: Row[] = sum.byType.map((t) => ({ cells: [...(power ? [ratingText(t.rating)] : []), t.count, t.length] }));
  if (power && byType.length > 1) {
    byType.push({ cells: ['Gesamt', sum.rows.length, sum.rows.reduce((s, r) => s + r.length, 0)], total: true });
  }
  const tables: Report['tables'] = [
    {
      title: power ? 'Kabel' : 'Schläuche',
      columns: [
        num('Nr.'),
        ...(power ? [text('Typ')] : []),
        text('Von'),
        text('Nach'),
        num('Länge (m)', 1),
        text('parallel geführt'),
        ...(power ? [text('Adapter')] : []),
      ],
      rows,
      empty: power ? 'Noch keine Kabel.' : 'Noch keine Schläuche.',
    },
    {
      title: 'Summe',
      columns: [...(power ? [text('Typ')] : []), num('Anzahl'), num('Länge (m)', 1)],
      rows: byType,
      empty: `Keine ${power ? 'Kabel' : 'Schläuche'}.`,
    },
    {
      title: power ? 'Kabelverteiler' : 'Wasserverteiler (Abzweige)',
      columns: [...(power ? [text('Eingang')] : []), text('Abgänge'), num('Anzahl')],
      rows: sum.distributors.map((d) => ({ cells: [...(power ? [ratingText(d.inputRating)] : []), d.outlets, d.count] })),
      empty: 'Keine Verteiler.',
    },
  ];
  if (power) {
    tables.push({
      title: 'Adapter',
      columns: [text('Stecker'), text('an Anschluss'), num('Anzahl')],
      rows: sum.adapters.map((a) => ({ cells: [ratingText(a.plug), ratingText(a.outlet), a.count] })),
      empty: 'Keine Adapter nötig.',
    });
  }
  return power
    ? { id: 'cables', title: 'Kabelliste', file: 'kabelliste', tables }
    : { id: 'water', title: 'Wasser', file: 'wasser', tables };
}

function waterReport(project: Project): Report {
  const ix = networkIndex(project);
  const rows: Row[] = [];
  for (const n of project.nodes.filter((x) => x.medium === 'water' && x.type !== 'consumer')) {
    outletLoads(ix, n.id).forEach((o, i) => {
      const to = o.segment ? ix.nodes.get(o.segment.to.nodeId) : undefined;
      const below = o.segment ? consumersBelow(ix, o.segment.to.nodeId) : [];
      rows.push({
        cells: [nodeName(project, n), i + 1, to ? consumerLabel(project, to) : 'frei', below.map((c) => consumerLabel(project, c)).join(', ')],
        ref: { type: 'node', id: n.id },
      });
    });
  }
  const hoses = cableReport(project, 'water');
  return {
    ...hoses,
    tables: [
      {
        title: 'Je Zapfstelle',
        columns: [text('Zapfstelle / Verteiler'), num('Abgang'), text('Schlauch nach'), text('Verbraucher dahinter')],
        rows,
        empty: 'Noch keine Zapfstellen.',
      },
      ...hoses.tables,
    ],
  };
}

function fenceReport(project: Project): Report {
  const { total, chains } = fenceMaterial(project);
  const order = new Map(fenceChains(project).map((c, i) => [c.id, i + 1]));
  const rows: Row[] = chains.map(({ chain, material: m }) => ({
    cells: [
      `Zaunzug ${order.get(chain.id)}`,
      chain.closed ? 'Ring' : 'offen',
      chainRuns(project, chain).length,
      m.elements,
      round(m.length, 2),
      m.feet,
      m.rollers,
      m.clamps,
      yes(chainRuns(project, chain).some((r) => r.locked)),
      boundaryText(chainRuns(project, chain)),
    ],
    ref: { type: 'fence', id: chain.id },
  }));
  if (rows.length > 0) {
    rows.push({ cells: ['Gesamt', '', project.fences.length, total.elements, round(total.length, 2), total.feet, total.rollers, total.clamps, '', ''], total: true });
  }
  return {
    id: 'fences',
    title: 'Zaunmaterial',
    file: 'zaunmaterial',
    tables: [
      {
        title: 'Je Zaunzug und gesamt',
        columns: [
          text('Zaunzug'),
          text('Form'),
          num('Abschnitte'),
          num('Elemente'),
          num('Länge (m)', 2),
          num('Füße (je mit Gewicht)'),
          num('Rollen'),
          num('Schellen'),
          text('gesperrt'),
          text('Außenbegrenzung'),
        ],
        rows,
        empty: 'Noch keine Zäune.',
      },
    ],
  };
}

/** "ja", "teilweise" or empty: whether a chain's runs are marked as Außenbegrenzung. */
function boundaryText(runs: { boundary?: boolean }[]): string {
  const n = runs.filter((r) => r.boundary).length;
  return n === 0 ? '' : n === runs.length ? 'ja' : 'teilweise';
}

/** Extinguishers in total (attached and free) and per stand or single area they are attached to. */
function extinguisherReport(project: Project): Report {
  const all = extinguisherNames(project);
  const total: Row[] = countRows(all).map(([name, n]) => ({ cells: [name, n] }));
  if (total.length > 1) total.push({ cells: ['Gesamt', all.length], total: true });
  const perStand: Row[] = sortedStands(project).flatMap((s) =>
    countRows(extinguisherNames(project, s.id)).map(([name, n]) => ({ cells: [standLabel(s), name, n], ref: { type: 'stand' as const, id: s.id } })),
  );
  const single: Row[] = project.footprints
    .filter((f) => !f.standId)
    .flatMap((f) =>
      countRows(extinguisherNames(project, f.id)).map(([name, n]) => ({
        cells: [f.label?.trim() ? `${entryOf(project, f).name} „${f.label.trim()}“` : entryOf(project, f).name, name, n],
        ref: { type: 'footprint' as const, id: f.id },
      })),
    );
  const free = all.length - project.safety.filter((o) => o.type === 'symbol' && o.attached && EXTINGUISHERS.has(o.kind)).length;
  return {
    id: 'extinguishers',
    title: 'Feuerlöscher',
    file: 'feuerloescher',
    tables: [
      { title: 'Gesamt', columns: [text('Löscher'), num('Anzahl')], rows: total, empty: 'Keine Feuerlöscher.' },
      {
        title: 'Je Stand und Fläche',
        columns: [text('Stand / Fläche'), text('Löscher'), num('Anzahl')],
        rows: [...perStand, ...single],
        empty: free > 0 ? 'Kein Feuerlöscher hängt an einem Stand (alle frei gesetzt).' : 'Keine Feuerlöscher an Ständen.',
      },
    ],
  };
}

function specialReport(project: Project): Report {
  const rows: Row[] = project.footprints
    .filter((f) => f.kind === 'special')
    .map((f) => {
      const size = footprintSize(project, f);
      const consumers = project.nodes.filter((n) => n.type === 'consumer' && n.anchor?.footprintId === f.id);
      const deg = (normalizeAngle(f.placement.rotation) * 180) / Math.PI;
      return {
        cells: [
          entryOf(project, f).name,
          f.label ?? '',
          size.width,
          size.depth,
          round(f.placement.center[0], 2),
          round(f.placement.center[1], 2),
          round(((deg % 360) + 360) % 360, 1),
          consumers.map((n) => `${nodeName(project, n)} (${n.medium === 'power' ? 'Strom' : 'Wasser'})`).join(', '),
        ],
        ref: { type: 'footprint' as const, id: f.id },
      };
    })
    .sort((a, b) => collator.compare(String(a.cells[0]), String(b.cells[0])));
  return {
    id: 'specials',
    title: 'Sonderbauten',
    file: 'sonderbauten',
    tables: [
      {
        title: 'Sonderbauten',
        columns: [
          text('Typ'),
          text('Bezeichnung'),
          num('Breite (m)', 2),
          num('Tiefe (m)', 2),
          num('Ost (E, EPSG:25832)', 2),
          num('Nord (N, EPSG:25832)', 2),
          num('Drehung (°)', 1),
          text('Verbraucher'),
        ],
        rows,
        empty: 'Keine Sonderbauten.',
      },
    ],
  };
}
