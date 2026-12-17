import { useEditor } from '../editor/editorStore';
import { scaleDenominator, useMapStatus } from '../map/mapStatus';
import { useTools } from '../map/tools/toolStore';
import { useProjectStore } from '../store/projectStore';
import { useSelection } from '../store/selection';
import { formatCoordinate, formatResolution, formatScale } from './format';

/** Top-left chip on the map: scale, resolution and the pointer coordinate. */
export function ScaleChip({ pointer: showPointer = true }: { pointer?: boolean }) {
  const pointer = useMapStatus((s) => s.pointer);
  const resolution = useMapStatus((s) => s.resolution);
  return (
    <div className="map-overlay map-chip map-chip--scale num">
      <span title="Maßstab am Bildschirm (Standard-Pixelgröße 0,28 mm)">
        ca. {formatScale(scaleDenominator(resolution))} · {formatResolution(resolution)}
      </span>
      {showPointer && <span className="map-chip__coord">{pointer ? formatCoordinate(pointer) : '–'}</span>}
    </div>
  );
}

/** Hint of the active map tool, above the toolbar; hidden while the tool has nothing to say. */
export function PlanToolHint() {
  // Re-render on tool, selection and document changes; the hint depends on them (e.g. locks).
  useTools((s) => s.version);
  useProjectStore((s) => s.project);
  useSelection((s) => s.targets);
  useSelection((s) => s.multi);
  return <ToolHint text={useTools.getState().tool.hint()} />;
}

/** Hint of the stand editor's tool. */
export function EditorToolHint() {
  useEditor((s) => s.version);
  useEditor((s) => s.selected);
  useProjectStore((s) => s.project);
  return <ToolHint text={useEditor.getState().hint()} />;
}

function ToolHint({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div className="map-overlay map-hint" data-testid="tool-hint" title={text}>
      {text}
    </div>
  );
}
