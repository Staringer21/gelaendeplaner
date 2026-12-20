import { useMemo } from 'react';
import { cableSummary, loadSummary } from '../domain/network/report';
import type { CeeRating, Medium } from '../domain/types';
import type { NodeDraft } from '../map/tools/NodeTool';
import { useTools } from '../map/tools/toolStore';
import { usePowerForm, type PowerForm } from '../store/powerForm';
import { useProjectStore } from '../store/projectStore';
import { useSelection } from '../store/selection';
import { LoadText, RATINGS } from './NetworkProps';
import { formatDecimal, nodeName, parseDecimal } from './names';
import { InfoHint } from './InfoHint';

type CountField = 'src32' | 'src16' | 'dist32' | 'dist16' | 'waterSrc' | 'waterDist';

const count = (t: string) => {
  const v = Number(t);
  return Number.isInteger(v) && v >= 0 && v <= 24 ? v : 0;
};

/** What a click with the node tool places, from the panel's current inputs. */
function draftOf(medium: Medium, kind: NodeDraft['type'], f: PowerForm): NodeDraft {
  if (medium === 'water') {
    // Water outlets have no rating; they are passed as the "16" count (see makeOutlets).
    if (kind === 'source') return { type: 'source', count32: 0, count16: count(f.waterSrc) };
    if (kind === 'distributor') return { type: 'distributor', inputRating: 16, count32: 0, count16: count(f.waterDist) };
    return { type: 'consumer', name: f.waterName.trim() || 'Verbraucher', plug: 16 };
  }
  if (kind === 'source') return { type: 'source', count32: count(f.src32), count16: count(f.src16) };
  if (kind === 'distributor') return { type: 'distributor', inputRating: f.distIn, count32: count(f.dist32), count16: count(f.dist16) };
  const demandKw = parseDecimal(f.demand);
  return {
    type: 'consumer',
    name: f.name.trim() || 'Verbraucher',
    plug: f.plug,
    ...(Number.isFinite(demandKw) && demandKw >= 0 ? { demandKw } : {}),
  };
}

/** The active network tool of this medium: a node kind, 'cable' or null. */
function useActive(medium: Medium): NodeDraft['type'] | 'cable' | null {
  const tool = useTools((s) => s.tool);
  const t = tool as { name: string; kind?: NodeDraft['type']; medium?: Medium };
  if (t.medium !== medium) return null;
  if (t.name === 'node') return t.kind ?? null;
  return t.name === 'cable' ? 'cable' : null;
}

function CountInput({ label, field, title }: { label: string; field: CountField; title: string }) {
  const value = usePowerForm((s) => s[field]);
  return (
    <label>
      {title}
      <input
        aria-label={label}
        type="number"
        min={0}
        max={24}
        value={value}
        onChange={(e) => usePowerForm.getState().update({ [field]: e.target.value })}
      />
    </label>
  );
}

function TextInput({ label, field, title, placeholder, wide }: { label: string; field: 'name' | 'demand' | 'waterName'; title: string; placeholder?: string; wide?: boolean }) {
  const value = usePowerForm((s) => s[field]);
  return (
    <label className={wide ? 'wide' : undefined}>
      {title}
      <input
        aria-label={label}
        value={value}
        placeholder={placeholder}
        {...(field === 'demand' ? { inputMode: 'decimal' as const } : {})}
        onChange={(e) => usePowerForm.getState().update({ [field]: e.target.value })}
      />
    </label>
  );
}

function RatingSelect({ label, field, title }: { label: string; field: 'distIn' | 'plug'; title: string }) {
  const value = usePowerForm((s) => s[field]);
  return (
    <label>
      {title}
      <select aria-label={label} value={value} onChange={(e) => usePowerForm.getState().update({ [field]: Number(e.target.value) as CeeRating })}>
        {RATINGS.map((r) => (
          <option key={r} value={r}>
            {r} A
          </option>
        ))}
      </select>
    </label>
  );
}

function PlaceButton({ medium, kind, children }: { medium: Medium; kind: NodeDraft['type']; children: string }) {
  const on = useActive(medium) === kind;
  return (
    <button
      type="button"
      aria-pressed={on}
      className={on ? 'is-active' : undefined}
      onClick={() =>
        on
          ? useTools.getState().select()
          : useTools.getState().node(kind, () => draftOf(medium, kind, usePowerForm.getState()), medium)
      }
    >
      {children}
    </button>
  );
}

