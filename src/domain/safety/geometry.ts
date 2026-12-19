import Coordinate from 'jsts/org/locationtech/jts/geom/Coordinate.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import type Polygon from 'jsts/org/locationtech/jts/geom/Polygon.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js';
import BufferParameters from 'jsts/org/locationtech/jts/operation/buffer/BufferParameters.js';
import { SAFETY } from '../config';
import { add, bbox, distance, rotateAround } from '../geometry/vec';
import { polylineLength, projectOnPolyline } from '../network/graph';
import type { EscapeRoute, Project, SafetyArea, SafetyObject, Vec2 } from '../types';

/** Geometry of safety objects: areas, route bands, anchors, moving and hit testing. */

const factory = new GeometryFactory();

/** The part of a JSTS geometry used here (the bundled typings miss most of these methods). */
export interface Areal {
  getArea(): number;
  getEnvelopeInternal(): { getMinX(): number; getMinY(): number; getMaxX(): number; getMaxY(): number };
  getNumGeometries(): number;
  getGeometryN(i: number): Areal;
  getCoordinates(): { x: number; y: number }[];
  getExteriorRing?(): Areal;
}

const areal = (g: unknown) => g as Areal;

/** Area (m²) shared by a footprint and a route band or area. */
export function overlapArea(footprint: Polygon, g: Areal): number {
  const a = areal(footprint);
  const ea = a.getEnvelopeInternal();
  const eb = g.getEnvelopeInternal();
  if (ea.getMaxX() < eb.getMinX() || eb.getMaxX() < ea.getMinX() || ea.getMaxY() < eb.getMinY() || eb.getMaxY() < ea.getMinY()) return 0;
  return areal(OverlayOp.intersection(footprint, g as never)).getArea();
}

/** Area of a simple polygon in m² (shoelace formula). */
export function polygonArea(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[(i + 1) % points.length]!;
    sum += x0 * y1 - x1 * y0;
  }
  return Math.abs(sum) / 2;
}

/** Centre of gravity of a polygon; falls back to the mean of its points if it has no area. */
export function polygonCentroid(points: readonly Vec2[]): Vec2 {
  let a = 0;
  let cx = 0;
  let cy = 0;
  const [ox, oy] = points[0] ?? [0, 0];
  for (let i = 0; i < points.length; i++) {
    const x0 = points[i]![0] - ox;
    const y0 = points[i]![1] - oy;
    const x1 = points[(i + 1) % points.length]![0] - ox;
    const y1 = points[(i + 1) % points.length]![1] - oy;
    const c = x0 * y1 - x1 * y0;
    a += c;
    cx += (x0 + x1) * c;
    cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-9) {
    const n = points.length || 1;
    return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
  }
  return [ox + cx / (3 * a), oy + cy / (3 * a)];
}

export function pointInPolygon(p: Vec2, points: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Intersection point of segments ab and cd, or null. */
export function segmentIntersection(a: Vec2, b: Vec2, c: Vec2, d: Vec2): Vec2 | null {
  const r: Vec2 = [b[0] - a[0], b[1] - a[1]];
  const s: Vec2 = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + t * r[0], a[1] + t * r[1]];
}

/** All points where two polylines cross. */
export function polylineCrossings(p: readonly Vec2[], q: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  const [px0, py0, px1, py1] = bbox(p);
  const [qx0, qy0, qx1, qy1] = bbox(q);
  if (px1 < qx0 || qx1 < px0 || py1 < qy0 || qy1 < py0) return out;
  for (let i = 1; i < p.length; i++) {
    for (let j = 1; j < q.length; j++) {
      const x = segmentIntersection(p[i - 1]!, p[i]!, q[j - 1]!, q[j]!);
      if (x && !out.some((o) => distance(o, x) < 1e-6)) out.push(x);
    }
  }
  return out;
}

const coords = (points: readonly Vec2[]) => points.map(([x, y]) => new Coordinate(x, y));

const bandCache = new WeakMap<EscapeRoute, Areal>();

/** The escape route as a band of its width: flat ends, mitred corners (JSTS buffer). */
export function routeBandGeometry(route: EscapeRoute): Areal {
  const hit = bandCache.get(route);
  if (hit) return hit;
  const params = new BufferParameters(4, BufferParameters.CAP_FLAT, BufferParameters.JOIN_MITRE, 3);
  const line = route.points.length > 1 ? factory.createLineString(coords(route.points)) : factory.createPoint(coords(route.points)[0] ?? new Coordinate(0, 0));
  const band = areal(BufferOp.bufferOp(line, Math.max(route.width, 0.01) / 2, params));
  bandCache.set(route, band);
  return band;
}

/** Outer rings of the route band, for drawing. */
export function routeBand(route: EscapeRoute): Vec2[][] {
  const g = routeBandGeometry(route);
  const rings: Vec2[][] = [];
  for (let i = 0; i < g.getNumGeometries(); i++) {
    const ring = g.getGeometryN(i).getExteriorRing?.();
    if (ring) rings.push(ring.getCoordinates().map((c): Vec2 => [c.x, c.y]));
  }
  return rings;
}

const areaCache = new WeakMap<SafetyArea, Areal>();

