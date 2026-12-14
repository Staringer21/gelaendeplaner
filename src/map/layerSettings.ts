import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { BaseLayerId, OverlayId } from './layers';

/** Layer switcher state. A per-browser preference, not part of the project document. */
export interface LayerSettings {
  base: BaseLayerId;
  overlays: Record<OverlayId, boolean>;
  setBase: (base: BaseLayerId) => void;
  toggleOverlay: (id: OverlayId) => void;
}

export const useLayerSettings = create<LayerSettings>()(
  persist(
    (set) => ({
      base: 'aerial',
      overlays: { stands: true, items: true, power: true, water: true, fences: true, labels: true },
      setBase: (base) => set({ base }),
      toggleOverlay: (id) => set((s) => ({ overlays: { ...s.overlays, [id]: !s.overlays[id] } })),
    }),
    { name: 'gelaendeplaner.layers', version: 1 },
  ),
);