function CableButton({ medium }: { medium: Medium }) {
  const on = useActive(medium) === 'cable';
  return (
    <button
      type="button"
      className={`catalog-entry${on ? ' is-active' : ''}`}
      aria-pressed={on}
      onClick={() => (on ? useTools.getState().select() : useTools.getState().cable(medium))}
    >
      <span className={`swatch swatch--${medium === 'power' ? 'cable' : 'hose'}`} />
      <span className="catalog-name">{medium === 'power' ? 'Kabel ziehen' : 'Schlauch ziehen'}</span>
    </button>
  );
}

/** "Strom" tab tools: placing sources, distributors and consumers, drawing cables. */
export function PowerPanel() {
  return (
    <div className="catalog power-panel">
      <fieldset className="power-form">
        <legend>Steckdose / Stromverteiler</legend>
        <CountInput label="Steckdose: Anschlüsse 32 A" field="src32" title="32 A" />
        <CountInput label="Steckdose: Anschlüsse 16 A" field="src16" title="16 A" />
        <PlaceButton medium="power" kind="source">
          Steckdose setzen
        </PlaceButton>
      </fieldset>

      <fieldset className="power-form">
        <legend>Kabelverteiler</legend>
        <RatingSelect label="Verteiler: Eingang" field="distIn" title="Eingang" />
        <CountInput label="Verteiler: Abgänge 32 A" field="dist32" title="32 A" />
        <CountInput label="Verteiler: Abgänge 16 A" field="dist16" title="16 A" />
        <PlaceButton medium="power" kind="distributor">
          Verteiler setzen
        </PlaceButton>
      </fieldset>

      <fieldset className="power-form">
        <legend>Verbraucher</legend>
        <TextInput label="Verbraucher: Name" field="name" title="Name" placeholder="z. B. Kühlung Bar" wide />
        <TextInput label="Verbraucher: Leistung in kW" field="demand" title="kW" />
        <RatingSelect label="Verbraucher: Stecker" field="plug" title="Stecker" />
        <PlaceButton medium="power" kind="consumer">
          Verbraucher setzen
        </PlaceButton>
      </fieldset>

      <CableButton medium="power" />
      <InfoHint>
        Kabel vom Anschluss zum Verbraucher oder umgekehrt; Klicks dazwischen setzen Stützpunkte. Endet ein Kabel auf einer
        Leitung: Verteiler setzen oder parallel führen. Lastprüfung bei 400 V, cos φ = 1: 16 A ≈ 11,1 kW, 32 A ≈ 22,2 kW –
        eine Planungshilfe, keine Prüfung durch eine Elektrofachkraft.
      </InfoHint>
    </div>
  );
}

/** "Wasser" tab tools: taps, water distributors, consumers and hoses; no load check. */
export function WaterPanel() {
  return (
    <div className="catalog power-panel">
      <fieldset className="power-form">
        <legend>Zapfstelle</legend>
        <CountInput label="Zapfstelle: Anschlüsse" field="waterSrc" title="Anschlüsse" />
        <PlaceButton medium="water" kind="source">
          Zapfstelle setzen
        </PlaceButton>
      </fieldset>

      <fieldset className="power-form">
        <legend>Wasserverteiler</legend>
        <CountInput label="Wasserverteiler: Abgänge" field="waterDist" title="Abgänge" />
        <PlaceButton medium="water" kind="distributor">
          Wasserverteiler setzen
        </PlaceButton>
      </fieldset>

      <fieldset className="power-form">
        <legend>Verbraucher</legend>
        <TextInput label="Wasser-Verbraucher: Name" field="waterName" title="Name" placeholder="z. B. Spüle, Ausschank" wide />
        <PlaceButton medium="water" kind="consumer">
          Verbraucher setzen
        </PlaceButton>
      </fieldset>

      <CableButton medium="water" />
      <InfoHint>
        Schlauch von der Zapfstelle zum Verbraucher oder umgekehrt; Klicks dazwischen setzen Stützpunkte. Endet ein Schlauch
        auf einer Leitung: Verteiler setzen (Y-Stück) oder parallel führen. Ein Verbraucher in einem Zelt oder auf einem
        Stellplatz gehört dazu und wandert mit.
      </InfoHint>
    </div>
  );
}

