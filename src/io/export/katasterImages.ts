import { PERMIT } from '../../domain/config';
import { basemapTiles } from '../../domain/permit/sheet';
import type { PlanSheet } from '../../domain/types';
import { LGL_KATASTER_WMS } from '../lglServices';
import type { BasemapImage } from './permitPdf';

/**
 * Largest image side requested. The service labels every image on its own, so few large images
 * repeat parcel numbers less; 4000 px stays under the canvas limit of mobile Safari (16.7 MP).
 */
const MAX_PX = 4000;

/** Pale background (docs/Genehmigungsplan.md, section 7): buildings and parcel lines faded on white. */
const OPACITY = [0.45, 0.7] as const;

function getMapUrl(service: (typeof LGL_KATASTER_WMS)[number], extent: number[], width: number, height: number, dpi: number): string {
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: service.layer,
    STYLES: '',
    CRS: 'EPSG:25832',
    BBOX: extent.join(','),
    WIDTH: String(width),
    HEIGHT: String(height),
    FORMAT: 'image/png',
    TRANSPARENT: 'true',
    // Line widths and parcel numbers at print size (GeoServer and MapServer spellings).
    FORMAT_OPTIONS: `dpi:${dpi}`,
    MAP_RESOLUTION: String(dpi),
    DPI: String(dpi),
  });
  return `${service.url}?${params}`;
}

async function loadImage(url: string, signal?: AbortSignal): Promise<ImageBitmap> {
  const res = await fetch(url, { signal, mode: 'cors' });
  if (!res.ok) throw new Error(`WMS ${res.status}`);
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) throw new Error(`WMS answered ${blob.type}`);
  return createImageBitmap(blob);
}

/**
 * The cadastre under a sheet's map field, as JPEG tiles ready for the PDF. Throws if a service
 * does not answer; the caller then prints without background and says so.
 */
export async function loadKatasterImages(sheet: PlanSheet, signal?: AbortSignal, dpi: number = PERMIT.basemapDpi): Promise<BasemapImage[]> {
  const out: BasemapImage[] = [];
  for (const tile of basemapTiles(sheet, dpi, MAX_PX)) {
    const layers = await Promise.all(LGL_KATASTER_WMS.map((s) => loadImage(getMapUrl(s, tile.extent, tile.width, tile.height, dpi), signal)));
    const canvas = document.createElement('canvas');
    canvas.width = tile.width;
    canvas.height = tile.height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tile.width, tile.height);
    layers.forEach((img, i) => {
      ctx.globalAlpha = OPACITY[i] ?? 1;
      ctx.drawImage(img, 0, 0, tile.width, tile.height);
      img.close();
    });
    out.push({ rect: tile.rect, jpeg: canvas.toDataURL('image/jpeg', 0.85) });
    canvas.width = 0; // free the pixels right away (large sheets)
  }
  return out;
}
