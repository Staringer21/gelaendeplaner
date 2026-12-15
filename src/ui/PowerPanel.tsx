import { useMemo } from 'react';
import { cableSummary, loadSummary } from '../domain/network/report';
import type { CeeRating } from '../domain/types';
import type { NodeDraft } from '../map/tools/NodeTool';
import { useTools } from '../map/tools/toolStore';
import { usePowerForm, type PowerForm } from '../store/powerForm';
import { useProjectStore } from '../store/projectStore';
import { useSelection } from '../store/selection';
import { LoadText, RATINGS } from './NetworkProps';
import { formatDecimal, nodeName, parseDecimal } from './names';

const count = (t: string) => {
  const v = Number(t);
  return Number.isInteger(v) && v >= 0 && v <= 24 ? v : 0;
};

/** What a click with the node tool places, from the panel's current inputs. */
function draftOf(kind: NodeDraft['type'], f: PowerForm): NodeDraft {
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

function CountInput({ label, field }: { label: string; field: 'src32' | 'src16' | 'dist32' | 'dist16' }) {
  const value = usePowerForm((s) => s[field]);
  return (
    <label>
      {field.endsWith('32') ? '32 A' : '16 A'}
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

function PlaceButton({ kind, active, children }: { kind: NodeDraft['type']; active: string | null; children: string }) {
  const on = active === kind;
  return (
    <button
      type="button"
      aria-pressed={on}
      className={on ? 'is-active' : undefined}
      onClick={() =>
        on ? useTools.getState().select() : useTools.getState().node(kind, () => draftOf(kind, usePowerForm.getState()))
      }
    >
      {children}
    </button>
  );
}

/** "Strom" tab tools: placing sources, distributors and consumers, drawing cables. */
export function PowerPanel() {
  const tool = useTools((s) => s.tool);
  const active = tool.name === 'node' ? (tool as { kind?: string }).kind ?? null : tool.name === 'cable' ? 'cable' : null;
  const name = usePowerForm((s) => s.name);
  const demand = usePowerForm((s) => s.demand);
  const update = usePowerForm((s) => s.update);

  return (
    <div className="catalog power-panel">
      <fieldset className="power-form">
        <legend>Steckdose / Stromverteiler</legend>
        <CountInput label="Steckdose: Anschlüsse 32 A" field="src32" />
        <CountInput label="Steckdose: Anschlüsse 16 A" field="src16" />
        <PlaceButton kind="source" active={active}>
          Steckdose setzen
        </PlaceButton>
      </fieldset>

      <fieldset className="power-form">
        <legend>Kabelverteiler</legend>
        <RatingSelect label="Verteiler: Eingang" field="distIn" title="Eingang" />
        <CountInput label="Verteiler: Abgänge 32 A" field="dist32" />
        <CountInput label="Verteiler: Abgänge 16 A" field="dist16" />
        <PlaceButton kind="distributor" active={active}>
          Verteiler setzen
        </PlaceButton>
      </fieldset>

      <fieldset className="power-form">
        <legend>Verbraucher</legend>
        <label className="wide">
          Name
          <input aria-label="Verbraucher: Name" value={name} placeholder="z. B. Kühlung Bar" onChange={(e) => update({ name: e.target.value })} />
        </label>
        <label>
          kW
          <input aria-label="Verbraucher: Leistung in kW" inputMode="decimal" value={demand} onChange={(e) => update({ demand: e.target.value })} />
        </label>
        <RatingSelect label="Verbraucher: Stecker" field="plug" title="Stecker" />
        <PlaceButton kind="consumer" active={active}>
          Verbraucher setzen
        </PlaceButton>
      </fieldset>

      <button
        type="button"
        className={`catalog-entry${active === 'cable' ? ' is-active' : ''}`}
        aria-pressed={active === 'cable'}
        onClick={() => (active === 'cable' ? useTools.getState().select() : useTools.getState().cable())}
      >
        <span className="swatch swatch--cable" />
        <span className="catalog-name">Kabel ziehen</span>
      </button>
      <p className="hint">
        Kabel vom Anschluss zum Verbraucher oder umgekehrt; Klicks dazwischen setzen Stützpunkte. Endet ein Kabel auf einer
        Leitung: Verteiler setzen oder parallel führen. Lastprüfung bei 400 V, cos φ = 1: 16 A ≈ 11,1 kW, 32 A ≈ 22,2 kW –
        eine Planungshilfe, keine Prüfung durch eine Elektrofachkraft.
      </p>
    </div>
  );
}

/** Load overview and cable list; outside the read-only guard so viewers can still jump to objects. */
export function PowerReport() {
  const project = useProjectStore((s) => s.project)!;
  const loads = useMemo(() => loadSummary(project), [project]);
  const cables = useMemo(() => cableSummary(project), [project]);
  const name0 = (id: string) => {
    const n = project.nodes.find((x) => x.id === id);
    return n ? nodeName(project, n) : '?';
  };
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

      <h4>Kabelliste</h4>
      {cables.rows.length === 0 ? (
        <p className="muted">Noch keine Kabel.</p>
      ) : (
        <>
          <table className="load-table" data-testid="cable-list">
            <thead>
              <tr>
                <th>Typ</th>
                <th>Von → nach</th>
                <th>Länge</th>
              </tr>
            </thead>
            <tbody>
              {cables.rows.map((r) => (
                <tr key={r.segmentId}>
                  <td>{r.rating ? `${r.rating} A` : '–'}</td>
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
          <dl className="props material" data-testid="cable-totals">
            {cables.byType.map((t) => (
              <div key={String(t.rating)} className="material-row">
                <dt>{t.rating ? `CEE ${t.rating} A` : 'Kabel'}</dt>
                <dd>
                  {t.count} × · {formatDecimal(t.length, 1)} m
                </dd>
              </div>
            ))}
            {cables.distributors.map((d) => (
              <div key={`${d.inputRating}|${d.outlets}`} className="material-row">
                <dt>
                  Verteiler {d.inputRating ? `${d.inputRating} A → ` : ''}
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
    </div>
  );
}
