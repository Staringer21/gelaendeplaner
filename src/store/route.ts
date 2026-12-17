import { create } from 'zustand';

/** Which view is open: the map or the editor of one stand (`#/stand/<id>`). */
interface Route {
  standId: string | null;
}

const parse = (hash: string): Route => {
  const m = /^#\/stand\/([^/?#]+)$/.exec(hash);
  return { standId: m ? decodeURIComponent(m[1]!) : null };
};

export const useRoute = create<Route>(() => parse(typeof location === 'undefined' ? '' : location.hash));

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => useRoute.setState(parse(location.hash)));
}

/** Opens the stand editor; the browser's back button returns to the map. */
export function openStandEditor(standId: string): void {
  location.hash = `#/stand/${encodeURIComponent(standId)}`;
}

/** Back to the map (also when the editor was opened by link). */
export function closeStandEditor(): void {
  history.replaceState(null, '', location.pathname + location.search);
  useRoute.setState({ standId: null });
}
