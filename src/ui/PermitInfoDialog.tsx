import { useState, type FormEvent } from 'react';
import type { PermitInfo } from '../domain/types';
import { updatePermitInfo } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { Dialog } from './Dialog';
import { formatDecimal, parseDecimal } from './names';
import { InfoHint } from './InfoHint';

type TextKey = Exclude<keyof PermitInfo, 'visitors' | 'staff' | 'fenceHeight'>;

const TEXT_FIELDS: [TextKey, string, string][] = [
  ['eventName', 'Veranstaltung', 'z. B. Straussifestival 2027'],
  ['eventDate', 'Datum der Veranstaltung', 'z. B. 12.–14.06.2027'],
  ['venue', 'Veranstaltungsort', 'z. B. Innenhof Straussäcker'],
  ['address', 'Adresse', 'Straße Nr., PLZ Ort'],
  ['parcel', 'Flurstück', 'z. B. 4400/5'],
];
const AUTHOR_FIELDS: [TextKey, string, string][] = [
  ['authorName', 'Name', 'Planersteller oder Verein'],
  ['authorAddress', 'Anschrift', 'Straße Nr., PLZ Ort'],
  ['authorPhone', 'Telefon', ''],
  ['authorEmail', 'E-Mail', ''],
];

const countText = (n: number | undefined) => (n === undefined ? '' : String(n));
const parseCount = (t: string): number | undefined | null => {
  const s = t.trim().replace(/\./g, '');
  if (s === '') return undefined;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/** Planetikett: the title block data of all plan sheets (docs/Genehmigungsplan.md, section 5). */
export function PermitInfoDialog({ onClose }: { onClose: () => void }) {
  const info = useProjectStore((s) => s.project!.permit.info);
  const readOnly = useProjectStore((s) => s.readOnly);
  const [text, setText] = useState(() => Object.fromEntries([...TEXT_FIELDS, ...AUTHOR_FIELDS].map(([k]) => [k, info[k]])) as Record<TextKey, string>);
  const [visitors, setVisitors] = useState(countText(info.visitors));
  const [staff, setStaff] = useState(countText(info.staff));
  const [fence, setFence] = useState(formatDecimal(info.fenceHeight));
  const [error, setError] = useState<string | null>(null);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const v = parseCount(visitors);
    const s = parseCount(staff);
    const h = parseDecimal(fence);
    if (v === null || s === null) return setError('Personenzahlen als ganze Zahlen angeben (oder leer lassen).');
    if (!Number.isFinite(h) || h < 0.5 || h > 5) return setError('Zaunhöhe zwischen 0,5 und 5 m angeben.');
    const trimmed = Object.fromEntries(Object.entries(text).map(([k, val]) => [k, val.trim()])) as Record<TextKey, string>;
    updatePermitInfo({ ...trimmed, visitors: v, staff: s, fenceHeight: h });
    onClose();
  };

  const input = ([key, label, placeholder]: [TextKey, string, string]) => (
    <label key={key}>
      {label}
      <input value={text[key]} placeholder={placeholder} onChange={(e) => setText({ ...text, [key]: e.target.value })} />
    </label>
  );

  return (
    <Dialog title="Planetikett" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <fieldset className="read-only-guard form" disabled={readOnly}>
          <InfoHint>
            Steht im Schriftfeld jedes Plans. Personenzahlen: beantragte Besucher und weitere Mitwirkende (Helfer, Ordner, Veranstalter). Das
            Standpersonal trägst du je Stand, Bühne oder Fläche ein; der Plan zählt alles zusammen.
          </InfoHint>
          {TEXT_FIELDS.map(input)}
          <div className="form-row form-row--3">
            <label>
              Besucher
              <input inputMode="numeric" value={visitors} onChange={(e) => setVisitors(e.target.value)} />
            </label>
            <label>
              Weitere Mitwirkende
              <input inputMode="numeric" value={staff} onChange={(e) => setStaff(e.target.value)} />
            </label>
            <label>
              Zaunhöhe (m)
              <input inputMode="decimal" value={fence} onChange={(e) => setFence(e.target.value)} />
            </label>
          </div>
          <h3 className="section-title">Planersteller</h3>
          {AUTHOR_FIELDS.map(input)}
        </fieldset>
        {error && <p className="form-errors" role="alert">{error}</p>}
        <div className="dialog-actions">
          <span className="spacer" />
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Abbrechen
          </button>
          {!readOnly && (
            <button type="submit" className="btn btn--primary">
              Übernehmen
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
