import { TOLERANCES } from '../config';
import { overlaps, polygonDistance } from '../geometry/polygons';
import { add, angleDiffMod90, bbox, degToRad, isRightAngled, rotate, rotateAround } from '../geometry/vec';
import { makeShape, shapePolygon, type Shape, type ShapeIndex } from '../footprints/shapes';
import type { Placement, Vec2 } from '../types';

/**
 * Snapping of moved rectangles to their neighbours (PLAN.md, "Fang-Algorithmus"):
 * 1. candidates within the snap radius, 2. angle snap (< 8° modulo 90°),
 * 3. edge snap (own edge flush against an opposite edge), 4. along-edge snap (corner or middle),
 * 5. the smallest edge offset without a new overlap wins.
 */

export interface SnapRequest {
  /** Rectangles at their raw (pointer-driven) position. All share one rotation modulo 90°. */
  moving: Shape[];
  /** Index over all project shapes; the moving ids are ignored. */
  index: ShapeIndex;
  /** Snap radius in metres (12 px at the current resolution). */
  radius: number;
  /** Angle snap is only done for a single moving rectangle. */
  allowRotation?: boolean;
}

export interface SnapResult {
  /** Rotation applied around `pivot` before the offset (radians, 0 if none). */
  rotationDelta: number;
  pivot: Vec2;
  /** Translation in metres. */
  offset: Vec2;
  /** Snap lines in world coordinates for highlighting. */
  lines: [Vec2, Vec2][];
  /** Shapes after snapping. */
  shapes: Shape[];
  /** True if any snap was applied. */
  snapped: boolean;
}

type Axis = 0 | 1;
type Interval = [number, number];

interface AxisOption {
  axis: Axis;
  shift: number;
  kind: 'contact' | 'align';
  /** Coordinate on `axis` of the snap line (local frame). */
  at: number;
  /** Interval of the candidate on the other axis, for drawing the line. */
  candidateSpan: Interval;
}

const PARALLEL_EPS = 1e-4;

/** Moves shapes by `offset` after rotating them by `delta` around `pivot`. */
export function transformShapes(shapes: Shape[], pivot: Vec2, delta: number, offset: Vec2): Shape[] {
  return shapes.map((s) => {
    const p: Placement = {
      center: add(rotateAround(s.placement.center, pivot, delta), offset),
      rotation: s.placement.rotation + delta,
    };
    return makeShape(s.id, p, s.width, s.depth, s.outline);
  });
}

function groupBox(shapes: Shape[]) {
  return bbox(shapes.flatMap((s) => s.corners));
}

/**
 * Rotation delta that aligns a single rectangle with its nearest neighbour within the radius,
 * if the angle deviates by less than the angle-snap tolerance (and is not already aligned).
 */
export function snapRotationDelta(shape: Shape, neighbours: Shape[], radius: number): number {
  const limit = degToRad(TOLERANCES.angleSnapDeg);
  let best: { dist: number; delta: number } | undefined;
  for (const n of neighbours) {
    const delta = angleDiffMod90(n.placement.rotation, shape.placement.rotation);
    if (Math.abs(delta) >= limit) continue;
    const dist = polygonDistance(shapePolygon(shape), shapePolygon(n));
    if (dist > radius) continue;
    if (!best || dist < best.dist - 1e-9 || (Math.abs(dist - best.dist) <= 1e-9 && Math.abs(delta) < Math.abs(best.delta))) {
      best = { dist, delta };
    }
  }
  return best && Math.abs(best.delta) > 1e-12 ? best.delta : 0;
}

/** Intervals of a shape's extent in the frame rotated by `theta`. */
function localExtent(shape: Shape, theta: number): [Interval, Interval] {
  const pts = shape.corners.map((c) => rotate(c, -theta));
  const [x0, y0, x1, y1] = bbox(pts);
  return [
    [x0, x1],
    [y0, y1],
  ];
}

function axisOptions(moving: [Interval, Interval], cand: [Interval, Interval], radius: number): AxisOption[] {
  const out: AxisOption[] = [];
  const tol = TOLERANCES.touchDistance;
  for (const axis of [0, 1] as const) {
    const other = (1 - axis) as Axis;
    const [m0, m1] = moving[axis];
    const [c0, c1] = cand[axis];
    const [n0, n1] = moving[other];
    const [d0, d1] = cand[other];
    const overlapOther = Math.min(n1, d1) - Math.max(n0, d0);
    const gapOther = Math.max(d0 - n1, n0 - d1);
    const candidateSpan: Interval = [d0, d1];

    // Edge snap: the rectangles lie side by side along `axis` and share an edge.
    if (overlapOther > tol) {
      for (const [shift, at] of [
        [c0 - m1, c0],
        [c1 - m0, c1],
      ] as const) {
        if (Math.abs(shift) <= radius) out.push({ axis, shift, kind: 'contact', at, candidateSpan });
      }
    }
    // Along-edge snap: the rectangles lie next to each other along the other axis; align corners or middles.
    if (gapOther >= -tol && gapOther <= radius) {
      for (const [shift, at] of [
        [c0 - m0, c0],
        [c1 - m1, c1],
        [(c0 + c1) / 2 - (m0 + m1) / 2, (c0 + c1) / 2],
      ] as const) {
        if (Math.abs(shift) <= radius) out.push({ axis, shift, kind: 'align', at, candidateSpan });
      }
    }
  }
  return out;
}

