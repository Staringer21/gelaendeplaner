import Coordinate from 'jsts/org/locationtech/jts/geom/Coordinate.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import type Polygon from 'jsts/org/locationtech/jts/geom/Polygon.js';
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js';
import { TOLERANCES } from '../config';
import type { Vec2 } from '../types';

/** Planar polygon operations (JSTS) on rings given as corner lists in metres. */

const factory = new GeometryFactory();

export function toPolygon(corners: readonly Vec2[]): Polygon {
  const coords = corners.map(([x, y]) => new Coordinate(x, y));
  coords.push(new Coordinate(corners[0]![0], corners[0]![1]));
  return factory.createPolygon(factory.createLinearRing(coords));
}

/** Shortest distance between two polygons (0 if they touch or overlap). */
export function polygonDistance(a: Polygon, b: Polygon): number {
  return DistanceOp.distance(a, b);
}

/** Area of the intersection of two polygons in m². */
export function intersectionArea(a: Polygon, b: Polygon): number {
  if (!a.getEnvelopeInternal().intersects(b.getEnvelopeInternal())) return 0;
  return OverlayOp.intersection(a, b).getArea();
}

/** Outlines closer than the touch tolerance (2 cm) touch. */
export const touches = (a: Polygon, b: Polygon) => polygonDistance(a, b) <= TOLERANCES.touchDistance;

/** Intersection above the overlap tolerance (0.01 m²) is a conflict. */
export const overlaps = (a: Polygon, b: Polygon) => intersectionArea(a, b) > TOLERANCES.overlapArea;

/** Union of polygons; the result may be a Polygon or a MultiPolygon. */
export function unionPolygons(polygons: Polygon[]): Geometry {
  return UnaryUnionOp.union(factory.createMultiPolygon(polygons)) as Geometry;
}
