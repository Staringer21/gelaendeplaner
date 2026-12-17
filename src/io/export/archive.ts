import { strToU8, zipSync, type Zippable } from 'fflate';
import { buildReports } from '../../domain/reports/reports';
import type { Project } from '../../domain/types';
import { reportCsv } from './csv';
import { EXPORT_LAYERS, exportLayers } from './geojson';
import { qgisProject } from './qgis';

/** All reports as CSV files in one ZIP. */
export function reportsZip(project: Project): Uint8Array {
  const files: Zippable = {};
  for (const r of buildReports(project)) files[`${r.file}.csv`] = strToU8(reportCsv(r));
  return zipSync(files);
}

const README = (project: Project, date: string) => `Festival-Geländeplaner – Export für QGIS
Projekt: ${project.name}
Stand: ${date}

Inhalt
- festplan.qgz: QGIS-Projekt (QGIS 3.40 LTR oder neuer) mit Stilen, Beschriftungen,
  Drucklayout „Gesamtplan“ (A3 quer) und „Atlas Stände“ (A4 quer, eine Seite je
  benanntem Stand und je Bühne). Es bindet die GeoJSON-Dateien aus diesem Ordner
  relativ ein; alle Dateien müssen nebeneinander liegen.
- *.geojson: eine Datei je Ebene, Koordinaten in EPSG:25832 (ETRS89 / UTM 32N):
  planbereich (Umriss für den Gesamtplan), flaechen (Zelte, Stellplätze,
  Bühnenflächen, Sonderbauten), staende (Umrisse der Stände und Bühnen), items,
  zaun_elemente, zaun_fuesse, strom_kabel, strom_knoten, wasser_schlaeuche,
  wasser_knoten.
- csv/: alle Auswertungen als CSV (Semikolon, Dezimalkomma).

Aktualisieren: Einen neuen Export in denselben Ordner entpacken und die
GeoJSON-Dateien ersetzen; ein angepasstes QGIS-Projekt behält dabei seine
Einstellungen.

Luftbild: © LGL-BW, Datenlizenz Deutschland – Namensnennung – Version 2.0
(www.lgl-bw.de). Der Quellenvermerk steht in beiden Layouts.
`;

/**
 * Export for QGIS: GeoJSON layers, the QGIS project template, the CSV reports and a short
 * read-me, in one ZIP (PLAN, "Export nach QGIS").
 */
export function qgisZip(project: Project, now = new Date()): Uint8Array {
  const layers = exportLayers(project);
  const files: Zippable = {};
  for (const id of EXPORT_LAYERS) files[`${id}.geojson`] = strToU8(JSON.stringify(layers[id]));
  // A .qgz is itself a ZIP holding the .qgs project file.
  files['festplan.qgz'] = zipSync({ 'festplan.qgs': strToU8(qgisProject(project.name)) });
  for (const r of buildReports(project)) files[`csv/${r.file}.csv`] = strToU8(reportCsv(r));
  const date = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  files['LIESMICH.txt'] = strToU8(README(project, date).replace(/\n/g, '\r\n'));
  return zipSync(files);
}
