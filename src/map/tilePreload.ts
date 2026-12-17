import type OlMap from 'ol/Map';
import type TileLayer from 'ol/layer/Tile';
import type TileWMS from 'ol/source/TileWMS';
import type { Extent } from '../domain/planExtent';

/** Coarsest level fetched for offline use: overview of the site (m per pixel). */
const COARSEST = 2;
/** Rough size of one 512 px aerial JPEG tile, for the estimate shown before loading. */
export const TILE_MB = 0.07;

/**
 * URLs of the aerial tiles covering an extent, from about 2 m/px down to the finest level, exactly
 * as the map requests them (so the service worker cache serves the map later).
 */
export function aerialTileUrls(map: OlMap, extent: Extent): string[] {
  const layer = map
    .getLayers()
    .getArray()
    .find((l) => l.get('id') === 'aerial') as TileLayer<TileWMS> | undefined;
  const source = layer?.getSource();
  const grid = source?.getTileGrid();
  const projection = source?.getProjection();
  if (!source || !grid || !projection) return [];
  const urlOf = source.getTileUrlFunction();
  const ratio = window.devicePixelRatio || 1;
  const urls = new Set<string>();
  grid.getResolutions().forEach((resolution, z) => {
    if (resolution > COARSEST) return;
    grid.forEachTileCoord(extent, z, (coord) => {
      const url = urlOf(coord, ratio, projection);
      if (url) urls.add(url);
    });
  });
  return [...urls];
}

/** Fetches the tiles a few at a time; the service worker keeps them for offline use. */
export async function preloadTiles(
  urls: string[],
  onProgress: (done: number, failed: number) => void,
  signal: AbortSignal,
  concurrency = 6,
): Promise<{ done: number; failed: number }> {
  let next = 0;
  let done = 0;
  let failed = 0;
  const worker = async () => {
    while (next < urls.length && !signal.aborted) {
      const url = urls[next++]!;
      try {
        const res = await fetch(url, { mode: 'cors', signal });
        await res.blob();
        if (!res.ok) failed++;
      } catch {
        if (signal.aborted) return;
        failed++;
      }
      done++;
      onProgress(done, failed);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return { done, failed };
}
