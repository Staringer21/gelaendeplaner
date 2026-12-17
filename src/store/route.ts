import { create } from 'zustand';

/**
 * Which view is open: the map, the editor of one stand (`#/stand/<id>`) or the reports
 * (`#/auswertungen`).
 */
interface Route {
  standId: string | null;
  reports: boolean;
}

const parse = (hash: string): Route => {
  const m = /^#\/stand\/([^/?#]+)$/.exec(hash);
  return { standId: m ? decodeURIComponent(m[1]!) : null, reports: hash === '#/auswertungen' };
};

export const useRoute = create<Route>(() => parse(typeof location === 'undefined' ? '' : location.hash));

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => useRoute.setState(parse(location.hash)));
}

/** Opens the stand editor; the browser's back button returns to the map. */
export function openStandEditor(standId: string): void {
  location.hash = `#/stand/${encodeURIComponent(standId)}`;
}

/** Opens the reports ("Auswertungen"). */
export function openReports(): void {
  location.hash = '#/auswertungen';
}

/** Back to the map (also when a view was opened by link). */
export function closeStandEditor(): void {
  history.replaceState(null, '', location.pathname + location.search);
  useRoute.setState({ standId: null, reports: false });
}

export const closeReports = closeStandEditor;
