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

/** Default project settings. */
export const DEFAULTS = {
  fenceElementLength: 3.5,
  itemMinZoomResolution: 0.05,
  /** Placeholder start view: Stuttgart, Schlossplatz (EPSG:25832). */
  homeView: { center: [513224, 5402838] as [number, number], resolution: 1 },
} as const;

/** Snap radius in metres at a given map resolution (m/px). */
export function snapRadiusMetres(resolution: number): number {
  return TOLERANCES.snapRadiusPx * resolution;
}
