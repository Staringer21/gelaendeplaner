import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Fill, Stroke, Style, Text } from 'ol/style';
import { scaleLabel, sheetCorners } from '../../domain/permit/sheet';
import type { PlanSheet, Vec2 } from '../../domain/types';
import { mapTheme, withAlpha } from '../theme';

const T = mapTheme();

const label = (sheet: PlanSheet, active: boolean) =>
  new Text({
    text: `${sheet.name} · ${scaleLabel(sheet)}`,
    font: active ? T.fontStrong : T.font,
    fill: new Fill({ color: active ? T.selected : T.label }),
    stroke: new Stroke({ color: T.halo, width: 3 }),
    textAlign: 'left',
    textBaseline: 'bottom',
    placement: 'point',
    offsetX: 0,
    offsetY: -6,
  });

/** Frame of a plan sheet: the open one in the accent colour, others dashed and muted. */
function frameStyle(sheet: PlanSheet, active: boolean, topLeft: Vec2): Style[] {
  return [
    new Style({
      zIndex: active ? 2 : 1,
      fill: new Fill({ color: withAlpha(active ? T.selected : T.muted, active ? 0.06 : 0.03) }),
      stroke: new Stroke({ color: active ? T.selected : T.muted, width: active ? 2.5 : 1.5, lineDash: active ? undefined : [8, 6] }),
    }),
    // Name and scale above the top-left corner.
    new Style({
      zIndex: 3,
      geometry: new Point(topLeft),
      text: label(sheet, active),
    }),
  ];
}

export function createSheetLayer(): VectorLayer<VectorSource> {
  return new VectorLayer({ properties: { id: 'sheets' }, source: new VectorSource(), updateWhileInteracting: true, updateWhileAnimating: true });
}

/** Draws the frames of all sheets; the dragged one at its live position. */
export function renderSheets(source: VectorSource, sheets: PlanSheet[], activeId: string | undefined, drag: { id: string; center: Vec2 } | null) {
  source.clear(true);
  source.addFeatures(
    sheets.map((s) => {
      const sheet = drag?.id === s.id ? { ...s, center: drag.center } : s;
      const corners = sheetCorners(sheet);
      const f = new Feature(new Polygon([[...corners, corners[0]!]]));
      f.setStyle(frameStyle(sheet, s.id === activeId, corners[3]!));
      return f;
    }),
  );
}
