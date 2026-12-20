import { useEffect, useRef, useState, type DragEvent } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import { defaults as defaultControls, ScaleLine } from 'ol/control';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import 'ol/ol.css';
import { Camera, ChevronUp, House, LocateFixed, MousePointer2, Ruler, SquareDashedMousePointer } from 'lucide-react';
import { DEFAULTS } from '../domain/config';
import { chainOf, fenceGaps } from '../domain/fences/chains';
import type { Vec2 } from '../domain/types';
import { overlappingIds } from '../domain/validation';
import { setHomeView } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { ownedConsumerIds, selectedFenceRunIds, selectedNodeIds, selectedSafetyIds, selectedSegmentIds, useSelection } from '../store/selection';
import { useCableChoice } from '../store/cableChoice';
import { AttachSuggestionCard } from '../ui/AttachSuggestionCard';
import { CableChoiceCard } from '../ui/CableChoiceCard';
import { fileSlug } from '../io/projectFile';
import { downloadBlob } from '../ui/download';
import { isTouchDevice } from '../ui/touch';
import { openField } from '../store/route';
import { showNotice } from '../ui/notices';
import { ICON } from '../ui/libraryStore';
import { PlanToolHint, ScaleChip } from '../ui/MapChips';
import { Menu } from '../ui/Menu';
import { baseAttributionText, createMapLayers, type MapLayers } from './layers';
import { renderFences } from './layers/fenceLayer';
import { renderItems } from './layers/itemLayer';
import { renderNetwork, selectionPath } from './layers/networkLayer';
import { FootprintRenderer } from './layers/footprintLayer';
import { createPreviewLayer, renderPreview } from './layers/previewLayer';
import { createSheetLayer, renderSheets } from './layers/sheetLayer';
import { renderSafety } from './layers/safetyLayer';
import { activeSheet, usePlans } from '../store/plans';
import { useLibrary } from '../ui/libraryStore';
import { useLayerSettings } from './layerSettings';
import { useDisplaySettings } from './displaySettings';
import { attachLocationLayer } from './layers/locationLayer';
import { registerMap, takeLastView } from './mapBridge';
import { renderMapImage } from './mapImage';
import { useMapStatus } from './mapStatus';
import { getMapProjection } from './projection';
import { ToolInteraction } from './tools/ToolInteraction';
import { useTools } from './tools/toolStore';
import { ENTRY_DRAG_TYPE, type ToolPointer } from './tools/types';

