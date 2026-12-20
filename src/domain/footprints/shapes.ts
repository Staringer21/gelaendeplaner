import RBush from 'rbush';
import type Polygon from 'jsts/org/locationtech/jts/geom/Polygon.js';
import { footprintSize } from '../catalog/footprints';
import { localToWorld, rectCorners } from '../geometry/rect';
import { toPolygon } from '../geometry/polygons';
import { bbox } from '../geometry/vec';
import type { Footprint, Placement, Project, Vec2 } from '../types';
import { insideRing, ringArea } from '../zones/zones';

/** Derived geometry of one footprint. Never stored. */
export interface Shape {
  id: string;
  placement: Placement;
  width: number;
  depth: number;
  corners: Vec2[];
  bbox: [number, number, number, number];
  /** Zones: the polygon in local metres; `corners` then follow it instead of the rectangle. */
  outline?: Vec2[];
}

export function makeShape(id: string, placement: Placement, width: number, depth: number, outline?: readonly Vec2[]): Shape {
  // Copy the placement (and outline) so a shape never holds on to an immer draft.
  const p: Placement = { center: [placement.center[0], placement.center[1]], rotation: placement.rotation };
  if (outline && outline.length >= 3) {
    const local = outline.map((v): Vec2 => [v[0], v[1]]);
    const corners = local.map((v) => localToWorld(p, v));
    return { id, placement: p, width, depth, corners, bbox: bbox(corners), outline: local };
  }
  const corners = rectCorners(p, width, depth);
  return { id, placement: p, width, depth, corners, bbox: bbox(corners) };
}

export function footprintShape(project: Project, fp: Footprint, placement: Placement = fp.placement): Shape {
  const { width, depth } = footprintSize(project, fp);
  return makeShape(fp.id, placement, width, depth, fp.outline);
}

/** Area in m²: the zone polygon, else the rectangle. */
export const shapeArea = (s: Shape) => (s.outline ? ringArea(s.outline) : s.width * s.depth);

const polygonCache = new WeakMap<Shape, Polygon>();

/** JSTS polygon of a shape, cached per shape object. */
export function shapePolygon(shape: Shape): Polygon {
  let p = polygonCache.get(shape);
  if (!p) {
    p = toPolygon(shape.corners);
    polygonCache.set(shape, p);
  }
  return p;
}

interface IndexItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  shape: Shape;
}

/** Spatial index over shapes for candidate searches. */
export class ShapeIndex {
  private readonly tree = new RBush<IndexItem>();
  readonly byId = new Map<string, Shape>();

  constructor(shapes: Iterable<Shape>) {
    const items: IndexItem[] = [];
    for (const shape of shapes) {
      const [minX, minY, maxX, maxY] = shape.bbox;
      items.push({ minX, minY, maxX, maxY, shape });
      this.byId.set(shape.id, shape);
    }
    this.tree.load(items);
  }

  /** Shapes whose bounding box comes within `margin` metres of `box`. */
  search(box: readonly [number, number, number, number], margin = 0): Shape[] {
    return this.tree
      .search({ minX: box[0] - margin, minY: box[1] - margin, maxX: box[2] + margin, maxY: box[3] + margin })
      .map((i) => i.shape);
  }

  all(): Shape[] {
    return [...this.byId.values()];
  }
}

const indexCache = new WeakMap<Footprint[], { catalog: unknown; index: ShapeIndex }>();

/**
 * Index over all footprints of a project. Cached per footprint array, which immer keeps stable
 * as long as no footprint changes. Catalog changes alter sizes, so the catalog array is checked too.
 */
export function projectShapeIndex(project: Project): ShapeIndex {
  const hit = indexCache.get(project.footprints);
  if (hit && hit.catalog === project.catalogs.footprints) return hit.index;
  const index = new ShapeIndex(project.footprints.map((fp) => footprintShape(project, fp)));
  indexCache.set(project.footprints, { catalog: project.catalogs.footprints, index });
  return index;
}

/** Point-in-shape test: convex rectangle (corners counter-clockwise), or the zone polygon. */
export function containsPoint(shape: Shape, p: Vec2): boolean {
  if (shape.outline) return insideRing(shape.corners, p);
  const c = shape.corners;
  for (let i = 0; i < c.length; i++) {
    const a = c[i]!;
    const b = c[(i + 1) % c.length]!;
    if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < -1e-9) return false;
  }
  return true;
}

/** Footprints under a point, topmost (latest placed) first. */
export function hitFootprints(project: Project, p: Vec2): string[] {
  const order = new Map(project.footprints.map((f, i) => [f.id, i]));
  return projectShapeIndex(project)
    .search([p[0], p[1], p[0], p[1]])
    .filter((s) => containsPoint(s, p))
    .sort((a, b) => order.get(b.id)! - order.get(a.id)!)
    .map((s) => s.id);
}
