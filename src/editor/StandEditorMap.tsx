import { useEffect, useRef } from 'react';
import Feature from 'ol/Feature';
import OlMap from 'ol/Map';
import View from 'ol/View';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import Polygon from 'ol/geom/Polygon';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { defaults as defaultControls, ScaleLine } from 'ol/control';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import { Projection } from 'ol/proj';
import { Fill, Stroke, Style, Text } from 'ol/style';
import 'ol/ol.css';
import { ITEMS } from '../domain/config';
import { itemEntryOf } from '../domain/items/catalog';
import { fromStand, standFrame, standItems, tentBoxes, type Box, type StandFrame, type TentBox } from '../domain/items/frame';
import { itemIssues } from '../domain/validation';
import type { Project, Vec2 } from '../domain/types';
import { itemFeatures } from '../map/layers/itemLayer';
import { mapTheme, withAlpha } from '../map/theme';
import { createMapLayers } from '../map/layers';
import { createPreviewLayer, renderPreview } from '../map/layers/previewLayer';
import { useLayerSettings } from '../map/layerSettings';
import { getMapProjection } from '../map/projection';
import { useMapStatus } from '../map/mapStatus';
import { ToolInteraction } from '../map/tools/ToolInteraction';
import { useProjectStore } from '../store/projectStore';
import { formatDecimal } from '../ui/names';
import { useEditor } from './editorStore';
import { ItemTool } from './ItemTool';

/** Stand-local metres; the aerial image lies underneath in a second, rotated map. */
const LOCAL = new Projection({ code: 'STAND-LOCAL', units: 'm', extent: [-2000, -2000, 2000, 2000] });

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

const T = mapTheme();
const gridFine = new Style({ stroke: new Stroke({ color: withAlpha(T.label, 0.06), width: 1 }) });
const gridMetre = new Style({ stroke: new Stroke({ color: withAlpha(T.label, 0.16), width: 1 }) });
/** Opacity of the background map: a hint of the surroundings, not a distraction. */
const BACKGROUND_OPACITY = 0.45;

const tentStyle = new Style({
  fill: new Fill({ color: withAlpha(T.bg, 0.6) }),
  stroke: new Stroke({ color: T.tent, width: 2 }),
});
const dimLine = new Style({ stroke: new Stroke({ color: T.muted, width: 1 }) });

const dimText = (text: string, rotation = 0) =>
  new Style({
    text: new Text({
      text,
      rotation,
      font: T.font,
      fill: new Fill({ color: T.label }),
      stroke: new Stroke({ color: T.halo, width: 3 }),
    }),
  });

/** 10 cm grid where it is at least 6 px wide, metre lines where they are. */
function gridFeatures(extent: number[], resolution: number): Feature[] {
  const out: Feature[] = [];
  for (const [step, style] of [
    [ITEMS.grid, gridFine],
    [1, gridMetre],
  ] as const) {
    if (step / resolution < 6) continue;
    const [x0, y0, x1, y1] = extent as [number, number, number, number];
    const n = (x1 - x0) / step + (y1 - y0) / step;
    if (n > 1500) continue;
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
      const f = new Feature(new LineString([[x, y0], [x, y1]]));
      f.setStyle(style);
      out.push(f);
    }
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
      const f = new Feature(new LineString([[x0, y], [x1, y]]));
      f.setStyle(style);
      out.push(f);
    }
  }
  return out;
}

/**
 * Tents with their side lengths as dimension chains outside the stand: widths below it,
 * depths left of it (one chain segment per distinct tent side). A zone shows its polygon with
 * each edge length next to the edge.
 */
