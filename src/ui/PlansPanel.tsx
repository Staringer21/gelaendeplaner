import { useEffect, useState } from 'react';
import { FileDown, Focus, Plus, ScanSearch, Tag, Trash2 } from 'lucide-react';
import { PERMIT } from '../domain/config';
import { contentOutside, fitSheetToContent, PAPER_FORMATS, scaleLabel, scaleWarning, SHEET_KIND_LABEL, sheetCorners } from '../domain/permit/sheet';
import type { PaperOrientation, PlanSheet, SheetBasemap, SheetKind } from '../domain/types';
import { fileSlug } from '../io/projectFile';
import { katasterSourceText } from '../io/lglServices';
import { fitPoints } from '../map/mapBridge';
import { useTools } from '../map/tools/toolStore';
import { addPlanSheet, deletePlanSheet, updatePlanSheet } from '../store/commands';
import { activeSheet, usePlans } from '../store/plans';
import { useProjectStore } from '../store/projectStore';
import { CommitInput } from './CommitInput';
import { downloadBlob } from './download';
import { openPreviewTab, showPdfPreview } from './pdfPreview';
import { ICON } from './libraryStore';
import { showNotice } from './notices';
import { PermitInfoDialog } from './PermitInfoDialog';
import { InfoHint } from './InfoHint';

const ORIENTATION: [PaperOrientation, string][] = [
  ['landscape', 'Quer'],
  ['portrait', 'Hoch'],
];
const BASEMAP: [SheetBasemap, string, string][] = [
  ['kataster', 'Kataster', 'Gebäude und Flurstücke des LGL, blass im Hintergrund'],
  ['none', 'Ohne', 'Nur die Planinhalte auf Weiß'],
];

