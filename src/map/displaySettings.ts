import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Map contents that only appear when zoomed in far enough. */
export type ScaleSetting = 'items' | 'fenceTicks' | 'labels' | 'cableLabels';

/** Default thresholds: the content shows at or below this resolution (m/px). */
export const SCALE_DEFAULTS: Record<ScaleSetting, number> = {
  items: 0.05,
  fenceTicks: 0.1,
  labels: 0.5,
  cableLabels: 0.2,
};

/** Display thresholds: a per-device preference, not part of the project document. */
export interface DisplaySettings {
  scales: Record<ScaleSetting, number>;
  setScale: (key: ScaleSetting, resolution: number) => void;
  reset: () => void;
}

export const useDisplaySettings = create<DisplaySettings>()(
  persist(
    (set) => ({
      scales: { ...SCALE_DEFAULTS },
      setScale: (key, resolution) => set((s) => ({ scales: { ...s.scales, [key]: resolution } })),
      reset: () => set({ scales: { ...SCALE_DEFAULTS } }),
    }),
    {
      name: 'gelaendeplaner.display',
      version: 1,
      merge: (persisted, current) => {
        const p = persisted as Partial<DisplaySettings> | undefined;
        return { ...current, scales: { ...SCALE_DEFAULTS, ...p?.scales } };
      },
    },
  ),
);

/** True when content of this kind is visible at the given resolution. */
export function visibleAt(key: ScaleSetting, resolution: number): boolean {
  return resolution <= useDisplaySettings.getState().scales[key] + 1e-9;
}
