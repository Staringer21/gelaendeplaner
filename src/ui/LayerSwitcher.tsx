import type { BaseLayerId, OverlayId } from '../map/layers';
import { useLayerSettings } from '../map/layerSettings';

const BASE_LABELS: [BaseLayerId, string][] = [
  ['aerial', 'Luftbild (LGL)'],
  ['osm', 'OpenStreetMap'],
  ['none', 'Kein Hintergrund'],
];

const OVERLAY_LABELS: [OverlayId, string][] = [
  ['stands', 'Stände'],
  ['items', 'Items'],
  ['power', 'Strom'],
  ['water', 'Wasser'],
  ['fences', 'Zäune'],
  ['labels', 'Beschriftungen'],
];

export function LayerSwitcher() {
  const { base, overlays, setBase, toggleOverlay } = useLayerSettings();
  return (
    <section className="panel" aria-label="Ebenen">
      <h3>Ebenen</h3>
      <fieldset>
        <legend>Hintergrund</legend>
        {BASE_LABELS.map(([id, label]) => (
          <label key={id}>
            <input type="radio" name="base-layer" checked={base === id} onChange={() => setBase(id)} />
            {label}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Planinhalte</legend>
        {OVERLAY_LABELS.map(([id, label]) => (
          <label key={id}>
            <input type="checkbox" checked={overlays[id]} onChange={() => toggleOverlay(id)} />
            {label}
          </label>
        ))}
      </fieldset>
    </section>
  );
}
