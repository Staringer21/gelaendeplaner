import { scaleDenominator, useMapStatus } from '../map/mapStatus';
import { formatCoordinate, formatResolution, formatScale } from './format';

export function StatusBar() {
  const pointer = useMapStatus((s) => s.pointer);
  const resolution = useMapStatus((s) => s.resolution);
  return (
    <footer className="statusbar">
      <span title="Maßstab am Bildschirm (Standard-Pixelgröße 0,28 mm)">
        ca. {formatScale(scaleDenominator(resolution))} · {formatResolution(resolution)}
      </span>
      <span className="statusbar-coord">{pointer ? formatCoordinate(pointer) : '–'}</span>
      <span className="statusbar-hint">Ziehen verschiebt die Karte · Mausrad zoomt · Strg+Z / Strg+Y</span>
    </footer>
  );
}