/** Finest zoom: 5 mm per pixel, enough to place items in a tent. */
const MIN_RESOLUTION = 0.005;
/** Coarsest zoom: roughly all of Baden-Württemberg on screen. */
const MAX_RESOLUTION = 500;

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/** `field`: the on-site view (live position, no planning buttons). */
export function MapView({ variant = 'plan' }: { variant?: 'plan' | 'field' }) {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const layersRef = useRef<MapLayers | null>(null);
  const lastPointer = useRef<ToolPointer | null>(null);
  const restoredRef = useRef(false);
  const projectId = useProjectStore((s) => s.project?.id);
  const multi = useSelection((s) => s.multi);
  const toolName = useTools((s) => s.tool.name);
  const readOnly = useProjectStore((s) => s.readOnly);
  const mode = toolName === 'measure' ? 'measure' : toolName === 'select' ? (multi ? 'multi' : 'select') : null;
  const [touch] = useState(isTouchDevice);
  // Fixed for the life of the map.
  const fieldRef = useRef(variant === 'field');

  // Create the map, its layers and the tool bridge once.
  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const restored = takeLastView(useProjectStore.getState().project?.id);
    restoredRef.current = !!restored;
    const home = restored ?? useProjectStore.getState().project?.settings.homeView;
    const layers = createMapLayers();
    const previewLayer = createPreviewLayer();
    const sheetLayer = createSheetLayer();
    const view = new View({
      projection: getMapProjection(),
      center: [...(home?.center ?? DEFAULTS.homeView.center)],
      resolution: home?.resolution ?? DEFAULTS.homeView.resolution,
      minResolution: MIN_RESOLUTION,
      maxResolution: MAX_RESOLUTION,
      constrainResolution: false,
    });
    const map = new OlMap({
      target,
      layers: [...layers.all, sheetLayer, previewLayer],
      view,
      // Shift+drag selects by box instead of zooming.
      interactions: defaultInteractions({ shiftDragZoom: false }),
      controls: defaultControls({ attributionOptions: { collapsible: true, collapsed: false } }).extend([
        new ScaleLine({ units: 'metric' }),
      ]),
    });

    const renderer = new FootprintRenderer(layers.overlays.stands.getSource()!);
    let frame = 0;
    const redraw = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const project = useProjectStore.getState().project;
        if (!project) return;
        const resolution = view.getResolution() ?? 1;
        const { targets } = useSelection.getState();
        const preview = useTools.getState().tool.preview(resolution);
        renderer.sync(project, {
          selectedFootprints: new Set(targets.filter((t) => t.type === 'footprint').map((t) => t.id)),
          selectedStands: new Set(targets.filter((t) => t.type === 'stand').map((t) => t.id)),
          conflicts: overlappingIds(project),
          moving: new Set(preview.movingIds),
          labels: useLayerSettings.getState().overlays.labels,
        });
        const fenceSelection = selectedFenceRunIds(project, targets);
        const element = targets.find((t) => t.type === 'fenceElement');
        if (element) for (const id of chainOf(project, element.id)?.runIds ?? []) fenceSelection.add(id);
        renderFences(layers.overlays.fences.getSource()!, project.fences, project.settings.fenceElementLength, fenceGaps(project), {
          selected: fenceSelection,
          element: element ? { runId: element.id, index: element.index } : undefined,
          faded: new Set(preview.fadedFenceIds),
          labels: useLayerSettings.getState().overlays.labels,
          resolution,
        });
        const nodeIds = selectedNodeIds(targets);
        const segmentIds = selectedSegmentIds(targets);
        // A selected stand or area shows the cable and hose ways of its consumers.
        const path = selectionPath(project, [...nodeIds, ...ownedConsumerIds(project, targets)], segmentIds);
        for (const medium of ['power', 'water'] as const) {
          renderNetwork(layers.overlays[medium].getSource()!, project, {
            medium,
            selectedNodes: new Set(nodeIds),
            selectedSegments: new Set(segmentIds),
            path,
            faded: new Set(preview.movingIds),
            labels: useLayerSettings.getState().overlays.labels,
            resolution,
          });
        }
        renderItems(layers.overlays.items.getSource()!, project, resolution);
        renderSafety(layers.overlays.safety.getSource()!, project, project.safety, {
          selected: new Set(selectedSafetyIds(targets)),
          faded: new Set(preview.movingIds),
          labels: useLayerSettings.getState().overlays.labels,
          resolution,
        });
        renderPreview(previewLayer.getSource()!, preview, resolution, project);
        // Plan frames only while the "Pläne" tab is open (and never in the on-site view).
        const plans = usePlans.getState();
        const showSheets = !fieldRef.current && useLibrary.getState().tab === 'plans';
        renderSheets(sheetLayer.getSource()!, showSheets ? project.permit.sheets : [], activeSheet(project, plans.activeId)?.id, plans.drag);
      });
    };

    const setPointer = (p: ToolPointer | null) => {
      lastPointer.current = p;
      useMapStatus.setState({ pointer: p ? p.coordinate : null });
      const tool = useTools.getState().tool;
      target.style.cursor = p ? tool.cursor(p) : '';
    };
    map.addInteraction(new ToolInteraction(() => useTools.getState().tool, setPointer));

    const updateResolution = () => {
      useMapStatus.setState({ resolution: view.getResolution() ?? 1 });
      redraw();
    };
    updateResolution();
    view.on('change:resolution', updateResolution);
    const onLeave = () => {
      setPointer(null);
      useTools.getState().tool.leave();
    };
    target.addEventListener('pointerleave', onLeave);

    const unsubscribers = [
      useProjectStore.subscribe((s, prev) => {
        if (s.project?.id !== prev.project?.id) renderer.reset();
        redraw();
      }),
      useSelection.subscribe(redraw),
      useTools.subscribe(redraw),
      useCableChoice.subscribe(redraw),
      usePlans.subscribe(redraw),
      useLibrary.subscribe(redraw),
      useLayerSettings.subscribe(() => {
        layers.overlays.stands.changed();
        redraw();
      }),
      useDisplaySettings.subscribe(() => {
        layers.overlays.stands.changed();
        redraw();
      }),
    ];
    redraw();

    if (fieldRef.current) unsubscribers.push(attachLocationLayer(map));

    mapRef.current = map;
    layersRef.current = layers;
    registerMap(map);
    return () => {
      unsubscribers.forEach((u) => u());
      cancelAnimationFrame(frame);
      target.removeEventListener('pointerleave', onLeave);
      registerMap(null, useProjectStore.getState().project?.id);
      map.setTarget(undefined);
      mapRef.current = null;
      layersRef.current = null;
    };
  }, []);

  // Keyboard shortcuts for the active tool.
  useEffect(() => {
    const refreshAlt = (alt: boolean) => {
      const p = lastPointer.current;
      if (p && p.alt !== alt) {
        lastPointer.current = { ...p, alt };
        useTools.getState().tool.move(lastPointer.current);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('[role="dialog"]')) return;
      if (e.key === 'Alt') {
        // Keep the browser menu from taking focus; Alt only switches snapping off.
        e.preventDefault();
        refreshAlt(true);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        // Toolbar modes: V Auswahl, M Mehrfach, D Messen.
        const k = e.key.toLowerCase();
        if (k === 'v' || k === 'm' || k === 'd') {
          if (k === 'v') {
            useTools.getState().select();
            useSelection.getState().setMulti(false);
          } else if (k === 'm') toggleMulti();
          else if (useTools.getState().tool.name !== 'measure') useTools.getState().measure();
          e.preventDefault();
          return;
        }
      }
      const handled = useTools.getState().tool.key({
        key: e.key,
        shift: e.shiftKey,
        ctrl: e.ctrlKey || e.metaKey,
        alt: e.altKey,
      });
      if (handled) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        e.preventDefault();
        refreshAlt(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Jump to the home view whenever another project is opened (not when coming back from the
  // stand editor: then the map keeps its last view).
  useEffect(() => {
    if (!projectId) return;
    if (restoredRef.current) {
      restoredRef.current = false;
      return;
    }
    goHome(mapRef.current);
  }, [projectId]);

  // Keep layer visibility in sync with the layer switcher.
  useEffect(() => {
    const apply = (s: ReturnType<typeof useLayerSettings.getState>) => {
      const layers = layersRef.current;
      if (!layers) return;
      layers.base.aerial.setVisible(s.base === 'aerial');
      layers.base.osm.setVisible(s.base === 'osm');
      layers.base.kataster.setVisible(s.base === 'kataster');
      for (const [id, layer] of Object.entries(layers.overlays)) {
        layer.setVisible(s.overlays[id as keyof typeof layers.overlays]);
      }
    };
    apply(useLayerSettings.getState());
    return useLayerSettings.subscribe(apply);
  }, []);

  const saveHome = () => {
    const view = mapRef.current?.getView();
    const center = view?.getCenter();
    const resolution = view?.getResolution();
    if (!center || !resolution) return;
    setHomeView({ center: [center[0]!, center[1]!], resolution });
  };

  const saveImage = async () => {
    const map = mapRef.current;
    const project = useProjectStore.getState().project;
    if (!map || !project) return;
    try {
      const blob = await renderMapImage(map, {
        title: project.name,
        date: new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        attribution: baseAttributionText(useLayerSettings.getState().base),
      });
      downloadBlob(`${fileSlug(project.name)}-karte.png`, blob);
    } catch (err) {
      console.error(err);
      showNotice({ kind: 'error', text: 'Das Kartenbild konnte nicht erstellt werden.' });
    }
  };

  // Catalog entries dragged onto the map: the place tool (activated on drag start) follows.
  const pointerFromDrag = (e: DragEvent): ToolPointer | null => {
    const map = mapRef.current;
    if (!map) return null;
    const [x, y] = map.getEventCoordinate(e.nativeEvent);
    return { coordinate: [x!, y!] as Vec2, resolution: map.getView().getResolution() ?? 1, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey };
  };
  const onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes(ENTRY_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const p = pointerFromDrag(e);
    if (p) useTools.getState().tool.move(p);
  };
  const onDrop = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes(ENTRY_DRAG_TYPE)) return;
    e.preventDefault();
    const p = pointerFromDrag(e);
    if (p) useTools.getState().tool.click(p);
  };

  return (
    <div className="map-wrap" onDragOver={onDragOver} onDrop={onDrop}>
      <div ref={targetRef} className="map" data-testid="map" tabIndex={0} />
      {variant === 'plan' && (
        <>
          <ScaleChip />
          <PlanToolHint />
          <nav className="toolbar" aria-label="Werkzeuge">
            <button
              type="button"
              className="toolbar__btn"
              aria-pressed={mode === 'select'}
              onClick={() => {
                useTools.getState().select();
                useSelection.getState().setMulti(false);
              }}
              title="Auswahl (V): Klick wählt aus · Umschalt/Strg+Klick oder Umschalt+Ziehen wählt mehrere · Ziehen auf freier Fläche verschiebt die Karte"
            >
              <MousePointer2 {...ICON} />
              <span className="toolbar__label">Auswahl</span>
            </button>
            <button
              type="button"
              className="toolbar__btn"
              aria-pressed={mode === 'multi'}
              onClick={toggleMulti}
              title="Mehrfachauswahl (M): jeder Klick fügt hinzu oder entfernt; Ziehen auf freier Fläche wählt per Rahmen (auch Strg/Umschalt+Klick)"
            >
              <SquareDashedMousePointer {...ICON} />
              <span className="toolbar__label">Mehrfach</span>
            </button>
            <button
              type="button"
              className="toolbar__btn"
              aria-pressed={mode === 'measure'}
              onClick={() => (mode === 'measure' ? useTools.getState().select() : useTools.getState().measure())}
              title="Messen (D): Punkte anklicken, Strecken und Summe werden angezeigt"
            >
              <Ruler {...ICON} />
              <span className="toolbar__label">Messen</span>
            </button>
            <span className="toolbar__sep" aria-hidden="true" />
            {touch && (
              <button type="button" className="toolbar__btn" onClick={openField} title="Vereinfachte Ansicht für das Tablet mit Live-Standort">
                <LocateFixed {...ICON} />
                <span className="toolbar__label">Vor Ort</span>
              </button>
            )}
            <span className="toolbar__split">
              <button type="button" className="toolbar__btn" onClick={() => goHome(mapRef.current)} title="Zur Startansicht des Projekts">
                <House {...ICON} />
                <span className="toolbar__label">Startansicht</span>
              </button>
              <Menu
                className="toolbar__btn toolbar__btn--more"
                ariaLabel="Startansicht ändern"
                title="Startansicht ändern"
                direction="up"
                label={<ChevronUp {...ICON} />}
                items={[
                  {
                    label: 'Als Startansicht setzen',
                    title: 'Aktuellen Kartenausschnitt als Startansicht des Projekts speichern',
                    disabled: readOnly,
                    onSelect: saveHome,
                  },
                ]}
              />
            </span>
            <button type="button" className="toolbar__btn" onClick={() => void saveImage()} title="Sichtbaren Kartenausschnitt als PNG-Bild speichern (nicht maßstäblich)">
              <Camera {...ICON} />
              <span className="toolbar__label">Als Bild</span>
            </button>
          </nav>
        </>
      )}
      <AttachSuggestionCard />
      <CableChoiceCard />
    </div>
  );
}

/** "Mehrfach": toggles multi-select and makes sure the selection tool is active. */
function toggleMulti() {
  const tools = useTools.getState();
  const on = tools.tool.name === 'select' && useSelection.getState().multi;
  if (tools.tool.name !== 'select') tools.select();
  useSelection.getState().setMulti(!on);
}

function goHome(map: OlMap | null) {
  const home = useProjectStore.getState().project?.settings.homeView;
  if (!map || !home) return;
  map.getView().setCenter([...home.center]);
  map.getView().setResolution(home.resolution);
}
