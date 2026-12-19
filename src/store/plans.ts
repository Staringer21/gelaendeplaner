import { create } from 'zustand';
import type { PlanSheet, Project, Vec2 } from '../domain/types';

/** UI state of the permit plans: which sheet is open, and a frame being dragged on the map. */
interface PlansState {
  activeId: string | null;
  /** Live centre while the map frame is dragged; committed on release. */
  drag: { id: string; center: Vec2 } | null;
  setActive: (id: string | null) => void;
  setDrag: (drag: { id: string; center: Vec2 } | null) => void;
}

export const usePlans = create<PlansState>()((set) => ({
  activeId: null,
  drag: null,
  setActive: (activeId) => set({ activeId }),
  setDrag: (drag) => set({ drag }),
}));

/** The open sheet: the chosen one, else the first of the project. */
export function activeSheet(project: Project | null, activeId: string | null): PlanSheet | undefined {
  const sheets = project?.permit.sheets ?? [];
  return sheets.find((s) => s.id === activeId) ?? sheets[0];
}
