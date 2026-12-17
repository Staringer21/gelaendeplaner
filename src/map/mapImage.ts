import type OlMap from 'ol/Map';

export interface MapImageInfo {
  title: string;
  /** e.g. "17.12.2026" */
  date: string;
  /** Source note of the background map, if one is shown. */
  attribution: string | null;
}

/** Height of the caption band below the map, in CSS pixels. */
const FOOTER = 46;

/** Round scale bar length (1, 2, 5 × 10^n m) of at most `maxPx` pixels. */
export function scaleBarLength(resolution: number, maxPx = 120): number {
  const max = resolution * maxPx;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [5, 2, 1].find((f) => f * power <= max) ?? 1;
  return step * power;
}

const formatMetres = (m: number) => `${m.toLocaleString('de-DE')} m`;

/**
 * The visible map as PNG, with a caption band: title, date, scale bar and the background's source note.
 * Composes the layer canvases once the map has finished rendering (all tiles loaded or failed).
 */
export function renderMapImage(map: OlMap, info: MapImageInfo, timeoutMs = 20000): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('map did not finish rendering')), timeoutMs);
    map.once('rendercomplete', () => {
      clearTimeout(timer);
      try {
        compose(map, info).toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no image'))), 'image/png');
      } catch (err) {
        // A tainted canvas (tiles without CORS headers) cannot be read.
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    map.renderSync();
  });
}

function compose(map: OlMap, info: MapImageInfo): HTMLCanvasElement {
  const size = map.getSize() ?? [0, 0];
  const width = size[0] ?? 0;
  const height = size[1] ?? 0;
  const ratio = window.devicePixelRatio || 1;
  const out = document.createElement('canvas');
  out.width = Math.round(width * ratio);
  out.height = Math.round((height + FOOTER) * ratio);
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);

  const layerCanvases = map.getViewport()?.querySelectorAll<HTMLCanvasElement>('.ol-layer canvas, canvas.ol-layer') ?? [];
  for (const canvas of Array.from(layerCanvases)) {
    if (canvas.width === 0) continue;
    const parent = canvas.parentElement;
    const opacity = parent?.style.opacity || canvas.style.opacity;
    ctx.globalAlpha = opacity === '' || opacity === undefined ? 1 : Number(opacity);
    const match = /^matrix\(([^(]*)\)$/.exec(canvas.style.transform);
    // Maps canvas pixels to CSS pixels.
    const m = match
      ? match[1]!.split(',').map(Number)
      : [parseFloat(canvas.style.width) / canvas.width, 0, 0, parseFloat(canvas.style.height) / canvas.height, 0, 0];
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m;
    ctx.setTransform(a * ratio, b * ratio, c * ratio, d * ratio, e * ratio, f * ratio);
    const background = parent?.style.backgroundColor;
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(canvas, 0, 0);
  }

  // Caption band, drawn in CSS pixels.
  ctx.globalAlpha = 1;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, height, width, FOOTER);
  ctx.fillStyle = '#d6d9d2';
  ctx.fillRect(0, height, width, 1);
  ctx.fillStyle = '#1f2a24';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText(`${info.title} – Stand ${info.date} · Norden oben`, 10, height + 19);
  if (info.attribution) {
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#6b746e';
    ctx.fillText(info.attribution, 10, height + 37, Math.max(100, width - 180));
  }

  const resolution = map.getView().getResolution();
  if (resolution) {
    const metres = scaleBarLength(resolution);
    const px = metres / resolution;
    const x = width - 14 - px;
    const y = height + 26;
    ctx.fillStyle = '#1f2a24';
    ctx.fillRect(x, y, px, 4);
    ctx.fillRect(x, y - 5, 1.5, 9);
    ctx.fillRect(x + px - 1.5, y - 5, 1.5, 9);
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(formatMetres(metres), x + px / 2, y - 6);
    ctx.textAlign = 'start';
  }
  return out;
}
