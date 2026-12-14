const de = (digits: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const metres = de(2);
const integer = de(0);

/** EPSG:25832 coordinate as "E 513.224,12 · N 5.402.838,00". */
export const formatCoordinate = ([e, n]: [number, number]) => `E ${metres.format(e)} · N ${metres.format(n)}`;

export const formatResolution = (r: number) => `${(r < 0.1 ? de(3) : de(2)).format(r)} m/px`;

export const formatScale = (denominator: number) => `1:${integer.format(Math.round(denominator))}`;

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
