import { create } from 'zustand';

/** Categories of the rail; each opens its library panel on the left. */
export const LIBRARY_TABS = [
  { id: 'footprints', title: 'Zelte & Stellplätze', caption: 'Zelte' },
  { id: 'stages', title: 'Bühnen', caption: 'Bühnen' },
  { id: 'specials', title: 'Sonderbauten', caption: 'Bauten' },
  { id: 'fence', title: 'Zaun', caption: 'Zaun' },
  { id: 'power', title: 'Strom', caption: 'Strom' },
  { id: 'water', title: 'Wasser', caption: 'Wasser' },
  { id: 'safety', title: 'Sicherheit', caption: 'Sicherheit' },
  { id: 'plans', title: 'Genehmigungspläne', caption: 'Pläne' },
  { id: 'settings', title: 'Einstellungen', caption: 'Setup' },
] as const;

export type LibraryTab = (typeof LIBRARY_TABS)[number]['id'];

interface LibraryState {
  tab: LibraryTab;
  /** Narrow screens: the library is an overlay that the rail opens and closes. */
  open: boolean;
  setTab: (tab: LibraryTab) => void;
  setOpen: (open: boolean) => void;
}

export const useLibrary = create<LibraryState>()((set) => ({
  tab: 'footprints',
  open: false,
  setTab: (tab) => set({ tab }),
  setOpen: (open) => set({ open }),
}));

/** Icon size and stroke for Lucide icons (DESIGN.md: 16 px inline, 20 px in the rail, stroke 1.8). */
export const ICON = { size: 16, strokeWidth: 1.8, 'aria-hidden': true } as const;
export const RAIL_ICON = { size: 20, strokeWidth: 1.8, 'aria-hidden': true } as const;
