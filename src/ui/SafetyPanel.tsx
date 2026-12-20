import { useMemo, type ReactNode } from 'react';
import { personCount, widthProof } from '../domain/safety/capacity';
import { AREA_LABEL, LABEL_SIZE_TEXT, SYMBOLS, type SymbolDef } from '../domain/safety/catalog';
import { isAttachable } from '../domain/safety/attach';
import { safetyPoints } from '../domain/safety/geometry';
import type { PlanLabelSize, SafetyAreaKind } from '../domain/types';
import { fitPoints } from '../map/mapBridge';
import { SafetyTool, sameMode, type SafetyMode } from '../map/tools/SafetyTool';
import { useTools } from '../map/tools/toolStore';
import { updatePermitInfo } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { useSafetyDraft } from '../store/safetyDraft';
import { useSelection } from '../store/selection';
import { CommitInput } from './CommitInput';
import { formatDecimal, formatFixed, formatInteger, parseDecimal } from './names';
import { InfoHint } from './InfoHint';

function useMode(): SafetyMode | null {
  const tool = useTools((s) => s.tool);
  return tool instanceof SafetyTool ? tool.mode : null;
}

function ToolButton({ mode, children, title, className }: { mode: SafetyMode; children: ReactNode; title?: string; className?: string }) {
  const on = sameMode(useMode(), mode);
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      className={`${className ?? ''}${on ? ' is-active' : ''}`.trim() || undefined}
      onClick={() => (on ? useTools.getState().select() : useTools.getState().safety(mode))}
    >
      {children}
    </button>
  );
}

/** Small coloured plate with the sign's code, as on the map. */
export function SignBadge({ def }: { def: SymbolDef }) {
  return (
    <span className={`sign sign--${def.group}`} aria-hidden="true">
      {def.code}
    </span>
  );
}

function WidthField({ label, field }: { label: string; field: 'routeWidth' }) {
  const value = useSafetyDraft((s) => s[field]);
  return (
    <label>
      Breite (m)
      <CommitInput
        key={value}
        label={label}
        inputMode="decimal"
        value={formatDecimal(value)}
        onCommit={(t) => {
          const v = parseDecimal(t);
          if (!(v >= 0.1 && v <= 100)) return false;
          useSafetyDraft.getState().set({ [field]: v });
        }}
      />
    </label>
  );
}

/** Whole number or empty (cleared); undefined means "rejected". */
function parseCount(t: string): number | null | undefined {
  if (!t.trim()) return null;
  const n = Number(t.trim().replace(/\./g, ''));
  return Number.isInteger(n) && n >= 0 && n <= 10_000_000 ? n : undefined;
}

/** Head counts: visitors by hand, Mitwirkende summed from stands and areas plus a surcharge. */
function People() {
  const project = useProjectStore((s) => s.project)!;
  const count = useMemo(() => personCount(project), [project]);
  const info = project.permit.info;
  const commit = (field: 'visitors' | 'staff') => (t: string) => {
    const n = parseCount(t);
    if (n === undefined) return false;
    updatePermitInfo({ [field]: n ?? undefined });
  };
  return (
    <fieldset className="power-form safety-people">
      <legend>Personen</legend>
      <label>
        Besucher
        <CommitInput key={info.visitors ?? ''} label="Besucher" inputMode="decimal" placeholder="Anzahl" value={info.visitors === undefined ? '' : String(info.visitors)} onCommit={commit('visitors')} />
      </label>
      <label title="Mitwirkende, die keinem Stand und keiner Fläche zugeordnet sind (Helfer, Ordner, Veranstalter)">
        Weitere Mitwirkende
        <CommitInput key={info.staff ?? ''} label="Weitere Mitwirkende" inputMode="decimal" placeholder="Anzahl" value={info.staff === undefined ? '' : String(info.staff)} onCommit={commit('staff')} />
      </label>
      <dl className="props safety-people__sum">
        <dt>Mitwirkende an Ständen und Flächen</dt>
        <dd className="num" data-testid="staff-objects">
          {formatInteger(count.staff.objects)}
        </dd>
        <dt>Mitwirkende gesamt</dt>
        <dd className="num" data-testid="staff-total">
          {formatInteger(count.staff.total)}
        </dd>
        <dt>Personen gesamt</dt>
        <dd className="num" data-testid="persons-total">
          <strong>{formatInteger(count.total)}</strong>
        </dd>
      </dl>
      <InfoHint>Mitwirkende je Stand, Bühne oder Fläche trägst du rechts in den Eigenschaften ein.</InfoHint>
    </fieldset>
  );
}

