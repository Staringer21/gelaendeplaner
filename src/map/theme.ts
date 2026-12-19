/**
 * Map colours and fonts from the design tokens (src/styles/design-tokens.css, DESIGN.md §5).
 * Read once from CSS on first use so the map follows the tokens; no colour is defined here.
 */
export interface MapTheme {
  bg: string;
  tent: string;
  selected: string;
  stellplatz: string;
  buehne: string;
  sonderbau: string;
  strom: string;
  wasser: string;
  zaun: string;
  label: string;
  halo: string;
  path: string;
  snap: string;
  location: string;
  itemTable: string;
  itemFridge: string;
  itemBox: string;
  itemClearance: string;
  danger: string;
  success: string;
  warn: string;
  muted: string;
  disabled: string;
  surface: string;
  border: string;
  north: string;
  rettungsweg: string;
  signFire: string;
  signInfo: string;
  signHazard: string;
  /** Map labels: Inter 12/500. */
  font: string;
  /** Emphasised labels (stand names, live fence count): Inter 13/600. */
  fontStrong: string;
  /** Small labels (cable lengths, items): Inter 11/500. */
  fontSmall: string;
}

const TOKENS: Record<Exclude<keyof MapTheme, 'font' | 'fontStrong' | 'fontSmall'>, string> = {
  bg: '--map-bg',
  tent: '--map-tent',
  selected: '--map-selected',
  stellplatz: '--map-stellplatz',
  buehne: '--map-buehne',
  sonderbau: '--map-sonderbau',
  strom: '--map-strom',
  wasser: '--map-wasser',
  zaun: '--map-zaun',
  label: '--text',
  halo: '--map-label-halo',
  path: '--map-path',
  snap: '--map-snap',
  location: '--map-location',
  itemTable: '--map-item-table',
  itemFridge: '--map-item-fridge',
  itemBox: '--map-item-box',
  itemClearance: '--map-item-clearance',
  danger: '--danger',
  success: '--success',
  warn: '--accent',
  muted: '--text-muted',
  disabled: '--text-disabled',
  surface: '--surface',
  border: '--border',
  north: '--map-north',
  rettungsweg: '--map-rettungsweg',
  signFire: '--map-sign-fire',
  signInfo: '--map-sign-info',
  signHazard: '--map-sign-hazard',
};

let cache: MapTheme | null = null;

export function mapTheme(): MapTheme {
  if (cache) return cache;
  const css = typeof document === 'undefined' ? null : getComputedStyle(document.documentElement);
  const read = (name: string) => css?.getPropertyValue(name).trim() ?? '';
  const colors = Object.fromEntries(Object.entries(TOKENS).map(([k, name]) => [k, read(name)])) as Omit<
    MapTheme,
    'font' | 'fontStrong' | 'fontSmall'
  >;
  const family = read('--font-ui') || 'sans-serif';
  const theme: MapTheme = {
    ...colors,
    font: `500 12px ${family}`,
    fontStrong: `600 13px ${family}`,
    fontSmall: `500 11px ${family}`,
  };
  // Only keep the result once the tokens are there (they load before the map is created).
  if (theme.tent) cache = theme;
  return theme;
}

/** `#rrggbb` (or `#rgb`) plus opacity as an rgba() string for OpenLayers. */
export function withAlpha(color: string, alpha: number): string {
  let hex = color.replace('#', '');
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  const n = parseInt(hex.slice(0, 6), 16);
  if (!Number.isFinite(n)) return color;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