/** The area as a valid JSTS polygon (self-intersecting outlines are repaired with a zero buffer). */
export function areaGeometry(area: SafetyArea): Areal {
  const hit = areaCache.get(area);
  if (hit) return hit;
  let g: Areal;
  if (area.points.length < 3) g = areal(factory.createPolygon());
  else {
    const ring = coords(area.points);
    ring.push(ring[0]!);
    g = areal(factory.createPolygon(factory.createLinearRing(ring)));
    if (!IsValidOp.isValid(g as never)) g = areal(BufferOp.bufferOp(g, 0));
  }
  areaCache.set(area, g);
  return g;
}

/** Every point of an object, for extents and fitting the view. */
export function safetyPoints(o: SafetyObject): Vec2[] {
  switch (o.type) {
    case 'area':
    case 'route':
      return o.points;
    case 'dimension':
      return [o.from, o.to];
    default:
      return [o.position];
  }
}

/** Where the name or symbol of an object goes and what box selection tests. */
export function safetyAnchor(o: SafetyObject): Vec2 {
  switch (o.type) {
    case 'area':
      return polygonCentroid(o.points);
    case 'route':
      return pointAlong(o.points, polylineLength(o.points) / 2).point;
    case 'dimension':
      return [(o.from[0] + o.to[0]) / 2, (o.from[1] + o.to[1]) / 2];
    default:
      return o.position;
  }
}

/** Point and direction at `at` metres along a polyline. */
export function pointAlong(points: readonly Vec2[], at: number): { point: Vec2; angle: number } {
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = distance(a, b);
    if (walked + len >= at || i === points.length - 1) {
      const t = len > 0 ? Math.min(1, Math.max(0, (at - walked) / len)) : 0;
      return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    walked += len;
  }
  return { point: points[0] ?? [0, 0], angle: 0 };
}

/** A copy of the object shifted by `offset`. */
export function translateSafety<T extends SafetyObject>(o: T, offset: Vec2): T {
  const move = (p: Vec2) => add(p, offset);
  switch (o.type) {
    case 'area':
    case 'route':
      return { ...o, points: o.points.map(move) };
    case 'dimension':
      return { ...o, from: move(o.from), to: move(o.to) };
    default:
      return { ...o, position: move((o as { position: Vec2 }).position) };
  }
}

/** A copy turned by `angle` around `pivot`; exits and labels also turn their direction. */
export function rotateSafety<T extends SafetyObject>(o: T, pivot: Vec2, angle: number): T {
  const turn = (p: Vec2) => rotateAround(p, pivot, angle);
  switch (o.type) {
    case 'area':
    case 'route':
      return { ...o, points: o.points.map(turn) };
    case 'dimension':
      return { ...o, from: turn(o.from), to: turn(o.to) };
    case 'exit':
      return { ...o, position: turn(o.position), direction: o.direction + angle };
    case 'label':
      return { ...o, position: turn(o.position), rotation: o.rotation + angle };
    default:
      return { ...o, position: turn((o as { position: Vec2 }).position) };
  }
}

/** Points that can be dragged one by one: area and route corners, dimension ends. */
export function safetyVertices(o: SafetyObject): Vec2[] {
  if (o.type === 'area' || o.type === 'route') return o.points;
  if (o.type === 'dimension') return [o.from, o.to];
  return [];
}

/** Midpoints of the edges where a new corner can be pulled out, with the index it gets. */
export function safetyMidpoints(o: SafetyObject): { at: Vec2; index: number }[] {
  if (o.type !== 'area' && o.type !== 'route') return [];
  const pts = o.points;
  const n = o.type === 'area' ? pts.length : pts.length - 1;
  const out: { at: Vec2; index: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    out.push({ at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], index: i + 1 });
  }
  return out;
}

/** The object with new vertices (as returned by `safetyVertices`). */
export function withVertices<T extends SafetyObject>(o: T, vertices: Vec2[]): T {
  if (o.type === 'area' || o.type === 'route') return { ...o, points: vertices };
  if (o.type === 'dimension') return { ...o, from: vertices[0] ?? o.from, to: vertices[1] ?? o.to };
  return o;
}

/** Distance from a point to the outline of a closed polygon. */
function ringDistance(points: readonly Vec2[], at: Vec2): number {
  return points.length < 2 ? Infinity : projectOnPolyline([...points, points[0]!], at).dist;
}

/**
 * The safety object under a point. Point objects (exits, signs, labels) win over lines (routes,
 * dimensions) and areas. Areas are hit on their outline or their name only, so the map can still
 * be panned and the tents inside them selected.
 */
export function hitSafety(project: Project, at: Vec2, resolution: number): string | null {
  const r = SAFETY.hitPx * resolution;
  let best: { id: string; d: number } | null = null;
  const take = (id: string, d: number, limit: number) => {
    if (d <= limit && (!best || d < best.d)) best = { id, d };
  };
  for (const o of project.safety) {
    if (o.type === 'exit' || o.type === 'symbol' || o.type === 'label') take(o.id, distance(o.position, at), r);
  }
  if (best) return (best as { id: string }).id;
  for (const o of project.safety) {
    if (o.type === 'route' && o.points.length > 1) take(o.id, projectOnPolyline(o.points, at).dist, Math.max(r * 0.6, o.width / 2));
    else if (o.type === 'dimension') take(o.id, projectOnPolyline([o.from, o.to], at).dist, r * 0.6);
    else if (o.type === 'area' && o.points.length >= 3) {
      take(o.id, ringDistance(o.points, at), r * 0.6);
      take(o.id, distance(polygonCentroid(o.points), at), r * 1.5);
    }
  }
  return best ? (best as { id: string }).id : null;
}
