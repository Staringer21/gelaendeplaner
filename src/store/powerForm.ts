import { create } from 'zustand';
import type { CeeRating } from '../domain/types';

/** Raw inputs of the "Strom" panel; kept outside the component so they survive tab switches. */
export interface PowerForm {
  src32: string;
  src16: string;
  distIn: CeeRating;
  dist32: string;
  dist16: string;
  name: string;
  demand: string;
  plug: CeeRating;
}

export const usePowerForm = create<PowerForm & { update: (patch: Partial<PowerForm>) => void }>((set) => ({
  src32: '2',
  src16: '4',
  distIn: 32,
  dist32: '0',
  dist16: '3',
  name: '',
  demand: '',
  plug: 16,
  update: (patch) => set(patch),
}));
