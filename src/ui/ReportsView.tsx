import { useMemo, useState } from 'react';
import { ArrowLeft, Download, FileArchive, Map as MapIcon } from 'lucide-react';
import { buildReports } from '../domain/reports/reports';
import type { Cell, Column, Report, ReportId, RowRef } from '../domain/reports/table';
import { reportCsv } from '../io/export/csv';
import { fitPoints } from '../map/mapBridge';
import { closeReports } from '../store/route';
import { useProjectStore } from '../store/projectStore';
import { useSelection } from '../store/selection';
import { locate } from './locate';
import { fileSlug } from '../io/projectFile';
import { downloadBlob } from './download';
import { showNotice } from './notices';
import { ICON } from './libraryStore';
import { InfoHint } from './InfoHint';

const display = (v: Cell, c: Column) =>
  v === null
    ? ''
    : typeof v === 'number'
      ? v.toLocaleString('de-DE', { minimumFractionDigits: c.digits ?? 0, maximumFractionDigits: c.digits ?? 0 })
      : v;

/** Full-screen reports with CSV downloads and the QGIS export (PLAN, "Auswertungen"). */
export function ReportsView() {
  const project = useProjectStore((s) => s.project)!;
  const reports = useMemo(() => buildReports(project), [project]);
  const [active, setActive] = useState<ReportId>('stands');
  const report = reports.find((r) => r.id === active) ?? reports[0]!;
  const slug = fileSlug(project.name);

  const show = (ref: RowRef) => {
    const hit = locate(project, ref);
    if (!hit) return;
    closeReports();
    useSelection.getState().set([hit.target]);
    // The map mounts after the view switch; zoom once it is there.
    setTimeout(() => fitPoints(hit.points), 100);
  };

  const csv = (r: Report) => downloadBlob(`${slug}-${r.file}.csv`, new Blob([reportCsv(r)], { type: 'text/csv;charset=utf-8' }));

  const zip = async (kind: 'reports' | 'qgis') => {
    try {
      // The export code (with the QGIS template) loads on demand.
      const { qgisZip, reportsZip } = await import('../io/export/archive');
      const bytes = kind === 'reports' ? reportsZip(project) : qgisZip(project);
      downloadBlob(`${slug}-${kind === 'reports' ? 'auswertungen' : 'qgis'}.zip`, new Blob([bytes as BlobPart], { type: 'application/zip' }));
    } catch (err) {
      console.error(err);
      showNotice({ kind: 'error', text: 'Der Export ist fehlgeschlagen.' });
    }
  };

  return (
    <main className="main reports-main">
      <div className="editor-bar">
        <h2 className="h-section">Auswertungen</h2>
        <div className="props-actions">
          <button type="button" className="btn btn--ghost" onClick={() => void zip('reports')} title="Alle Listen als CSV-Dateien in einer ZIP-Datei">
            <FileArchive {...ICON} />
            Alle Listen (ZIP)
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => void zip('qgis')}
            title="GeoJSON-Ebenen, QGIS-Projekt mit Drucklayout und Atlas, alle Listen"
          >
            <MapIcon {...ICON} />
            Export für QGIS (ZIP)
          </button>
          <button type="button" className="btn btn--primary" onClick={closeReports}>
            <ArrowLeft {...ICON} />
            Zurück zur Karte
          </button>
        </div>
      </div>
      <div className="reports">
        <nav className="reports-nav" role="tablist" aria-label="Auswertungen">
          {reports.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={r.id === report.id}
              className="reports-nav__item"
              onClick={() => setActive(r.id)}
            >
              {r.title}
            </button>
          ))}
        </nav>
        <section className="reports-body" aria-label={report.title} data-testid={`report-${report.id}`}>
          <div className="reports-head">
            <h3>{report.title}</h3>
            <button type="button" className="btn btn--ghost" onClick={() => csv(report)}>
              <Download {...ICON} />
              CSV herunterladen
            </button>
          </div>
          {report.tables.map((t) => (
            <div key={t.title} className="report-table">
              {report.tables.length > 1 && <h4>{t.title}</h4>}
              {t.rows.length === 0 ? (
                <p className="muted">{t.empty}</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      {t.columns.map((c, i) => (
                        <th key={i} className={c.numeric ? 'num' : undefined}>
                          {c.label}
                        </th>
                      ))}
                      <th aria-label="Auf der Karte" />
                    </tr>
                  </thead>
                  <tbody>
                    {t.rows.map((row, i) => (
                      <tr key={i} className={row.total ? 'total' : undefined}>
                        {row.cells.map((v, j) => (
                          <td key={j} className={t.columns[j]?.numeric ? 'num' : undefined}>
                            {display(v, t.columns[j]!)}
                          </td>
                        ))}
                        <td>
                          {row.ref && (
                            <button type="button" className="link" onClick={() => show(row.ref!)} title="Auf der Karte zeigen">
                              Karte
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
          {(report.id === 'power' || report.id === 'cables') && (
            <InfoHint>Planungshilfe: Die Lastrechnung ersetzt keine Prüfung durch eine Elektrofachkraft.</InfoHint>
          )}
        </section>
      </div>
    </main>
  );
}
