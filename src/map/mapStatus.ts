import { create } from 'zustand';
import type { Vec2 } from '../domain/types';

/** Live map readouts for the status bar. */
export interface MapStatus {
  /** Pointer position in EPSG:25832, null when the pointer is outside the map. */
  pointer: Vec2 | null;
  /** Current resolution in m/px. */
  resolution: number;
}

export const useMapStatus = create<MapStatus>()(() => ({ pointer: null, resolution: 1 }));

/** OGC standard rendering pixel size (0.28 mm), used for scale denominators. */
export const OGC_PIXEL_SIZE_M = 0.00028;

export const scaleDenominator = (resolution: number) => resolution / OGC_PIXEL_SIZE_M;
