import type Polygon from 'jsts/org/locationtech/jts/geom/Polygon.js';
import { shapePolygon, type Shape } from '../footprints/shapes';
import { unionPolygons } from '../geometry/polygons';
import type { Vec2 } from '../types';

/** Rings of one polygon: exterior first, then holes. */
export type Rings = Vec2[][];

const ringCoords = (ring: { getCoordinates(): { x: number; y: number }[] }): Vec2[] =>
  ring.getCoordinates().map((c) => [c.x, c.y]);

function polygonRings(p: Polygon): Rings {
  const rings: Rings = [ringCoords(p.getExteriorRing())];
  for (let i = 0; i < p.getNumInteriorRing(); i++) rings.push(ringCoords(p.getInteriorRingN(i)));
  return rings;
}

/** Outline of a stand: the union of its tents, as one or more polygons. */
export function unionOutline(shapes: Shape[]): Rings[] {
  if (shapes.length === 0) return [];
  const union = unionPolygons(shapes.map(shapePolygon));
  const out: Rings[] = [];
  for (let i = 0; i < union.getNumGeometries(); i++) {
    const g = union.getGeometryN(i);
    if ((g as unknown as { getGeometryType(): string }).getGeometryType() === 'Polygon') {
      out.push(polygonRings(g as unknown as Polygon));
    }
  }
  return out;
}
