import { localToWorld, worldToLocal } from '../geometry/rect';
import type { Footprint, Placement, Vec2, ZoneKind } from '../types';

/**
 * Sonderbereiche (zones): Toilettenbereich, Lagerbereich and Custom-Bereich. A zone is a footprint
 * whose shape is a free polygon (`outline`, footprint-local); it is always a stand of its own, so
 * it carries a name and is fitted out with items in the stand editor.
 */
export const ZONE_KINDS: readonly ZoneKind[] = ['wc', 'storage', 'custom'];

export const isZoneKind = (kind: string): kind is ZoneKind => kind === 'wc' || kind === 'storage' || kind === 'custom';

export const ZONE_LABEL: Record<ZoneKind, string> = {
  wc: 'Toilettenbereich',
  storage: 'Lagerbereich',
  custom: 'Custom-Bereich',
};

/** Smallest zone area (m²): below that a polygon counts as collapsed. */
export const MIN_ZONE_AREA = 0.25;

const round = (v: number) => Math.round(v * 10000) / 10000;

/** Area of a ring (absolute value of the shoelace sum). */
export function ringArea(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function segmentsMeet(p1: Vec2, p2: Vec2, q1: Vec2, q2: Vec2): boolean {
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (a: Vec2, b: Vec2, p: Vec2, d: number) =>
    Math.abs(d) < 1e-12 && p[0] >= Math.min(a[0], b[0]) - 1e-12 && p[0] <= Math.max(a[0], b[0]) + 1e-12 && p[1] >= Math.min(a[1], b[1]) - 1e-12 && p[1] <= Math.max(a[1], b[1]) + 1e-12;
  return on(q1, q2, p1, d1) || on(q1, q2, p2, d2) || on(p1, p2, q1, d3) || on(p1, p2, q2, d4);
}

/** A usable zone outline: at least three corners, no crossing edges, not collapsed. */
export function isSimpleRing(points: readonly Vec2[]): boolean {
  const n = points.length;
  if (n < 3 || ringArea(points) < MIN_ZONE_AREA) return false;
  for (let i = 0; i < n; i++) {
    const a1 = points[i]!;
    const a2 = points[(i + 1) % n]!;
    if (Math.hypot(a2[0] - a1[0], a2[1] - a1[1]) < 1e-6) return false;
    for (let j = i + 1; j < n; j++) {
      // Neighbouring edges share a corner; skip them (also the closing pair).
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsMeet(a1, a2, points[j]!, points[(j + 1) % n]!)) return false;
    }
  }
  return true;
}

/** [minX, minY, maxX, maxY] of points. */
export function pointsBox(points: readonly Vec2[]): [number, number, number, number] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * Placement and local outline of a polygon drawn in world coordinates: the axes run along the
 * first edge (so items stand parallel to it), the origin is the middle of the bounding box.
 */
export function zoneFrom(points: readonly Vec2[]): { placement: Placement; outline: Vec2[] } {
  const a = points[0]!;
  const b = points[1]!;
  const rotation = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const local = points.map((p) => worldToLocal({ center: a, rotation }, p));
  const [x0, y0, x1, y1] = pointsBox(local);
  const center = localToWorld({ center: a, rotation }, [(x0 + x1) / 2, (y0 + y1) / 2]);
  const placement: Placement = { center: [round(center[0]), round(center[1])], rotation };
  return { placement, outline: outlineFromWorld(placement, points) };
}

/** Local outline for corners given in world coordinates (the placement stays). */
export function outlineFromWorld(placement: Placement, world: readonly Vec2[]): Vec2[] {
  return world.map((p) => {
    const l = worldToLocal(placement, p);
    return [round(l[0]), round(l[1])];
  });
}

/** Corners of a zone in world coordinates (empty without outline). */
export function outlineWorld(fp: Pick<Footprint, 'placement' | 'outline'>, placement: Placement = fp.placement): Vec2[] {
  return (fp.outline ?? []).map((p) => localToWorld(placement, p));
}

/** Point in polygon (even-odd rule). */
export function insideRing(points: readonly Vec2[], p: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Area of a polygon that lies inside an axis-parallel box. */
export function areaInBox(points: readonly Vec2[], box: readonly [number, number, number, number]): number {
  return areaInConvex(points, [
    [box[0], box[1]],
    [box[2], box[1]],
    [box[2], box[3]],
    [box[0], box[3]],
  ]);
}

/**
 * Area of a polygon (convex or not) that lies inside a convex polygon `clip` of either
 * orientation (Sutherland–Hodgman, one half-plane per clip edge).
 */
export function areaInConvex(points: readonly Vec2[], clip: readonly Vec2[]): number {
  if (clip.length < 3) return 0;
  let signed = 0;
  for (let i = 0; i < clip.length; i++) signed += cross([0, 0], clip[i]!, clip[(i + 1) % clip.length]!);
  const dir = signed >= 0 ? 1 : -1;
  let poly: Vec2[] = [...points];
  for (let k = 0; k < clip.length && poly.length > 0; k++) {
    const a = clip[k]!;
    const b = clip[(k + 1) % clip.length]!;
    const side = (p: Vec2) => cross(a, b, p) * dir;
    const out: Vec2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i]!;
      const prev = poly[(i + poly.length - 1) % poly.length]!;
      const sc = side(cur);
      const sp = side(prev);
      if (sc >= 0 !== sp >= 0) {
        const t = sp / (sp - sc);
        out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
      if (sc >= 0) out.push(cur);
    }
    poly = out;
  }
  return poly.length >= 3 ? ringArea(poly) : 0;
}

/** Next free default name: "Toilettenbereich 1", "Toilettenbereich 2", … */
export function nextZoneName(kind: ZoneKind, takenNames: Iterable<string | undefined>): string {
  const taken = new Set([...takenNames].map((n) => n?.trim()));
  for (let i = 1; ; i++) {
    const name = `${ZONE_LABEL[kind]} ${i}`;
    if (!taken.has(name)) return name;
  }
}