function tentFeatures(rooms: TentBox[], resolution: number): Feature[] {
  const out: Feature[] = [];
  const boxes = rooms.filter((r) => !r.zone).map((r) => r.box);
  for (const r of rooms) {
    if (!r.zone) continue;
    const f = new Feature(new Polygon([[...r.polygon, r.polygon[0]!]]));
    f.setStyle(tentStyle);
    out.push(f);
    r.polygon.forEach((a, i) => {
      const b = r.polygon[(i + 1) % r.polygon.length]!;
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const upright = angle > Math.PI / 2 || angle < -Math.PI / 2 ? angle + Math.PI : angle;
      const t = new Feature(new Point([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]));
      t.setStyle(dimText(`${formatDecimal(Math.hypot(b[0] - a[0], b[1] - a[1]), 2)} m`, -upright));
      out.push(t);
    });
  }
  if (boxes.length === 0) return out;
  const gap = 18 * resolution;
  const minX = Math.min(...boxes.map((b) => b[0]));
  const minY = Math.min(...boxes.map((b) => b[1]));
  const seen = new Set<string>();
  const dimension = (from: Vec2, to: Vec2, length: number, rotation: number) => {
    const key = `${from.map((v) => v.toFixed(3))}|${to.map((v) => v.toFixed(3))}`;
    if (seen.has(key)) return;
    seen.add(key);
    const l = new Feature(new LineString([from, to]));
    l.setStyle(dimLine);
    out.push(l);
    const t = new Feature(new Point([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]));
    t.setStyle(dimText(`${formatDecimal(length, 2)} m`, rotation));
    out.push(t);
  };
  for (const b of boxes) {
    const f = new Feature(new Polygon([[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]]));
    f.setStyle(tentStyle);
    out.push(f);
    dimension([b[0], minY - gap], [b[2], minY - gap], b[2] - b[0], 0);
    dimension([minX - gap, b[1]], [minX - gap, b[3]], b[3] - b[1], -Math.PI / 2);
  }
  return out;
}

/** Stand-local bounding box of the stand's tents. */
function standBox(project: Project, standId: string): Box | null {
  const frame = standFrame(project, standId);
  const boxes = frame ? tentBoxes(project, frame).map((t) => t.box) : [];
  if (boxes.length === 0) return null;
  return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
}

/**
 * Background: the base map of the main view (aerial image or OSM), faded and rotated so that the
 * stand's axes are the screen axes. It follows the editor view; north is shown by an arrow.
 */
function createBackground(target: HTMLElement, north: HTMLElement) {
  const { base } = createMapLayers();
  for (const layer of Object.values(base)) layer.setOpacity(BACKGROUND_OPACITY);
  const view = new View({ projection: getMapProjection(), center: [0, 0], resolution: 1 });
  const map = new OlMap({
    target,
    layers: [base.aerial, base.osm, base.kataster],
    view,
    interactions: [],
    controls: defaultControls({ zoom: false, rotate: false, attributionOptions: { collapsible: false } }),
  });
  const showBase = () => {
    const id = useLayerSettings.getState().base;
    base.aerial.setVisible(id === 'aerial');
    base.osm.setVisible(id === 'osm');
    base.kataster.setVisible(id === 'kataster');
  };
  showBase();
  const unsubscribe = useLayerSettings.subscribe(showBase);
  return {
    /** Puts the background under the editor view: same centre (in the world), scale and axes. */
    follow(center: Vec2, resolution: number, frame: StandFrame) {
      view.setCenter(fromStand(frame, center));
      view.setResolution(resolution);
      // OpenLayers rotates the view clockwise; the stand frame is counter-clockwise.
      view.setRotation(frame.placement.rotation);
      north.style.transform = `rotate(${frame.placement.rotation}rad)`;
    },
    dispose() {
      unsubscribe();
      map.setTarget(undefined);
    },
  };
}

