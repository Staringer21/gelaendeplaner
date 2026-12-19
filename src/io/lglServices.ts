/**
 * Open-data map services of the LGL Baden-Württemberg (dl-de/by-2-0). Used by the map and by the
 * permit plan PDF, which needs the same cadastre as print background.
 */

/** ALKIS cadastre (INSPIRE services): buildings and parcels with their numbers. Stage 11. */
export const LGL_KATASTER_WMS = [
  { url: 'https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_INSP_BW_Gebaeude_ALKIS', layer: 'BU.Building' },
  { url: 'https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_INSP_BW_Flst_ALKIS', layer: 'alkis:CP.CadastralParcel' },
] as const;

/** Source note of the cadastre as the licence asks for it (holder, year, licence, link). */
export const katasterSourceText = (year = new Date().getFullYear()) =>
  `Kataster: © LGL-BW (${year}) Datenlizenz Deutschland – Namensnennung – Version 2.0, www.lgl-bw.de`;
