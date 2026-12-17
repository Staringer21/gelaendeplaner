import type { CeeRating, Medium, NetworkNode, Project } from '../types';
import {
  cableLength,
  distributorUtilization,
  needsAdapter,
  networkIndex,
  outletLoads,
  polylineLength,
  reachesSource,
  segmentRating,
  isActiveConsumer,
  type OutletLoad,
} from './graph';
import { consumerOwnerId } from './editing';

export interface CableRow {
  segmentId: string;
  rating?: CeeRating;
  fromId: string;
  toId: string;
  /** Rounded up to 0.5 m. */
  length: number;
  parallel: boolean;
  adapter: boolean;
}

export interface CableSummary {
  rows: CableRow[];
  /** Count and total length per type ('16', '32', or '' for water/unknown). */
  byType: { rating?: CeeRating; count: number; length: number }[];
  distributors: { inputRating?: CeeRating; outlets: string; count: number }[];
  adapters: { plug: CeeRating; outlet: CeeRating; count: number }[];
}

const outletText = (n: Extract<NetworkNode, { type: 'distributor' }>) => {
  const c32 = n.outlets.filter((o) => o.rating === 32).length;
  const c16 = n.outlets.filter((o) => o.rating === 16).length;
  const other = n.outlets.length - c32 - c16;
  return [c32 ? `${c32}×32 A` : '', c16 ? `${c16}×16 A` : '', other ? `${other} ${other === 1 ? 'Abgang' : 'Abgänge'}` : '']
    .filter(Boolean)
    .join(' + ');
};

/** Cable list, distributors and adapters of one medium (the "Kabelliste"). */
export function cableSummary(project: Project, medium: Medium = 'power'): CableSummary {
  const ix = networkIndex(project);
  const rows: CableRow[] = project.segments
    .filter((s) => s.medium === medium)
    .map((s) => {
      const rating = segmentRating(ix, s);
      return {
        segmentId: s.id,
        ...(rating ? { rating } : {}),
        fromId: s.from.nodeId,
        toId: s.to.nodeId,
        length: cableLength(polylineLength(ix.routes.get(s.id) ?? [])),
        parallel: !!ix.followsValid.get(s.id),
        adapter: needsAdapter(ix, s),
      };
    });
  const byType = new Map<string, { rating?: CeeRating; count: number; length: number }>();
  for (const r of rows) {
    const key = String(r.rating ?? '');
    const t = byType.get(key) ?? { ...(r.rating ? { rating: r.rating } : {}), count: 0, length: 0 };
    t.count += 1;
    t.length += r.length;
    byType.set(key, t);
  }
  const distributors = new Map<string, { inputRating?: CeeRating; outlets: string; count: number }>();
  for (const n of project.nodes) {
    if (n.type !== 'distributor' || n.medium !== medium) continue;
    const key = `${n.inputRating ?? ''}|${outletText(n)}`;
    const t = distributors.get(key) ?? { ...(n.inputRating ? { inputRating: n.inputRating } : {}), outlets: outletText(n), count: 0 };
    t.count += 1;
    distributors.set(key, t);
  }
  const adapters = new Map<string, { plug: CeeRating; outlet: CeeRating; count: number }>();
  for (const s of project.segments) {
    if (s.medium !== medium || !needsAdapter(ix, s)) continue;
    const target = ix.nodes.get(s.to.nodeId)!;
    const plug = (target.type === 'consumer' ? target.plug : target.type === 'distributor' ? target.inputRating : undefined)!;
    const outlet = segmentRating(ix, s)!;
    const key = `${plug}|${outlet}`;
    const t = adapters.get(key) ?? { plug, outlet, count: 0 };
    t.count += 1;
    adapters.set(key, t);
  }
  const ratingOrder = (r?: CeeRating) => r ?? 0;
  return {
    rows,
    byType: [...byType.values()].sort((a, b) => ratingOrder(b.rating) - ratingOrder(a.rating)),
    distributors: [...distributors.values()],
    adapters: [...adapters.values()],
  };
}

export interface SourceLoad {
  nodeId: string;
  outlets: OutletLoad[];
  /** Distributors only: utilisation of the input. */
  inputUtilization?: number;
}

/** Load per source and distributor ("Stromlast"). */
export function loadSummary(project: Project): SourceLoad[] {
  const ix = networkIndex(project);
  return project.nodes
    .filter((n) => n.medium === 'power' && n.type !== 'consumer')
    .map((n) => {
      const u = distributorUtilization(ix, n.id);
      return { nodeId: n.id, outlets: outletLoads(ix, n.id), ...(u !== undefined ? { inputUtilization: u } : {}) };
    });
}

/** Worst utilisation at a node (outlets and input), for colouring. */
export function nodeUtilization(project: Project, nodeId: string): number | undefined {
  const ix = networkIndex(project);
  const values = outletLoads(ix, nodeId)
    .map((o) => o.utilization)
    .filter((u): u is number => u !== undefined);
  const input = distributorUtilization(ix, nodeId);
  if (input !== undefined) values.push(input);
  return values.length ? Math.max(...values) : undefined;
}

/** Power consumers that are switched on but not fed from a source. */
export function unconnectedConsumers(project: Project): string[] {
  const ix = networkIndex(project);
  return project.nodes.filter((n) => n.type === 'consumer' && !n.off && !reachesSource(ix, n.id)).map((n) => n.id);
}

/** Switched-on consumers of one medium that belong to a stand or pitch, and their total demand. */
export function ownerConsumers(project: Project, ownerId: string, medium: Medium): { count: number; kw: number } {
  let count = 0;
  let kw = 0;
  for (const n of project.nodes) {
    if (n.medium !== medium || !isActiveConsumer(n) || consumerOwnerId(project, n) !== ownerId) continue;
    count++;
    kw += n.demandKw ?? 0;
  }
  return { count, kw };
}
