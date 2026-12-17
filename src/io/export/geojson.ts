import { entryOf, footprintSize } from '../../domain/catalog/footprints';
import { chainRuns, fenceChains } from '../../domain/fences/chains';
import { elementSegments } from '../../domain/fences/geometry';
import { footPositions } from '../../domain/fences/material';
import { projectShapeIndex } from '../../domain/footprints/shapes';
import { rectCorners } from '../../domain/geometry/rect';
import { normalizeAngle } from '../../domain/geometry/vec';
import { isClearance, itemEntryOf, itemSize } from '../../domain/items/catalog';
import { itemWorldPlacement } from '../../domain/items/frame';
import { KIND_LABEL, nodeName, ownerName, standKindName } from '../../domain/names';
import { consumerOwnerId } from '../../domain/network/editing';
import { cableLength, needsAdapter, networkIndex, polylineLength, reachesSource, segmentRating } from '../../domain/network/graph';
import { nodeUtilization } from '../../domain/network/report';
import { consumerLabel, countText, ownerTotals } from '../../domain/reports/reports';
import { LOOSE_TENT_COLOR } from '../../domain/stands/colors';
import { unionOutline } from '../../domain/stands/outline';
import type { Medium, Project, Vec2 } from '../../domain/types';

/**
 * GeoJSON layers for QGIS (PLAN, "Export nach QGIS"): one FeatureCollection per layer in
 * EPSG:25832, flat attributes with ASCII names. The file names are fixed; the QGIS template
 * refers to them.
 */

type Geometry =
  | { type: 'Point'; coordinates: Vec2 }
  | { type: 'LineString'; coordinates: Vec2[] }
  | { type: 'Polygon'; coordinates: Vec2[][] }
  | { type: 'MultiPolygon'; coordinates: Vec2[][][] };

type Properties = Record<string, string | number | boolean | null>;

export interface Feature {
  type: 'Feature';
  geometry: Geometry;
  properties: Properties;
}

export interface FeatureCollection {
  type: 'FeatureCollection';
  name: string;
  crs: { type: 'name'; properties: { name: string } };
  features: Feature[];
}

export const EXPORT_LAYERS = [
  'planbereich',
  'flaechen',
  'staende',
  'items',
  'zaun_elemente',
  'zaun_fuesse',
  'wasser_schlaeuche',
  'wasser_knoten',
  'strom_kabel',
  'strom_knoten',
] as const;
export type ExportLayer = (typeof EXPORT_LAYERS)[number];

/** Margin around everything in the plan for the overview map (metres). */
export const PLAN_MARGIN = 10;

/** Millimetre precision keeps the files small. */
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const pt = (p: Vec2): Vec2 => [r3(p[0]), r3(p[1])];
const ring = (points: Vec2[]): Vec2[] => {
  const out = points.map(pt);
  const [a, b] = [out[0]!, out.at(-1)!];
  if (a[0] !== b[0] || a[1] !== b[1]) out.push(a);
  return out;
};
const degrees = (rad: number) => Math.round(((((normalizeAngle(rad) * 180) / Math.PI) % 360) + 360) % 360 * 10) / 10;

const collection = (name: ExportLayer, features: Feature[]): FeatureCollection => ({
  type: 'FeatureCollection',
  name,
  crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::25832' } },
  features,
});

const feature = (geometry: Geometry, properties: Properties): Feature => ({ type: 'Feature', geometry, properties });

