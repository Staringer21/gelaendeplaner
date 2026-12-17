import { scaleDenominator, useMapStatus } from '../map/mapStatus';
import { useTools } from '../map/tools/toolStore';
import { useProjectStore } from '../store/projectStore';
import { useSelection } from '../store/selection';
import { useRoute } from '../store/route';
import { useEditor } from '../editor/editorStore';
import { formatCoordinate, formatResolution, formatScale } from './format';

export function StatusBar() {
  const pointer = useMapStatus((s) => s.pointer);
  const resolution = useMapStatus((s) => s.resolution);
  // Re-render on tool, selection and document changes; the hint depends on them (e.g. locks).
  useTools((s) => s.version);
  useProjectStore((s) => s.project);
  useSelection((s) => s.targets);
  useSelection((s) => s.multi);
  const standId = useRoute((s) => s.standId);
  useEditor((s) => s.version);
  useEditor((s) => s.selected);
  const hint = standId ? useEditor.getState().hint() : useTools.getState().tool.hint();
  return (
    <footer className="statusbar">
      <span title="Maßstab am Bildschirm (Standard-Pixelgröße 0,28 mm)">
        ca. {formatScale(scaleDenominator(resolution))} · {formatResolution(resolution)}
      </span>
      <span className="statusbar-coord">{pointer && !standId ? formatCoordinate(pointer) : '–'}</span>
      <span className="statusbar-hint" data-testid="tool-hint" title={hint}>
        {hint}
      </span>
    </footer>
  );
}