/** Breitennachweis: exits, widths, capacities and the persons assigned to them. */
function WidthProofTable() {
  const project = useProjectStore((s) => s.project)!;
  const proof = useMemo(() => widthProof(project), [project]);
  const pick = (id: string) => {
    const o = project.safety.find((x) => x.id === id);
    if (!o || o.type !== 'exit') return;
    useSelection.getState().set([{ type: 'safety', id }]);
    const points = safetyPoints(project, o);
    if (points.length) fitPoints(points);
  };
  return (
    <section className="safety-proof" aria-label="Breitennachweis">
      <h3 className="section-title">Breitennachweis</h3>
      {proof.rows.length === 0 ? (
        <p className="muted">Noch keine Ausgänge eingezeichnet.</p>
      ) : (
        <table className="load-table" data-testid="width-proof">
          <thead>
            <tr>
              <th>Ausgang</th>
              <th className="num">Breite</th>
              <th className="num">Kapazität</th>
              <th className="num">Personen</th>
            </tr>
          </thead>
          <tbody>
            {proof.rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <button type="button" className="link" onClick={() => pick(r.id)}>
                    {r.name}
                  </button>
                  {r.through.length > 0 && <span className="muted"> · durch Zaun</span>}
                </td>
                <td className="num" title={`anrechenbar ${formatFixed(r.countable, 2)} m`}>
                  {formatFixed(r.width, 2)} m
                </td>
                <td className="num">{formatInteger(r.capacity)}</td>
                <td className="num">{formatInteger(r.persons)}</td>
              </tr>
            ))}
            <tr className="total">
              <td>Summe</td>
              <td />
              <td className="num">{formatInteger(proof.capacity)}</td>
              <td className="num">{formatInteger(proof.persons)}</td>
            </tr>
          </tbody>
        </table>
      )}
      {proof.rows.length > 0 && (
        <p className={`alert ${proof.ok ? 'alert--ok' : 'alert--error'}`} data-testid="width-proof-status">
          {proof.ok
            ? `Ausreichend: ${formatInteger(proof.capacity)} Plätze für ${formatInteger(proof.persons)} Personen.`
            : !proof.enoughExits
              ? 'Mindestens 2 voneinander unabhängige Ausgänge nötig.'
              : !proof.enoughCapacity
                ? `Zu schmal: ${formatInteger(proof.persons - proof.capacity)} Personen mehr als die Ausgänge zulassen.`
                : 'Ein Ausgang ist schmaler als 1,20 m.'}
        </p>
      )}
      <InfoHint>
        Im Freien: 1,20 m je 600 Personen, mindestens 1,20 m, gezählt in Schritten von 0,60 m. Die Personen werden im Verhältnis der Kapazität auf die
        Ausgänge verteilt. Führt ein Korridor durch einen Notausgang im Zaun, zählen beide als ein Ausgang mit der schmaleren Breite.
      </InfoHint>
    </section>
  );
}

function LabelForm() {
  const text = useSafetyDraft((s) => s.labelText);
  const size = useSafetyDraft((s) => s.labelSize);
  return (
    <fieldset className="power-form">
      <legend>Beschriftung</legend>
      <label className="wide">
        Text
        <input aria-label="Beschriftung: Text" value={text} placeholder="z. B. Hauptstraße" onChange={(e) => useSafetyDraft.getState().set({ labelText: e.target.value })} />
      </label>
      <label>
        Größe
        <select aria-label="Beschriftung: Größe" value={size} onChange={(e) => useSafetyDraft.getState().set({ labelSize: e.target.value as PlanLabelSize })}>
          {(Object.keys(LABEL_SIZE_TEXT) as PlanLabelSize[]).map((k) => (
            <option key={k} value={k}>
              {LABEL_SIZE_TEXT[k]}
            </option>
          ))}
        </select>
      </label>
      <ToolButton mode={{ type: 'label' }}>Beschriftung setzen</ToolButton>
      <ToolButton mode={{ type: 'dimension' }} title="Zwei Punkte anklicken: Abstand mit Maß">
        Bemaßung
      </ToolButton>
    </fieldset>
  );
}

/** "Sicherheit" tab: exits, areas, signs, labels and the width proof. */
export function SafetyPanel() {
  return (
    <div className="catalog safety-panel">
      <InfoHint>Notausgänge, Flächen und Sicherheitszeichen erscheinen auf allen Genehmigungsplänen.</InfoHint>
      <People />

      <fieldset className="power-form">
        <legend>Notausgänge</legend>
        <WidthField label="Korridor: Breite in Metern" field="routeWidth" />
        <ToolButton mode={{ type: 'exit' }}>Notausgang</ToolButton>
        <InfoHint>
          Klick auf einen Zaun: das Element wird zum Notausgang (ein Klick auf das Nachbar-Element verbreitert ihn auf 2 Elemente). Sonst zeichnest du
          einen Korridor: am Ende steht das Notausgang-Schild mit dem Richtungspfeil.
        </InfoHint>
      </fieldset>

      <fieldset className="power-form">
        <legend>Flächen</legend>
        {(Object.keys(AREA_LABEL) as SafetyAreaKind[]).map((kind) => (
          <ToolButton key={kind} mode={{ type: 'area', kind }}>
            {AREA_LABEL[kind]}
          </ToolButton>
        ))}
      </fieldset>

      <section className="safety-signs" aria-label="Sicherheitszeichen">
        <h3 className="section-title">Zeichen</h3>
        <div className="safety-signs__grid">
          {SYMBOLS.map((def) => (
            <ToolButton
              key={def.kind}
              mode={{ type: 'symbol', kind: def.kind }}
              className="safety-sign"
              title={isAttachable(def.kind) ? `${def.label}: rastet an Stand, Bühne, Stellplatz oder Sonderbereich ein` : def.label}
            >
              <SignBadge def={def} />
              <span className="catalog-name">{def.label}</span>
            </ToolButton>
          ))}
        </div>
      </section>

      <LabelForm />
      <WidthProofTable />
    </div>
  );
}
