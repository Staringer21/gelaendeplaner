import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { fenceMaterial } from '../../domain/fences/material';
import { buildReports } from '../../domain/reports/reports';
import { qgisZip, reportsZip } from './archive';
import { csvCell, reportCsv } from './csv';
import { EXPORT_LAYERS, exportLayers } from './geojson';
import { qgisProject, TITLE_PLACEHOLDER } from './qgis';
import { sampleProject } from '../../domain/sampleProject';

describe('csv', () => {
  it('writes numbers with a decimal comma and quotes where needed', () => {
    expect(csvCell(3.5, { label: '', digits: 2, numeric: true })).toBe('3,50');
    expect(csvCell(12, { label: '' })).toBe('12');
    expect(csvCell(null)).toBe('');
    expect(csvCell('Crêpes; süß')).toBe('"Crêpes; süß"');
    expect(csvCell('Sag "Hallo"')).toBe('"Sag ""Hallo"""');
    // Formula-like text stays text in spreadsheets.
    expect(csvCell('=SUMME(A1)')).toBe("'=SUMME(A1)");
  });

  it('starts with a BOM and uses semicolons and CRLF', () => {
    const report = buildReports(sampleProject()).find((r) => r.id === 'fences')!;
    const csv = reportCsv(report);
    expect(csv.startsWith('\uFEFFZaunzug;Form;Abschnitte;Elemente;Länge (m);')).toBe(true);
    expect(csv).toContain('\r\nZaunzug 1;offen;2;18;63,00;19;1;16;ja;\r\n');
    expect(csv).toContain('\r\nGesamt;;2;18;63,00;19;1;16;;\r\n');
  });
});

describe('geojson', () => {
  const layers = exportLayers(sampleProject());

  it('exports every layer in EPSG:25832', () => {
    expect(Object.keys(layers).sort()).toEqual([...EXPORT_LAYERS].sort());
    for (const id of EXPORT_LAYERS) expect(layers[id].crs.properties.name).toBe('urn:ogc:def:crs:EPSG::25832');
    expect(layers.flaechen.features).toHaveLength(10);
    expect(layers.staende.features.map((f) => f.properties.name)).toEqual(['Crêpes', 'Bierstand', 'Hauptbühne']);
    expect(layers.items.features).toHaveLength(5);
    expect(layers.strom_kabel.features).toHaveLength(7);
    expect(layers.wasser_schlaeuche.features).toHaveLength(2);
    expect(layers.zaun_elemente.features).toHaveLength(18);
  });

  it('closes polygon rings and keeps attributes flat', () => {
    const ring = layers.flaechen.features[0]!.geometry.coordinates[0] as number[][];
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring[4]);
    expect(layers.flaechen.features.find((f) => f.properties.id === 'e1')!.properties).toMatchObject({
      art: 'Sonderbau',
      katalog: 'Eingangsschleuse',
      bezeichnung: 'Eingang Süd',
      pfeil: 1,
    });
    expect(layers.staende.features[2]!.properties).toMatchObject({ art: 'Bühne', verbraucher: 2, leistung_kw: 33 });
    expect(layers.strom_kabel.features[0]!.properties).toMatchObject({ typ: 'CEE 32 A', von: 'Hauptverteiler', nach: 'Ton (Bühne „Hauptbühne“)' });
  });

  it('places the feet counted in the material list', () => {
    const p = sampleProject();
    expect(layers.zaun_fuesse.features).toHaveLength(fenceMaterial(p).total.feet);
  });

  it('frames everything in the plan area', () => {
    const ring = layers.planbereich.features[0]!.geometry.coordinates[0] as [number, number][];
    const [x0, y0] = ring[0]!;
    const [x1, y1] = ring[2]!;
    expect(x0).toBeLessThan(513224 - 35);
    expect(y1).toBeGreaterThan(5402838 + 33);
    expect(x1 - x0).toBeGreaterThan(70);
    expect(y1 - y0).toBeGreaterThan(40);
  });
});

describe('archives', () => {
  it('packs all reports as CSV', () => {
    const files = unzipSync(reportsZip(sampleProject()));
    expect(Object.keys(files).sort()).toEqual(
      ['feuerloescher', 'itemliste', 'kabelliste', 'sonderbauten', 'standliste', 'stromlast', 'wasser', 'zaunmaterial', 'zeltliste'].map((f) => `${f}.csv`),
    );
  });

  it('packs GeoJSON, the QGIS project, the reports and a read-me', () => {
    const files = unzipSync(qgisZip(sampleProject()));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['festplan.qgz', 'LIESMICH.txt', 'csv/standliste.csv', 'flaechen.geojson']));
    const qgs = strFromU8(unzipSync(files['festplan.qgz']!)['festplan.qgs']!);
    expect(qgs).toContain('Sommerfest 2026');
    expect(qgs).not.toContain(TITLE_PLACEHOLDER);
  });

  it('escapes the project name in the QGIS project', () => {
    expect(qgisProject('A & B <C>')).toContain('A &amp; B &lt;C&gt;');
  });
});
