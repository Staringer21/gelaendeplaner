import type { BaseLayerId, OverlayId } from '../map/layers';
import { useLayerSettings } from '../map/layerSettings';

const BASE_LABELS: [BaseLayerId, string, string][] = [
  ['aerial', 'Luftbild', 'Luftbild LGL Baden-Württemberg'],
  ['osm', 'OSM', 'OpenStreetMap'],
  ['kataster', 'Kataster', 'Liegenschaftskataster LGL: Gebäude und Flurstücke'],
  ['none', 'Ohne', 'Kein Hintergrund'],
];

const OVERLAY_LABELS: [OverlayId, string][] = [
  ['stands', 'Stände'],
  ['items', 'Items'],
  ['power', 'Strom'],
  ['water', 'Wasser'],
  ['fences', 'Zäune'],
  ['safety', 'Sicherheit'],
  ['labels', 'Beschriftungen'],
];

/** Base map as a pill group (pick one), plan contents as on/off tags. */
export function LayerSwitcher() {
  const { base, overlays, setBase, toggleOverlay } = useLayerSettings();
  return (
    <section className="layers" aria-label="Ebenen">
      <h2 className="layers__title">Ebenen</h2>
      <div className="pill-group" role="radiogroup" aria-label="Hintergrund" onKeyDown={(e) => {
          // Arrow keys move the choice like native radio buttons.
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const i = BASE_LABELS.findIndex(([id]) => id === base);
          const next = BASE_LABELS[(i + step + BASE_LABELS.length) % BASE_LABELS.length]![0];
          setBase(next);
          (e.currentTarget.querySelectorAll('button')[BASE_LABELS.findIndex(([id]) => id === next)] as HTMLElement | undefined)?.focus();
        }}
      >
        {BASE_LABELS.map(([id, label, title]) => (
          <button key={id} type="button" className="pill" role="radio" aria-checked={base === id} tabIndex={base === id ? 0 : -1} title={title} onClick={() => setBase(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="pill-group" role="group" aria-label="Planinhalte">
        {OVERLAY_LABELS.map(([id, label]) => (
          <button key={id} type="button" className="tag" aria-pressed={overlays[id]} onClick={() => toggleOverlay(id)}>
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