/** Pill group with radio semantics (one choice). */
function Pills<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string, string?][]; onChange: (v: T) => void }) {
  return (
    <div className="pill-group" role="radiogroup" aria-label={label}>
      {options.map(([v, text, title]) => (
        <button key={String(v)} type="button" className="pill" role="radio" aria-checked={value === v} title={title} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * "Pläne" tab: plan sheets for the permit application (docs/Genehmigungsplan.md). The open
 * sheet's frame is shown on the map and can be dragged there; "PDF erstellen" prints it to scale.
 */
export function PlansPanel() {
  const project = useProjectStore((s) => s.project)!;
  const readOnly = useProjectStore((s) => s.readOnly);
  const activeId = usePlans((s) => s.activeId);
  const [infoOpen, setInfoOpen] = useState(false);
  const sheets = project.permit.sheets;
  const sheet = activeSheet(project, activeId);

  // While the tab is open, the map tool moves the plan frame.
  useEffect(() => {
    useTools.getState().sheet();
    return () => {
      if (useTools.getState().tool.name === 'sheet') useTools.getState().select();
    };
  }, []);

  const add = (kind: SheetKind) => {
    const id = addPlanSheet(kind);
    if (!id) return;
    usePlans.getState().setActive(id);
    const created = useProjectStore.getState().project?.permit.sheets.find((s) => s.id === id);
    if (created) fitPoints(sheetCorners(created), [40, 40, 40, 40]);
  };

  return (
    <div className="plans">
      <InfoHint>Maßstäbliche Pläne für den Antrag nach Versammlungsstättenverordnung. Den Rahmen auf der Karte ziehen, um den Ausschnitt zu wählen.</InfoHint>
      <fieldset className="read-only-guard plans__new" disabled={readOnly}>
        <button type="button" className="btn" onClick={() => add('belegung')} title="Belegungs- und Rettungswegeplan, mindestens 1:200">
          <Plus {...ICON} />
          Belegungsplan
        </button>
        <button type="button" className="btn" onClick={() => add('aussen')} title="Außenanlagenplan 1:500 mit Zufahrten und Rettungswegen im Freien">
          <Plus {...ICON} />
          Außenanlagenplan
        </button>
      </fieldset>

      {sheets.length > 0 && (
        <ul className="plans__list" aria-label="Planblätter">
          {sheets.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="plans__sheet"
                aria-pressed={s.id === sheet?.id}
                onClick={() => {
                  usePlans.getState().setActive(s.id);
                  fitPoints(sheetCorners(s), [40, 40, 40, 40]);
                }}
              >
                <span className="plans__sheet-name">{s.name}</span>
                <span className="muted">
                  {scaleLabel(s)} · {s.orientation === 'landscape' ? 'quer' : 'hoch'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {sheet && <SheetForm key={sheet.id} sheet={sheet} readOnly={readOnly} />}

      <button type="button" className="btn btn--ghost plans__info" onClick={() => setInfoOpen(true)} title="Veranstaltung, Ort, Personenzahlen und Planersteller für das Schriftfeld aller Pläne">
        <Tag {...ICON} />
        Planetikett bearbeiten …
      </button>
      {infoOpen && <PermitInfoDialog onClose={() => setInfoOpen(false)} />}
    </div>
  );
}

function SheetForm({ sheet, readOnly }: { sheet: PlanSheet; readOnly: boolean }) {
  const project = useProjectStore((s) => s.project)!;
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<PlanSheet>, label?: string) => updatePlanSheet(sheet.id, patch, label);
  const warning = scaleWarning(sheet);
  const outside = contentOutside(project, sheet);
  const presets = PERMIT.scalePresets as readonly number[];

  const exportPdf = async () => {
    // Open the preview tab now, inside the click: later the popup blocker would stop it.
    const tab = openPreviewTab();
    setBusy(true);
    try {
      const [{ permitPdf }, { loadKatasterImages }] = await Promise.all([import('../io/export/permitPdf'), import('../io/export/katasterImages')]);
      let printed = sheet;
      let basemap: Awaited<ReturnType<typeof loadKatasterImages>> = [];
      if (sheet.basemap === 'kataster') {
        try {
          basemap = await loadKatasterImages(sheet);
        } catch (err) {
          console.error(err);
          printed = { ...sheet, basemap: 'none' };
          showNotice({ kind: 'error', text: 'Das Kataster ließ sich nicht laden. Der Plan wurde ohne Plangrundlage erstellt.' });
        }
      }
      const bytes = permitPdf({
        project,
        sheet: printed,
        basemap,
        basemapNote: printed.basemap === 'kataster' ? katasterSourceText() : null,
        createdAt: new Date(),
      });
      const fileName = `${fileSlug(project.name)}-${fileSlug(sheet.name)}-v${fileSlug(sheet.version)}.pdf`;
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      if (tab && !tab.closed) {
        showPdfPreview(tab, fileName, blob);
      } else {
        downloadBlob(fileName, blob);
        showNotice({ kind: 'info', text: 'Der Browser hat den Vorschau-Tab blockiert. Das PDF wurde direkt heruntergeladen.' });
      }
    } catch (err) {
      tab?.close();
      console.error(err);
      showNotice({ kind: 'error', text: 'Das PDF konnte nicht erstellt werden.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="plans__sheet-form" aria-label="Planblatt">
      <fieldset className="read-only-guard plans__form" disabled={readOnly}>
        <label className="field">
          Planname
          <CommitInput key={sheet.name} className="input" value={sheet.name} label="Planname" onCommit={(t) => (t.trim() ? set({ name: t.trim() }) : false)} />
        </label>
        <label className="field">
          Art
          <select className="input" value={sheet.kind} onChange={(e) => set({ kind: e.target.value as SheetKind })}>
            {(Object.keys(SHEET_KIND_LABEL) as SheetKind[]).map((k) => (
              <option key={k} value={k}>
                {SHEET_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          Papier
          <div className="plans__row">
            <select className="input" aria-label="Papierformat" value={sheet.paper} onChange={(e) => set({ paper: e.target.value as PlanSheet['paper'] })}>
              {PAPER_FORMATS.map((p) => (
                <option key={p} value={p}>
                  DIN {p}
                </option>
              ))}
            </select>
            <Pills label="Ausrichtung" value={sheet.orientation} options={ORIENTATION} onChange={(orientation) => set({ orientation })} />
          </div>
        </div>
        <div className="field">
          Maßstab
          <div className="plans__row">
            <span className="plans__scale-prefix">1 :</span>
            <CommitInput
              key={sheet.scale}
              className="input plans__scale"
              value={String(sheet.scale)}
              label="Maßstabszahl"
              inputMode="decimal"
              onCommit={(t) => {
                const n = Math.round(Number(t.replace(/\./g, '').replace(',', '.')));
                if (!Number.isFinite(n) || n < 50 || n > 5000) return false;
                set({ scale: n }, 'Maßstab ändern');
              }}
            />
          </div>
          <Pills label="Übliche Maßstäbe" value={sheet.scale} options={presets.map((n) => [n, `1:${n}`] as [number, string])} onChange={(scale) => set({ scale }, 'Maßstab ändern')} />
        </div>
        {warning && <p className="alert alert--warn">{warning}</p>}
        {outside && (
          <p className="alert alert--warn">
            Teile des Plans liegen außerhalb des Rahmens.
            <button type="button" className="btn btn--ghost" onClick={() => set(fitSheetToContent(project, sheet), 'Planblatt einpassen')}>
              <ScanSearch {...ICON} />
              Einpassen
            </button>
          </p>
        )}
        <div className="field">
          Plangrundlage
          <Pills label="Plangrundlage" value={sheet.basemap} options={BASEMAP} onChange={(basemap) => set({ basemap })} />
        </div>
        <div className="plans__row">
          <label className="field">
            Version
            <CommitInput key={sheet.version} className="input" value={sheet.version} label="Version" onCommit={(t) => (t.trim() ? set({ version: t.trim() }) : false)} />
          </label>
          <label className="field">
            Datum
            <input className="input" type="date" value={sheet.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
          </label>
        </div>
        <label className="field">
          Änderungen (eine je Zeile)
          <ChangesInput key={sheet.changes} value={sheet.changes} onCommit={(changes) => set({ changes })} />
        </label>
      </fieldset>
      <div className="plans__actions">
        <button
          type="button"
          className="btn btn--primary"
          disabled={busy}
          onClick={() => void exportPdf()}
          title="Maßstäbliches PDF mit Legende, Aufbautenliste und Planetikett: öffnet sich als Vorschau in einem neuen Tab, dort lässt es sich herunterladen"
        >
          <FileDown {...ICON} />
          {busy ? 'PDF wird erstellt …' : 'PDF-Vorschau'}
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => fitPoints(sheetCorners(sheet), [40, 40, 40, 40])} title="Karte auf den Rahmen dieses Plans zoomen">
          <Focus {...ICON} />
          Rahmen zeigen
        </button>
        {!readOnly && (
          <button type="button" className="btn btn--ghost plans__delete" onClick={() => deletePlanSheet(sheet.id)}>
            <Trash2 {...ICON} />
            Planblatt löschen
          </button>
        )}
      </div>
    </section>
  );
}

/** Multi-line text that commits on blur (one undo step). */
function ChangesInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <textarea
      className="input plans__changes"
      rows={3}
      value={text}
      placeholder="z. B. 2: Bühne nach Norden verschoben"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onCommit(text)}
    />
  );
}
