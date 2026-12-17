import type { BaseLayerId, OverlayId } from '../map/layers';
import { useLayerSettings } from '../map/layerSettings';
import { scaleDenominator } from '../map/mapStatus';
import { setItemMinZoom } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { formatResolution } from './format';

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
        <ItemZoomSelect />
      </fieldset>
    </section>
  );
}

/** Items show on the map from this resolution on (project setting, PLAN: default 0,05 m/px). */
const ITEM_ZOOM_STEPS = [0.02, 0.05, 0.1, 0.2];

function ItemZoomSelect() {
  const value = useProjectStore((s) => s.project?.settings.itemMinZoomResolution);
  const readOnly = useProjectStore((s) => s.readOnly);
  if (value === undefined) return null;
  const steps = ITEM_ZOOM_STEPS.includes(value) ? ITEM_ZOOM_STEPS : [...ITEM_ZOOM_STEPS, value].sort((a, b) => a - b);
  return (
    <label className="item-zoom">
      Items ab
      <select aria-label="Items zeigen ab" value={value} disabled={readOnly} onChange={(e) => setItemMinZoom(Number(e.target.value))}>
        {steps.map((r) => (
          <option key={r} value={r}>
            {formatResolution(r)} (ca. 1:{Math.round(scaleDenominator(r) / 10) * 10})
          </option>
        ))}
      </select>
    </label>
  );
}