export function snapShapes({ moving, index, radius, allowRotation = false }: SnapRequest): SnapResult {
  const ids = new Set(moving.map((s) => s.id));
  const pivot = moving.length === 1 ? moving[0]!.placement.center : centroidOf(moving);
  const neighbours = index.search(groupBox(moving), radius).filter((s) => !ids.has(s.id));
  const unsnapped: SnapResult = { rotationDelta: 0, pivot, offset: [0, 0], lines: [], shapes: moving, snapped: false };
  if (neighbours.length === 0 || moving.length === 0) return unsnapped;

  // 2. Angle snap.
  const rotationDelta = allowRotation && moving.length === 1 ? snapRotationDelta(moving[0]!, neighbours, radius) : 0;
  const rotated = rotationDelta ? transformShapes(moving, pivot, rotationDelta, [0, 0]) : moving;
  const theta = rotated[0]!.placement.rotation;

  // 3./4. Edge and along-edge options per axis, in the frame of the moving rectangles.
  const parallel = neighbours.filter((n) => isRightAngled(n.placement.rotation, theta, PARALLEL_EPS));
  const movingExt = rotated.filter((m) => isRightAngled(m.placement.rotation, theta, PARALLEL_EPS)).map((m) => localExtent(m, theta));
  const candidateExt = parallel.map((c) => localExtent(c, theta));
  const optionsFor = (ext: [Interval, Interval][]) =>
    candidateExt.flatMap((cExt) => ext.flatMap((mExt) => axisOptions(mExt, cExt, radius)));
  const shiftExt = (ext: [Interval, Interval][], axis: Axis, d: number) =>
    ext.map((e) => {
      const copy: [Interval, Interval] = [[...e[0]], [...e[1]]];
      copy[axis] = [e[axis][0] + d, e[axis][1] + d];
      return copy;
    });

  const primaries = optionsFor(movingExt)
    .filter((o) => o.kind === 'contact')
    .sort((a, b) => Math.abs(a.shift) - Math.abs(b.shift));
  const collides = (shapes: Shape[]) =>
    shapes.some((s) =>
      index
        .search(s.bbox)
        .some((n) => !ids.has(n.id) && overlaps(shapePolygon(s), shapePolygon(n))),
    );

  // 5. Nearest edge first; along that edge take the nearest corner/middle alignment that stays free.
  for (const primary of primaries) {
    // Along-edge options are judged after the edge snap, so a slight overlap does not hide them.
    const secondaries = optionsFor(shiftExt(movingExt, primary.axis, primary.shift))
      .filter((o) => o.axis !== primary.axis)
      .sort((a, b) => Math.abs(a.shift) - Math.abs(b.shift));
    for (const secondary of [...secondaries, undefined]) {
      const local: Vec2 = [0, 0];
      local[primary.axis] = primary.shift;
      if (secondary) local[secondary.axis] = secondary.shift;
      const offset = rotate(local, theta);
      const shapes = transformShapes(rotated, pivot, 0, offset);
      if (collides(shapes)) continue;
      const lines = [primary, secondary]
        .filter((o): o is AxisOption => !!o)
        .map((o) => snapLine(o, shapes, theta));
      return { rotationDelta, pivot, offset, lines, shapes, snapped: true };
    }
  }

  if (rotationDelta) return { ...unsnapped, rotationDelta, shapes: rotated, snapped: true };
  return unsnapped;
}

/** Line along which a snap happened, in world coordinates. */
function snapLine(o: AxisOption, shapes: Shape[], theta: number): [Vec2, Vec2] {
  const other = (1 - o.axis) as Axis;
  const ext = shapes.map((s) => localExtent(s, theta)[other]);
  let lo = Math.min(o.candidateSpan[0], ...ext.map((e) => e[0]));
  let hi = Math.max(o.candidateSpan[1], ...ext.map((e) => e[1]));
  if (o.kind === 'contact') {
    // The shared part of the edge only.
    lo = Math.max(o.candidateSpan[0], Math.min(...ext.map((e) => e[0])));
    hi = Math.min(o.candidateSpan[1], Math.max(...ext.map((e) => e[1])));
  }
  const a: Vec2 = o.axis === 0 ? [o.at, lo] : [lo, o.at];
  const b: Vec2 = o.axis === 0 ? [o.at, hi] : [hi, o.at];
  return [rotate(a, theta), rotate(b, theta)];
}

/** Area-weighted centroid of rectangles (their union, as long as they do not overlap). */
export function centroidOf(shapes: Shape[]): Vec2 {
  let area = 0;
  let x = 0;
  let y = 0;
  for (const s of shapes) {
    const a = s.width * s.depth;
    area += a;
    x += s.placement.center[0] * a;
    y += s.placement.center[1] * a;
  }
  return area > 0 ? [x / area, y / area] : [0, 0];
}