/** All export layers of the plan. */
export function exportLayers(project: Project): Record<ExportLayer, FeatureCollection> {
  const shapes = projectShapeIndex(project);
  const stands = new Map(project.stands.map((s) => [s.id, s]));
  const L = project.settings.fenceElementLength;

  const flaechen = project.footprints.map((f) => {
    const shape = shapes.byId.get(f.id)!;
    const entry = entryOf(project, f);
    const stand = f.standId ? stands.get(f.standId) : undefined;
    const size = footprintSize(project, f);
    return feature(
      { type: 'Polygon', coordinates: [ring(shape.corners)] },
      {
        id: f.id,
        art: KIND_LABEL[f.kind],
        katalog: entry.name,
        bezeichnung: f.label ?? null,
        stand: stand?.name?.trim() || null,
        stand_art: stand ? standKindName(stand) : null,
        breite: size.width,
        tiefe: size.depth,
        drehung: degrees(f.placement.rotation),
        farbe: stand ? stand.color : f.kind === 'tent' ? LOOSE_TENT_COLOR : entry.color,
        pfeil: entry.symbol === 'arrow' ? 1 : 0,
      },
    );
  });

  const staende = project.stands.map((s) => {
    const members = project.footprints.filter((f) => f.standId === s.id);
    const memberShapes = members.map((f) => shapes.byId.get(f.id)!).filter(Boolean);
    const power = ownerTotals(project, s.id, 'power');
    const items = project.items.filter((i) => members.some((m) => m.id === i.footprintId) && !isClearance(itemEntryOf(project, i)));
    return feature(
      { type: 'MultiPolygon', coordinates: unionOutline(memberShapes).map((rings) => rings.map(ring)) },
      {
        id: s.id,
        name: s.name?.trim() || null,
        art: standKindName(s),
        farbe: s.color,
        flaeche: Math.round(memberShapes.reduce((a, x) => a + x.width * x.depth, 0) * 10) / 10,
        zelte: countText(members.map((f) => entryOf(project, f).name)),
        items: countText(items.map((i) => itemEntryOf(project, i).name)),
        verbraucher: power.count,
        leistung_kw: Math.round(power.kw * 100) / 100,
        wasser: ownerTotals(project, s.id, 'water').count,
        gesperrt: s.locked ? 1 : 0,
      },
    );
  });

  const items = project.items.flatMap((i) => {
    const placement = itemWorldPlacement(project, i);
    if (!placement) return [];
    const entry = itemEntryOf(project, i);
    const { width, depth } = itemSize(project, i);
    const standId = project.footprints.find((f) => f.id === i.footprintId)?.standId;
    return [
      feature(
        { type: 'Polygon', coordinates: [ring(rectCorners(placement, width, depth))] },
        {
          id: i.id,
          item: entry.name,
          stand: (standId && stands.get(standId)?.name?.trim()) || null,
          breite: width,
          tiefe: depth,
          freiraum: entry.clearance ? 1 : 0,
          leistung_kw: entry.consumer?.demandKw ?? null,
        },
      ),
    ];
  });

  const chains = fenceChains(project);
  const zaun_elemente = chains.flatMap((chain, c) =>
    chainRuns(project, chain).flatMap((run, r) =>
      elementSegments(run, L).map((seg, e) =>
        feature(
          { type: 'LineString', coordinates: seg.map(pt) },
          {
            zaunzug: c + 1,
            abschnitt: r + 1,
            element: e + 1,
            beweglich: run.rollers.some((x) => x.elementIndex === e) ? 1 : 0,
            gesperrt: run.locked ? 1 : 0,
          },
        ),
      ),
    ),
  );
  const zaun_fuesse = footPositions(project).map((p) => feature({ type: 'Point', coordinates: pt(p) }, { fuss: 1 }));

  const ix = networkIndex(project);
  const nodes = (medium: Medium) =>
    project.nodes
      .filter((n) => n.medium === medium)
      .flatMap((n) => {
        const at = ix.positions.get(n.id);
        if (!at) return [];
        const typ =
          n.type === 'source'
            ? medium === 'power'
              ? 'Steckdose'
              : 'Zapfstelle'
            : n.type === 'distributor'
              ? medium === 'power'
                ? 'Verteiler'
                : 'Wasserverteiler'
              : 'Verbraucher';
        const outlets =
          n.type === 'consumer'
            ? null
            : medium === 'power'
              ? [32, 16]
                  .map((r) => [r, n.outlets.filter((o) => o.rating === r).length] as const)
                  .filter(([, c]) => c > 0)
                  .map(([r, c]) => `${c}×${r} A`)
                  .join(' + ')
              : `${n.outlets.length}`;
        const u = medium === 'power' && n.type !== 'consumer' ? nodeUtilization(project, n.id) : undefined;
        return [
          feature(
            { type: 'Point', coordinates: pt(at) },
            {
              id: n.id,
              typ,
              name: nodeName(project, n),
              bezeichnung: consumerLabel(project, n),
              gehoert_zu: n.type === 'consumer' ? (ownerName(project, consumerOwnerId(project, n)) ?? null) : null,
              leistung_kw: n.type === 'consumer' && medium === 'power' ? (n.demandKw ?? null) : null,
              stecker: n.type === 'consumer' && n.plug ? `CEE ${n.plug} A` : n.type === 'distributor' && n.inputRating ? `CEE ${n.inputRating} A` : null,
              anschluesse: outlets,
              auslastung: u !== undefined ? Math.round(u * 100) : null,
              angeschlossen: n.type === 'consumer' ? (reachesSource(ix, n.id) ? 1 : 0) : null,
              aus: n.type === 'consumer' && n.off ? 1 : 0,
            },
          ),
        ];
      });
  const cables = (medium: Medium) =>
    project.segments
      .filter((s) => s.medium === medium)
      .map((s, i) => {
        const route = ix.routes.get(s.id) ?? [];
        const rating = segmentRating(ix, s);
        const from = ix.nodes.get(s.from.nodeId);
        const to = ix.nodes.get(s.to.nodeId);
        return feature(
          { type: 'LineString', coordinates: route.map(pt) },
          {
            id: s.id,
            nr: i + 1,
            typ: rating ? `CEE ${rating} A` : null,
            ampere: rating ?? null,
            von: from ? nodeName(project, from) : null,
            nach: to ? consumerLabel(project, to) : null,
            laenge_m: cableLength(polylineLength(route)),
            parallel: ix.followsValid.get(s.id) ? 1 : 0,
            adapter: needsAdapter(ix, s) ? 1 : 0,
          },
        );
      })
      .filter((f) => (f.geometry as { coordinates: Vec2[] }).coordinates.length >= 2);

  const layers = {
    flaechen: collection('flaechen', flaechen),
    staende: collection('staende', staende),
    items: collection('items', items),
    zaun_elemente: collection('zaun_elemente', zaun_elemente),
    zaun_fuesse: collection('zaun_fuesse', zaun_fuesse),
    wasser_schlaeuche: collection('wasser_schlaeuche', cables('water')),
    wasser_knoten: collection('wasser_knoten', nodes('water')),
    strom_kabel: collection('strom_kabel', cables('power')),
    strom_knoten: collection('strom_knoten', nodes('power')),
  };
  return { planbereich: collection('planbereich', [planArea(project, Object.values(layers))]), ...layers };
}

/**
 * One rectangle around everything in the plan plus a margin: the QGIS overview layout takes its
 * map extent from it. Without content it falls back to the project's start view.
 */
function planArea(project: Project, layers: FeatureCollection[]): Feature {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const visit = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') {
      const [x, y] = c as Vec2;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  for (const l of layers) for (const f of l.features) visit(f.geometry.coordinates);
  if (!Number.isFinite(x0)) {
    const [cx, cy] = project.settings.homeView.center;
    [x0, y0, x1, y1] = [cx - 50, cy - 50, cx + 50, cy + 50];
  }
  const m = PLAN_MARGIN;
  const box: Vec2[] = [
    [x0 - m, y0 - m],
    [x1 + m, y0 - m],
    [x1 + m, y1 + m],
    [x0 - m, y1 + m],
  ];
  return feature({ type: 'Polygon', coordinates: [ring(box)] }, { name: project.name });
}
