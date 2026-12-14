import { register } from 'ol/proj/proj4';
import { get as getProjection, type Projection } from 'ol/proj';
import proj4 from 'proj4';

export const MAP_CRS = 'EPSG:25832';

/**
 * Extent used for tile grids and raster reprojection: UTM zone 32 around Germany
 * (covers Baden-Württemberg with plenty of margin).
 */
export const MAP_EXTENT: [number, number, number, number] = [100000, 5000000, 1000000, 6200000];

let projection: Projection | undefined;

/** Registers EPSG:25832 (ETRS89 / UTM 32N) with proj4 and OpenLayers once and returns it. */
export function getMapProjection(): Projection {
  if (projection) return projection;
  proj4.defs(MAP_CRS, '+proj=utm +zone=32 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs');
  register(proj4);
  const p = getProjection(MAP_CRS);
  if (!p) throw new Error(`${MAP_CRS} could not be registered`);
  p.setExtent(MAP_EXTENT);
  projection = p;
  return p;
}

/** WGS84 lon/lat -> EPSG:25832 metres (used for GPS positions from stage 10 on). */
export function lonLatToMap(lon: number, lat: number): [number, number] {
  getMapProjection();
  const [x, y] = proj4('EPSG:4326', MAP_CRS, [lon, lat]);
  return [x!, y!];
}
