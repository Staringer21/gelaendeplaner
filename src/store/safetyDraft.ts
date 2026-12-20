import { create } from 'zustand';
import { SAFETY } from '../domain/config';
import type { PlanLabelSize } from '../domain/types';

/** Values of the "Sicherheit" panel that the safety tool reads when it creates an object. */
export interface SafetyDraftState {
  /** Width of a new exit corridor (metres). */
  routeWidth: number;
  labelText: string;
  labelSize: PlanLabelSize;
  set: (patch: Partial<Omit<SafetyDraftState, 'set'>>) => void;
}

export const useSafetyDraft = create<SafetyDraftState>()((set) => ({
  routeWidth: SAFETY.defaultRouteWidth,
  labelText: '',
  labelSize: 'street',
  set: (patch) => set(patch),
}));
