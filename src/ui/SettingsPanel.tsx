import { useDisplaySettings, type ScaleSetting } from '../map/displaySettings';
import { scaleDenominator, useMapStatus } from '../map/mapStatus';
import { formatResolution } from './format';
import { InfoHint } from './InfoHint';

/** Thresholds offered in the selects (m/px); a stored odd value is added. */
const STEPS = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2];

const SETTINGS: [ScaleSetting, string][] = [
  ['labels', 'Namen von Ständen und Objekten ab'],
  ['cableLabels', 'Kabel- und Schlauchlängen ab'],
  ['fenceTicks', 'Querstreben der Zaunelemente ab'],
  ['items', 'Items in Ständen ab'],
];

const scaleText = (r: number) => `${formatResolution(r)} (ca. 1:${Math.round(scaleDenominator(r) / 10) * 10})`;

/** Per-device display settings: from which zoom on details appear on the map. */
export function SettingsPanel() {
  const { scales, setScale, reset } = useDisplaySettings();
  const resolution = useMapStatus((s) => s.resolution);
  return (
    <div className="scale-settings" aria-label="Einstellungen">
      <InfoHint>
        Details erscheinen erst, wenn die Karte weit genug vergrößert ist. Die Einstellungen gelten für dieses Gerät.
      </InfoHint>
      {SETTINGS.map(([key, label]) => {
        const value = scales[key];
        const steps = STEPS.includes(value) ? STEPS : [...STEPS, value].sort((a, b) => a - b);
        return (
          <label key={key}>
            {label}
            <select aria-label={label} value={value} onChange={(e) => setScale(key, Number(e.target.value))}>
              {steps.map((r) => (
                <option key={r} value={r}>
                  {scaleText(r)}
                </option>
              ))}
            </select>
          </label>
        );
      })}
      <p className="hint">Karte gerade: {scaleText(resolution)}</p>
      <div className="props-actions">
        <button type="button" onClick={reset}>
          Standardwerte
        </button>
      </div>
    </div>
  );
}
