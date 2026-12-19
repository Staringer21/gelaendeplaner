import { Droplet, Fence, FileText, Settings, ShieldAlert, Tent, Theater, Warehouse, Zap, type LucideIcon } from 'lucide-react';
import { closeReports, closeStandEditor, useRoute } from '../store/route';
import { LIBRARY_TABS, RAIL_ICON, useLibrary, type LibraryTab } from './libraryStore';

const RAIL_ICONS: Record<LibraryTab, LucideIcon> = {
  footprints: Tent,
  stages: Theater,
  specials: Warehouse,
  fence: Fence,
  power: Zap,
  water: Droplet,
  safety: ShieldAlert,
  plans: FileText,
  settings: Settings,
};

/** Narrow screens show the library as an overlay (DESIGN.md, "Responsive"). */
const libraryIsOverlay = () => window.matchMedia('(max-width: 1023.98px)').matches;

/** Icon rail on the far left: one tab per category; "Setup" (settings) sits at the bottom. */
export function Rail() {
  const tab = useLibrary((s) => s.tab);
  const open = useLibrary((s) => s.open);
  const standId = useRoute((s) => s.standId);
  const reports = useRoute((s) => s.reports);
  const onMap = !standId && !reports;

  const pick = (id: LibraryTab) => {
    if (standId) closeStandEditor();
    if (reports) closeReports();
    const library = useLibrary.getState();
    if (libraryIsOverlay()) library.setOpen(!(library.open && library.tab === id));
    library.setTab(id);
  };

  const item = (t: (typeof LIBRARY_TABS)[number]) => {
    const Icon = RAIL_ICONS[t.id];
    const selected = onMap && tab === t.id;
    return (
      <button
        key={t.id}
        type="button"
        role="tab"
        aria-selected={selected}
        aria-controls={selected ? 'library-panel' : undefined}
        aria-label={t.caption === t.title || t.title.includes(t.caption) ? t.title : `${t.title} (${t.caption})`}
        title={t.title}
        className={`rail__item${selected ? ' is-active' : ''}${selected && open ? ' is-open' : ''}`}
        onClick={() => pick(t.id)}
      >
        <Icon {...RAIL_ICON} />
        <span className="rail__caption">{t.caption}</span>
      </button>
    );
  };

  return (
    <div className="rail">
      <div className="rail__logo" aria-hidden="true">
        G
      </div>
      <div className="rail__list" role="tablist" aria-orientation="vertical" aria-label="Kategorien">
        {LIBRARY_TABS.filter((t) => t.id !== 'settings').map(item)}
        <span className="spacer" role="presentation" />
        {LIBRARY_TABS.filter((t) => t.id === 'settings').map(item)}
      </div>
    </div>
  );
}