function useNodeName() {
  const project = useProjectStore((s) => s.project)!;
  return (id: string) => {
    const n = project.nodes.find((x) => x.id === id);
    return n ? nodeName(project, n) : '?';
  };
}

/** Cable list (power) or hose list (water) with totals and distributors. */
function CableList({ medium }: { medium: Medium }) {
  const project = useProjectStore((s) => s.project)!;
  const cables = useMemo(() => cableSummary(project, medium), [project, medium]);
  const name0 = useNodeName();
  const power = medium === 'power';
  const prefix = power ? 'cable' : 'hose';
  return (
    <>
      <h4>{power ? 'Kabelliste' : 'Schlauchliste'}</h4>
      {cables.rows.length === 0 ? (
        <p className="muted">{power ? 'Noch keine Kabel.' : 'Noch keine Schläuche.'}</p>
      ) : (
        <>
          <table className="load-table" data-testid={`${prefix}-list`}>
            <thead>
              <tr>
                {power && <th>Typ</th>}
                <th>Von → nach</th>
                <th>Länge</th>
              </tr>
            </thead>
            <tbody>
              {cables.rows.map((r) => (
                <tr key={r.segmentId}>
                  {power && <td>{r.rating ? `${r.rating} A` : '–'}</td>}
                  <td>
                    <button type="button" className="link" onClick={() => useSelection.getState().set([{ type: 'segment', id: r.segmentId }])}>
                      {name0(r.fromId)} → {name0(r.toId)}
                    </button>
                    {r.parallel && <span className="muted"> (parallel)</span>}
                  </td>
                  <td>{formatDecimal(r.length, 1)} m</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="props material" data-testid={`${prefix}-totals`}>
            {cables.byType.map((t) => (
              <div key={String(t.rating)} className="material-row">
                <dt>{t.rating ? `CEE ${t.rating} A` : power ? 'Kabel' : 'Schläuche'}</dt>
                <dd>
                  {t.count} × · {formatDecimal(t.length, 1)} m
                </dd>
              </div>
            ))}
            {cables.distributors.map((d) => (
              <div key={`${d.inputRating}|${d.outlets}`} className="material-row">
                <dt>
                  {power ? 'Verteiler' : 'Wasserverteiler'} {d.inputRating ? `${d.inputRating} A → ` : ''}
                  {d.outlets}
                </dt>
                <dd>{d.count} ×</dd>
              </div>
            ))}
            {cables.adapters.map((a) => (
              <div key={`${a.plug}|${a.outlet}`} className="material-row">
                <dt>
                  Adapter {a.plug}-A-Stecker an {a.outlet} A
                </dt>
                <dd>{a.count} ×</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </>
  );
}

/** Load overview and cable list; outside the read-only guard so viewers can still jump to objects. */
export function PowerReport() {
  const project = useProjectStore((s) => s.project)!;
  const loads = useMemo(() => loadSummary(project), [project]);
  const name0 = useNodeName();
  const pick = (id: string) => useSelection.getState().set([{ type: 'node', id }]);

  return (
    <div className="catalog power-report">
      <h4>Stromlast</h4>
      {loads.length === 0 ? (
        <p className="muted">Noch keine Steckdosen.</p>
      ) : (
        <table className="load-table" data-testid="power-load">
          <tbody>
            {loads.map((l) => (
              <tr key={l.nodeId}>
                <td>
                  <button type="button" className="link" onClick={() => pick(l.nodeId)}>
                    {name0(l.nodeId)}
                  </button>
                </td>
                <td>
                  {l.outlets
                    .filter((o) => o.segment)
                    .map((o) => (
                      <div key={o.outlet.id}>
                        {o.outlet.rating} A: <LoadText loadKw={o.loadKw} utilization={o.utilization} />
                      </div>
                    ))}
                  {l.outlets.every((o) => !o.segment) && <span className="muted">frei</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <CableList medium="power" />
    </div>
  );
}

/** Hose list of the water network. */
export function WaterReport() {
  return (
    <div className="catalog power-report">
      <CableList medium="water" />
    </div>
  );
}
