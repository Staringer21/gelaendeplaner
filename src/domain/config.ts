/**
 * Central tolerances and defaults. Every rule that compares distances or angles reads from here.
 */
export const TOLERANCES = {
  /** Two outlines closer than this (metres) touch. */
  touchDistance: 0.02,
  /** Intersection area above this (m²) counts as an overlap conflict. */
  overlapArea: 0.01,
  /** Snap radius in screen pixels; converted to metres with the current resolution. */
  snapRadiusPx: 12,
  /** Rotations closer than this (degrees, modulo 90) snap to the neighbour's angle. */
  angleSnapDeg: 8,
} as const;

/**
 * Play between two fence elements at a shared foot (metres). Elements are plugged into each other,
 * so a run of n elements is exactly n · 3.50 m long (changed from 0.05 m after stage 12).
 */
export const FENCE_JOINT_PLAY = 0;

/** Power network (stage 5). */
export const NETWORK = {
  /** Mains voltage between phases (CEE 400 V, three-phase, cos φ = 1). */
  voltage: 400,
  /** Utilisation shown yellow from here, red above 1. */
  warnUtilization: 0.8,
  /** Cable lengths are rounded up to this step (metres). */
  lengthStep: 0.5,
  /** Hit radius for nodes and cables in screen pixels. */
  hitPx: 8,
} as const;

/** Default project settings. */
/** Stand editor (stage 7). */
export const ITEMS = {
  /** Grid the items snap to when no wall or item edge is near (metres). */
  grid: 0.1,
  /** Overlaps smaller than this (m²) are ignored (touching items). */
  overlapArea: 0.0005,
  /** Items may stick out of the tents by this much without a warning (metres). */
  outsideTolerance: 0.02,
} as const;

export const DEFAULTS = {
  fenceElementLength: 3.5,
  /** Placeholder start view: Stuttgart, Schlossplatz (EPSG:25832). */
  homeView: { center: [513224, 5402838] as [number, number], resolution: 1 },
} as const;

/** Permit plans (stage 11, docs/Genehmigungsplan.md). */
export const PERMIT = {
  /** Scale denominators the office asks for: Belegungsplan at least 1:200, Außenanlagenplan 1:500. */
  scales: { belegung: 200, aussen: 500 },
  /** Offered in the scale list; any other value can be typed in. */
  scalePresets: [100, 200, 250, 500, 1000],
  /** Margin around the plan content when a sheet is fitted to it (metres). */
  frameMargin: 5,
  /** Default height of the construction fence (metres), shown in the legend. */
  fenceHeight: 2,
  /** Items (tables, benches) are drawn up to this scale denominator; coarser plans skip them. */
  itemMaxScale: 250,
  /** Resolution of the cadastre background in the PDF (dots per inch). */
  basemapDpi: 150,
} as const;

/**
 * Safety objects and the width proof (stage 12). Rescue widths after VStättVO § 7 for outdoor
 * events: 1.20 m per 600 persons, at least 1.20 m, counted in steps of 0.60 m.
 */
export const SAFETY = {
  /** Smallest clear width of an exit or escape route (metres). */
  minWidth: 1.2,
  /** Widths count in steps of this size; a width between two steps counts with the lower one. */
  widthStep: 0.6,
  /** Persons per step of 0.60 m (outdoors: 600 persons per 1.20 m). */
  personsPerStep: 300,
  /** Every area with visitors needs at least this many exits. */
  minExits: 2,
  /** Default width of a new exit corridor (metres). */
  defaultRouteWidth: 3,
  /** The arrow at the end of an exit corridor turns in steps of 45°. */
  arrowStepDeg: 45,
  /** Length of the corridor an old point exit becomes when migrated to schema 8 (metres). */
  migratedCorridor: 3,
  /** A fireplace or gas bottles need an extinguisher this close (metres). */
  extinguisherRadius: 10,
  /** A cable bridge this close to where a cable crosses an escape route covers the crossing (metres). */
  cableBridgeRadius: 3,
  /** A fence exit counts for a corridor crossing the fence up to this far beyond its opening (metres). */
  exitOnFence: 0.5,
  /** Hit radius of point symbols in screen pixels. */
  hitPx: 12,
} as const;

/** Snap radius in metres at a given map resolution (m/px). */
export function snapRadiusMetres(resolution: number): number {
  return TOLERANCES.snapRadiusPx * resolution;
}
