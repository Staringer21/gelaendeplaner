import { useMemo, useState } from 'react';
import { chainOf, chainPoints } from '../domain/fences/chains';
import { projectShapeIndex } from '../domain/footprints/shapes';
import { networkIndex } from '../domain/network/graph';
import { buildReports } from '../domain/reports/reports';
import type { Cell, Column, Report, ReportId, RowRef } from '../domain/reports/table';
import type { Project, Vec2 } from '../domain/types';
import { reportCsv } from '../io/export/csv';
import { fitPoints } from '../map/mapBridge';
import { closeReports } from '../store/route';
import { useProjectStore } from '../store/projectStore';
import { targetForFootprint, useSelection, type Target } from '../store/selection';
import { fileSlug } from '../io/projectFile';
import { downloadBlob } from './download';
import { showNotice } from './notices';

const display = (v: Cell, c: Column) =>
  v === null
    ? ''
    : typeof v === 'number'
      ? v.toLocaleString('de-DE', { minimumFractionDigits: c.digits ?? 0, maximumFractionDigits: c.digits ?? 0 })
      : v;

/** Map target and points of a report row, for "Auf der Karte zeigen". */
function locate(project: Project, ref: RowRef): { target: Target; points: Vec2[] } | null {
  const shapes = projectShapeIndex(project);
  switch (ref.type) {
    case 'stand': {
      const stand = project.stands.find((s) => s.id === ref.id);
      if (!stand) return null;
      return { target: { type: 'stand', id: stand.id }, points: stand.footprintIds.flatMap((id) => shapes.byId.get(id)?.corners ?? []) };
    }
    case 'footprint':
      return { target: targetForFootprint(project, ref.id), points: shapes.byId.get(ref.id)?.corners ?? [] };
    case 'node': {
      const at = networkIndex(project).positions.get(ref.id);
      return { target: { type: 'node', id: ref.id }, points: at ? [at] : [] };
    }
    case 'segment':
      return { target: { type: 'segment', id: ref.id }, points: networkIndex(project).routes.get(ref.id) ?? [] };
    case 'fence': {
      const chain = chainOf(project, ref.id);
      return chain ? { target: { type: 'fence', id: chain.id }, points: chainPoints(project, chain) } : null;
    }
  }
}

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
        <h2>Auswertungen</h2>
        <div className="props-actions">
          <button type="button" onClick={() => void zip('reports')} title="Alle Listen als CSV-Dateien in einer ZIP-Datei">
            Alle Listen (ZIP)
          </button>
          <button
            type="button"
            onClick={() => void zip('qgis')}
            title="GeoJSON-Ebenen, QGIS-Projekt mit Drucklayout und Atlas, alle Listen"
          >
            Export für QGIS (ZIP)
          </button>
          <button type="button" className="primary" onClick={closeReports}>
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
              className={`tab${r.id === report.id ? ' is-active' : ''}`}
              onClick={() => setActive(r.id)}
            >
              {r.title}
            </button>
          ))}
        </nav>
        <section className="reports-body" aria-label={report.title} data-testid={`report-${report.id}`}>
          <div className="reports-head">
            <h3>{report.title}</h3>
            <button type="button" onClick={() => csv(report)}>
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
            <p className="hint">Planungshilfe: Die Lastrechnung ersetzt keine Prüfung durch eine Elektrofachkraft.</p>
          )}
        </section>
      </div>
    </main>
  );
}