export function StandEditorMap({ standId }: { standId: string }) {
  const targetRef = useRef<HTMLDivElement>(null);
  const backgroundRef = useRef<HTMLDivElement>(null);
  const northRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = targetRef.current;
    if (!target || !backgroundRef.current || !northRef.current) return;
    const background = createBackground(backgroundRef.current, northRef.current);
    const tool = new ItemTool(standId);
    useEditor.setState({ hint: () => tool.hint() });
    const grid = new VectorLayer({ source: new VectorSource(), updateWhileInteracting: true, updateWhileAnimating: true });
    const tents = new VectorLayer({ source: new VectorSource(), updateWhileInteracting: true, updateWhileAnimating: true });
    const items = new VectorLayer({ source: new VectorSource(), updateWhileInteracting: true, updateWhileAnimating: true });
    const preview = createPreviewLayer();
    const view = new View({ projection: LOCAL, center: [0, 0], resolution: 0.02, minResolution: 0.002, maxResolution: 0.5, constrainResolution: false });
    const map = new OlMap({
      target,
      layers: [grid, tents, items, preview],
      view,
      interactions: defaultInteractions({ shiftDragZoom: false }),
      controls: defaultControls({ attribution: false }).extend([new ScaleLine({ units: 'metric' })]),
    });
    const start = useProjectStore.getState().project;
    const box = start && standBox(start, standId);
    if (box) view.fit([box[0] - 1, box[1] - 1, box[2] + 1, box[3] + 1], { padding: [40, 40, 40, 40] });

    let frameId = 0;
    const redraw = () => {
      if (frameId) return;
      frameId = requestAnimationFrame(() => {
        frameId = 0;
        const project = useProjectStore.getState().project;
        const frame = project && standFrame(project, standId);
        const resolution = view.getResolution() ?? 0.02;
        const extent = view.calculateExtent(map.getSize());
        const center = view.getCenter();
        if (project && frame && center) background.follow([center[0]!, center[1]!], resolution, frame);
        grid.getSource()!.clear(true);
        tents.getSource()!.clear(true);
        items.getSource()!.clear(true);
        preview.getSource()!.clear(true);
        if (!project || !frame) return;
        grid.getSource()!.addFeatures(gridFeatures(extent, resolution));
        tents.getSource()!.addFeatures(tentFeatures(tentBoxes(project, frame), resolution));
        const { selected } = useEditor.getState();
        const pv = tool.preview();
        const moving = new Set(pv.movingIds);
        const conflicted = new Set(itemIssues(project).filter((i) => i.standId === standId).flatMap((i) => i.itemIds ?? []));
        const features: Feature[] = [];
        for (const it of standItems(project, frame)) {
          features.push(
            ...itemFeatures(itemEntryOf(project, it.item), { center: it.center, rotation: (it.turns * Math.PI) / 2 }, it.width, it.depth, {
              id: it.item.id,
              selected: selected.includes(it.item.id),
              conflict: conflicted.has(it.item.id),
              faded: moving.has(it.item.id),
              label: it.width / resolution > 50,
            }),
          );
        }
        items.getSource()!.addFeatures(features);
        renderPreview(preview.getSource()!, pv, resolution);
      });
    };

    map.addInteraction(
      new ToolInteraction(
        () => tool,
        (p) => {
          target.style.cursor = p ? tool.cursor(p) : '';
        },
      ),
    );
    const onResolution = () => {
      useMapStatus.setState({ resolution: view.getResolution() ?? 1, pointer: null });
      redraw();
    };
    onResolution();
    view.on('change:resolution', onResolution);
    view.on('change:center', redraw);
    map.on('change:size', redraw);
    const onLeave = () => {
      target.style.cursor = '';
      tool.leave();
    };
    target.addEventListener('pointerleave', onLeave);

    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('[role="dialog"]')) return;
      if (tool.key({ key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey })) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    const unsubscribers = [useProjectStore.subscribe(redraw), useEditor.subscribe(redraw)];
    redraw();
    return () => {
      unsubscribers.forEach((u) => u());
      window.removeEventListener('keydown', onKey);
      target.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(frameId);
      map.setTarget(undefined);
      background.dispose();
    };
  }, [standId]);

  return (
    <div className="editor-canvas">
      <div ref={backgroundRef} className="map editor-background" aria-hidden="true" />
      <div ref={targetRef} className="map editor-map" data-testid="editor-map" tabIndex={0} />
      <div ref={northRef} className="north-arrow" title="Norden" aria-label="Nordpfeil">
        <span>N</span>
      </div>
    </div>
  );
}
