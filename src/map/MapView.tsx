import { useEffect, useRef } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import { defaults as defaultControls, ScaleLine } from 'ol/control';
import 'ol/ol.css';
import { DEFAULTS } from '../domain/config';
import { setHomeView } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { createMapLayers, type MapLayers } from './layers';
import { useLayerSettings } from './layerSettings';
import { useMapStatus } from './mapStatus';
import { getMapProjection } from './projection';

/** Finest zoom: 5 mm per pixel, enough to place items in a tent. */
const MIN_RESOLUTION = 0.005;
/** Coarsest zoom: roughly all of Baden-Württemberg on screen. */
const MAX_RESOLUTION = 500;

export function MapView() {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const layersRef = useRef<MapLayers | null>(null);
  const projectId = useProjectStore((s) => s.project?.id);

  // Create the map once.
  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    const home = useProjectStore.getState().project?.settings.homeView;
    const layers = createMapLayers();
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
      layers: layers.all,
      view,
      controls: defaultControls({ attributionOptions: { collapsible: true, collapsed: false } }).extend([
        new ScaleLine({ units: 'metric' }),
      ]),
    });

    const updateResolution = () => useMapStatus.setState({ resolution: view.getResolution() ?? 1 });
    updateResolution();
    view.on('change:resolution', updateResolution);
    map.on('pointermove', (e) => {
      const [x, y] = e.coordinate;
      useMapStatus.setState({ pointer: [x!, y!] });
    });
    const onLeave = () => useMapStatus.setState({ pointer: null });
    target.addEventListener('pointerleave', onLeave);

    mapRef.current = map;
    layersRef.current = layers;
    return () => {
      target.removeEventListener('pointerleave', onLeave);
      map.setTarget(undefined);
      mapRef.current = null;
      layersRef.current = null;
    };
  }, []);

  // Jump to the home view whenever another project is opened.
  useEffect(() => {
    if (!projectId) return;
    goHome(mapRef.current);
  }, [projectId]);

  // Keep layer visibility in sync with the layer switcher.
  useEffect(() => {
    const apply = (s: ReturnType<typeof useLayerSettings.getState>) => {
      const layers = layersRef.current;
      if (!layers) return;
      layers.base.aerial.setVisible(s.base === 'aerial');
      layers.base.osm.setVisible(s.base === 'osm');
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

  return (
    <div className="map-wrap">
      <div ref={targetRef} className="map" data-testid="map" />
      <div className="map-buttons">
        <button type="button" onClick={() => goHome(mapRef.current)} title="Zur Startansicht des Projekts">
          Startansicht
        </button>
        <button type="button" onClick={saveHome} title="Aktuellen Kartenausschnitt als Startansicht speichern">
          Als Startansicht setzen
        </button>
      </div>
    </div>
  );
}

function goHome(map: OlMap | null) {
  const home = useProjectStore.getState().project?.settings.homeView;
  if (!map || !home) return;
  map.getView().setCenter([...home.center]);
  map.getView().setResolution(home.resolution);
}
