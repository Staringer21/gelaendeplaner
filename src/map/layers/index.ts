import LayerGroup from 'ol/layer/Group';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import OSM from 'ol/source/OSM';
import TileWMS from 'ol/source/TileWMS';
import VectorSource from 'ol/source/Vector';
import TileGrid from 'ol/tilegrid/TileGrid';
import type BaseLayer from 'ol/layer/Base';
import { MAP_CRS, MAP_EXTENT } from '../projection';
import { useLayerSettings } from '../layerSettings';
import { footprintStyle } from './footprintLayer';
import { katasterSourceText, LGL_KATASTER_WMS } from '../../io/lglServices';

export type BaseLayerId = 'aerial' | 'osm' | 'kataster' | 'none';
export type OverlayId = 'stands' | 'items' | 'power' | 'water' | 'fences' | 'safety' | 'labels';

/** Overlays with their own vector layer. Labels are a style switch and have no layer. */
export const VECTOR_OVERLAYS = ['stands', 'items', 'power', 'water', 'fences', 'safety'] as const;
export type VectorOverlayId = (typeof VECTOR_OVERLAYS)[number];

/** LGL Baden-Württemberg, digital orthophotos 20 cm (open data, dl-de/by-2-0). */
export const LGL_DOP_WMS = {
  url: 'https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C',
  layer: 'IMAGES_DOP_20_RGB',
} as const;

/** The cadastre is only drawn from this resolution (m/px) on; coarser views would load whole towns. */
const KATASTER_MAX_RESOLUTION = 2;

const LGL_SOURCE = () => `Luftbild: © LGL-BW (${new Date().getFullYear()}) Datenlizenz Deutschland – Namensnennung – Version 2.0, `;
const katasterAttribution = () =>
  `Kataster: © LGL-BW (${new Date().getFullYear()}) Datenlizenz Deutschland – Namensnennung – Version 2.0, <a href="https://www.lgl-bw.de" target="_blank" rel="noopener">www.lgl-bw.de</a>`;
const lglAttribution = () => LGL_SOURCE() + '<a href="https://www.lgl-bw.de" target="_blank" rel="noopener">www.lgl-bw.de</a>';

/** Source note of a background map as plain text, e.g. for a saved map image. */
export function baseAttributionText(base: BaseLayerId): string | null {
  if (base === 'aerial') return LGL_SOURCE() + 'www.lgl-bw.de';
  if (base === 'osm') return 'Karte: © OpenStreetMap-Mitwirkende (ODbL)';
  if (base === 'kataster') return katasterSourceText();
  return null;
}

/**
 * Tile grid for the orthophoto: 512 px tiles down to ~0.11 m/px. The source has 0.2 m/px, so finer
 * views reuse the finest tiles instead of asking the server for upsampled images.
 */
function aerialTileGrid(): TileGrid {
  const tileSize = 512;
  const maxResolution = (MAP_EXTENT[2] - MAP_EXTENT[0]) / tileSize;
  const resolutions = Array.from({ length: 15 }, (_, z) => maxResolution / 2 ** z);
  return new TileGrid({ extent: MAP_EXTENT, origin: [MAP_EXTENT[0], MAP_EXTENT[3]], resolutions, tileSize });
}

export interface MapLayers {
  base: { aerial: TileLayer; osm: TileLayer; kataster: LayerGroup };
  overlays: Record<VectorOverlayId, VectorLayer<VectorSource>>;
  all: BaseLayer[];
}

export function createMapLayers(): MapLayers {
  const aerial = new TileLayer({
    properties: { id: 'aerial' },
    source: new TileWMS({
      url: LGL_DOP_WMS.url,
      params: { LAYERS: LGL_DOP_WMS.layer, FORMAT: 'image/jpeg', VERSION: '1.3.0', STYLES: '' },
      projection: MAP_CRS,
      tileGrid: aerialTileGrid(),
      crossOrigin: 'anonymous',
      attributions: lglAttribution(),
      transition: 0,
    }),
  });

  // OpenStreetMap as a fallback; OpenLayers reprojects its Web Mercator tiles on the fly.
  // Own canvas so the dark-UI filter (styles.css, .osm-layer) only touches the OSM tiles.
  const osm = new TileLayer({ className: 'ol-layer osm-layer', properties: { id: 'osm' }, source: new OSM(), visible: false });

  // Cadastre: transparent PNGs (grey buildings, black parcel lines). The dark-UI filter
  // (styles.css, .kataster-layer) turns the lines light.
  const kataster = new LayerGroup({
    properties: { id: 'kataster' },
    visible: false,
    layers: LGL_KATASTER_WMS.map(
      (w) =>
        new TileLayer({
          className: 'ol-layer kataster-layer',
          maxResolution: KATASTER_MAX_RESOLUTION,
          source: new TileWMS({
            url: w.url,
            params: { LAYERS: w.layer, FORMAT: 'image/png', TRANSPARENT: true, VERSION: '1.3.0', STYLES: '' },
            projection: MAP_CRS,
            tileGrid: aerialTileGrid(),
            crossOrigin: 'anonymous',
            attributions: katasterAttribution(),
            transition: 0,
          }),
        }),
    ),
  });

  const overlays = Object.fromEntries(
    VECTOR_OVERLAYS.map((id) => [id, new VectorLayer({ properties: { id }, source: new VectorSource() })]),
  ) as Record<VectorOverlayId, VectorLayer<VectorSource>>;
  // Tents, pitches and stands; redrawn while dragging so moved objects follow the pointer.
  overlays.stands = new VectorLayer({
    properties: { id: 'stands' },
    source: new VectorSource(),
    style: footprintStyle(() => useLayerSettings.getState().overlays.labels),
    updateWhileInteracting: true,
    updateWhileAnimating: true,
  });
  overlays.fences = new VectorLayer({
    properties: { id: 'fences' },
    source: new VectorSource(),
    updateWhileInteracting: true,
    updateWhileAnimating: true,
  });

  for (const id of ['power', 'water', 'safety'] as const) {
    overlays[id] = new VectorLayer({ properties: { id }, source: new VectorSource(), updateWhileInteracting: true, updateWhileAnimating: true });
  }

  return {
    base: { aerial, osm, kataster },
    overlays,
    all: [aerial, osm, kataster, overlays.stands, overlays.items, overlays.fences, overlays.water, overlays.power, overlays.safety],
  };
}
