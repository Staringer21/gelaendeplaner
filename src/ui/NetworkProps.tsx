import { consumerOwnerId, isOwnerFootprint } from '../domain/network/editing';
import { ownerConsumers } from '../domain/network/report';
import { containsPoint, footprintShape } from '../domain/footprints/shapes';
import {
  cableLength,
  distributorUtilization,
  maxPowerKw,
  needsAdapter,
  networkIndex,
  outletLoads,
  polylineLength,
  reachesSource,
  segmentRating,
  upstream,
} from '../domain/network/graph';
import type { CeeRating, ConsumerNode, Footprint, NetworkNode, NetworkSegment, Project } from '../domain/types';
import { utilizationColor } from '../map/layers/networkLayer';
import {
  deleteSelection,
  detachParallel,
  setConsumer,
  setConsumerOwner,
  setDistributorInput,
  setNodeName,
  setOutlets,
  straightenCable,
} from '../store/commands';
import { useSelection } from '../store/selection';
import { CommitInput } from './CommitInput';
import { footprintName, formatDecimal, formatPercent, nodeName, parseDecimal, standKindName, standName } from './names';
import { showNotice } from './notices';

export const RATINGS: CeeRating[] = [16, 32];

const kw = (v: number) => `${formatDecimal(v, 1)} kW`;

/** "11,1 kW (55 %)" coloured by utilisation. */
export function LoadText({ loadKw, utilization }: { loadKw: number; utilization?: number }) {
  return (
    <span className="load" style={{ color: utilizationColor(utilization) }}>
      {kw(loadKw)}
      {utilization !== undefined && ` (${formatPercent(utilization)})`}
    </span>
  );
}

const select = (nodeId: string) => useSelection.getState().set([{ type: 'node', id: nodeId }]);

function NodeLink({ project, id }: { project: Project; id: string }) {
  const n = project.nodes.find((x) => x.id === id);
  if (!n) return <>?</>;
  return (
    <button type="button" className="link" onClick={() => select(id)}>
      {nodeName(project, n)}
    </button>
  );
}

/** Way to the source: "Verbraucher ← Verteiler 1 ← Steckdose 2". */
export function FeedPath({ project, nodeId }: { project: Project; nodeId: string }) {
  const ix = networkIndex(project);
  const path = upstream(ix, nodeId);
  if (path.length === 0) return <span className="issue-text">nicht angeschlossen</span>;
  return (
    <span data-testid="feed-path">
      {path.map((s, i) => (
        <span key={s.id}>
          {i > 0 && ' ← '}
          <NodeLink project={project} id={s.from.nodeId} />
        </span>
      ))}
      {!reachesSource(ix, nodeId) && <span className="issue-text"> (ohne Einspeisung)</span>}
    </span>
  );
}

function OutletCounts({ node }: { node: Extract<NetworkNode, { type: 'source' | 'distributor' }> }) {
  const water = node.medium === 'water';
  const c32 = node.outlets.filter((o) => o.rating === 32).length;
  const c16 = water ? node.outlets.length : node.outlets.filter((o) => o.rating === 16).length;
  const commit = (which: 32 | 16) => (t: string) => {
    const v = Number(t.trim());
    if (!Number.isInteger(v) || v < 0 || v > 24) return false;
    const ok = which === 32 ? setOutlets(node.id, v, c16) : setOutlets(node.id, c32, v);
    if (!ok) {
      showNotice({
        kind: 'error',
        text: `Belegte Anschlüsse lassen sich nicht entfernen. Erst ${water ? 'den Schlauch' : 'das Kabel'} lösen.`,
      });
      return false;
    }
  };
  if (water) {
    return <CommitInput key={`w${c16}`} label="Anzahl Anschlüsse" inputMode="decimal" value={String(c16)} onCommit={commit(16)} />;
  }
  return (
    <span className="size-inputs">
      <CommitInput key={`a${c32}`} label="Anzahl Anschlüsse 32 A" inputMode="decimal" value={String(c32)} onCommit={commit(32)} />
      × 32 A
      <CommitInput key={`b${c16}`} label="Anzahl Anschlüsse 16 A" inputMode="decimal" value={String(c16)} onCommit={commit(16)} />
      × 16 A
    </span>
  );
}

function OutletTable({ project, nodeId }: { project: Project; nodeId: string }) {
  const loads = outletLoads(networkIndex(project), nodeId);
  return (
    <table className="load-table" data-testid="outlet-loads">
      <tbody>
        {loads.map((l, i) => (
          <tr key={l.outlet.id}>
            <td>
              {i + 1}. {l.outlet.rating ? `${l.outlet.rating} A` : 'Anschluss'}
            </td>
            <td>{l.segment ? <NodeLink project={project} id={l.segment.to.nodeId} /> : <span className="muted">frei</span>}</td>
            {l.outlet.rating && <td>{l.segment && <LoadText loadKw={l.loadKw} utilization={l.utilization} />}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function NodeProps({ project, node }: { project: Project; node: NetworkNode }) {
  const ix = networkIndex(project);
  const remove = () => deleteSelection([], [], [node.id], []);
  if (node.type === 'consumer') return <ConsumerProps project={project} node={node} />;
  const u = distributorUtilization(ix, node.id);
  return (
    <>
      <h4 data-testid="props-title">{nodeName(project, node)}</h4>
      <dl className="props">
        <dt>Art</dt>
        <dd>
          {node.medium === 'water'
            ? node.type === 'source'
              ? 'Zapfstelle'
              : 'Wasserverteiler'
            : node.type === 'source'
              ? 'Steckdose / Stromverteiler'
              : 'Kabelverteiler'}
        </dd>
        <dt>Name</dt>
        <dd>
          <CommitInput key={node.name ?? ''} label="Name" value={node.name ?? ''} placeholder={nodeName(project, node)} onCommit={(t) => setNodeName(node.id, t)} />
        </dd>
        {node.type === 'distributor' && node.medium === 'power' && (
          <>
            <dt>Eingang</dt>
            <dd>
              <select aria-label="Eingang" value={node.inputRating ?? 16} onChange={(e) => setDistributorInput(node.id, Number(e.target.value) as CeeRating)}>
                {RATINGS.map((r) => (
                  <option key={r} value={r}>
                    CEE {r} A
                  </option>
                ))}
              </select>
              {u !== undefined && (
                <>
                  {' '}
                  <LoadText loadKw={u * maxPowerKw(node.inputRating ?? 16)} utilization={u} />
                </>
              )}
            </dd>
          </>
        )}
        {node.type === 'distributor' && (
          <>
            <dt>Zuleitung</dt>
            <dd>
              <FeedPath project={project} nodeId={node.id} />
            </dd>
          </>
        )}
        <dt>Anschlüsse</dt>
        <dd>
          <OutletCounts node={node} />
        </dd>
      </dl>
      <OutletTable project={project} nodeId={node.id} />
      <div className="props-actions">
        <button type="button" onClick={remove}>
          Löschen
        </button>
      </div>
    </>
  );
}

export function DemandInput({ node }: { node: ConsumerNode }) {
  return (
    <CommitInput
      key={String(node.demandKw ?? '')}
      label="Leistung in kW"
      inputMode="decimal"
      value={node.demandKw !== undefined ? formatDecimal(node.demandKw, 2) : ''}
      placeholder="fehlt"
      onCommit={(t) => {
        if (t.trim() === '') return void setConsumer(node.id, { demandKw: null });
        const v = parseDecimal(t);
        if (!(v >= 0 && v <= 500)) return false;
        setConsumer(node.id, { demandKw: v });
      }}
    />
  );
}

export function PlugSelect({ node }: { node: ConsumerNode }) {
  return (
    <select aria-label="Stecker" value={node.plug ?? 16} onChange={(e) => setConsumer(node.id, { plug: Number(e.target.value) as CeeRating })}>
      {RATINGS.map((r) => (
        <option key={r} value={r}>
          CEE {r} A
        </option>
      ))}
    </select>
  );
}

/** "Stand „Crêpes“", "Bühne „Hauptbühne“" or the name of a pitch / special structure. */
export function ownerText(project: Project, ownerId: string | undefined): string {
  const stand = project.stands.find((s) => s.id === ownerId);
  if (stand) return `${standKindName(stand)} ${standName(stand)}`;
  const fp = project.footprints.find((f) => f.id === ownerId);
  return fp ? footprintName(project, fp) : 'nichts';
}

/**
 * Owners a consumer can belong to: all named stands and stages, and the pitches, special
 * structures and loose stage areas under it (or its current owner).
 */
function OwnerSelect({ project, node }: { project: Project; node: ConsumerNode }) {
  const ownerId = consumerOwnerId(project, node);
  const named = (kind: 'stand' | 'stage') => project.stands.filter((s) => s.kind === kind && (s.name || s.id === ownerId));
  const at = networkIndex(project).positions.get(node.id);
  const own = (kind: Footprint['kind']) =>
    project.footprints.filter(
      (f) => f.kind === kind && isOwnerFootprint(f) && (f.id === ownerId || (at && containsPoint(footprintShape(project, f), at))),
    );
  const groups: [string, { id: string; text: string }[]][] = [
    ['Stände', named('stand').map((s) => ({ id: s.id, text: standName(s) }))],
    [
      'Bühnen',
      [
        ...named('stage').map((s) => ({ id: s.id, text: standName(s) })),
        ...own('stage').map((f) => ({ id: f.id, text: footprintName(project, f) })),
      ],
    ],
    ['Stellplätze', own('pitch').map((f) => ({ id: f.id, text: footprintName(project, f) }))],
    ['Sonderbauten', own('special').map((f) => ({ id: f.id, text: footprintName(project, f) }))],
  ];
  return (
    <select aria-label="Gehört zu" value={ownerId ?? ''} onChange={(e) => setConsumerOwner(node.id, e.target.value || null)}>
      <option value="">nichts (frei)</option>
      {groups.map(
        ([label, options]) =>
          options.length > 0 && (
            <optgroup key={label} label={label}>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.text}
                </option>
              ))}
            </optgroup>
          ),
      )}
    </select>
  );
}

function ConsumerProps({ project, node }: { project: Project; node: ConsumerNode }) {
  const power = node.medium === 'power';
  return (
    <>
      <h4 data-testid="props-title">{nodeName(project, node)}</h4>
      <dl className="props">
        <dt>Art</dt>
        <dd>{node.foodTruck ? 'Foodtruck-Anschluss' : node.itemId ? 'Item im Stand' : power ? 'Verbraucher' : 'Wasser-Verbraucher'}</dd>
        {!node.foodTruck && (
          <>
            <dt>Name</dt>
            <dd>
              <CommitInput key={node.name} label="Name" value={node.name} onCommit={(t) => setNodeName(node.id, t)} />
            </dd>
          </>
        )}
        {power && (
          <>
            <dt>Leistung (kW)</dt>
            <dd>
              <DemandInput node={node} />
            </dd>
            <dt>Stecker</dt>
            <dd>
              <PlugSelect node={node} />
            </dd>
          </>
        )}
        {node.foodTruck ? (
          <>
            <dt>Strom</dt>
            <dd>
              <OffToggle node={node} />
            </dd>
          </>
        ) : node.itemId ? (
          <>
            <dt>Stand</dt>
            <dd>{standName(project.stands.find((s) => s.id === consumerOwnerId(project, node)))}</dd>
          </>
        ) : node.fromCatalog ? (
          <>
            <dt>Gehört zu</dt>
            <dd data-testid="consumer-owner">{ownerText(project, consumerOwnerId(project, node))}</dd>
          </>
        ) : (
          <>
            <dt>Gehört zu</dt>
            <dd>
              <OwnerSelect project={project} node={node} />
            </dd>
          </>
        )}
        <dt>Angeschlossen an</dt>
        <dd>{node.off ? <span className="muted">ausgeschaltet</span> : <FeedPath project={project} nodeId={node.id} />}</dd>
      </dl>
      {node.itemId && <p className="hint">Verschoben und gelöscht wird das Item im Stand-Editor.</p>}
      {node.fromCatalog && <p className="hint">Kommt aus dem Katalog: wandert mit dem Objekt und wird mit ihm kopiert und gelöscht.</p>}
      {!node.foodTruck && !node.itemId && (
        <div className="props-actions">
          <button type="button" onClick={() => deleteSelection([], [], [node.id], [])}>
            Löschen
          </button>
        </div>
      )}
    </>
  );
}

function OffToggle({ node }: { node: ConsumerNode }) {
  return (
    <label>
      <input type="checkbox" checked={!node.off} onChange={(e) => setConsumer(node.id, { off: !e.target.checked }, e.target.checked ? 'Strom einschalten' : 'Strom ausschalten')} />
      braucht Strom (CEE 16 A)
    </label>
  );
}

/** Power section in the properties of a food-truck pitch. */
export function FoodTruckPower({ project, fp }: { project: Project; fp: Footprint }) {
  const node = project.nodes.find((n): n is ConsumerNode => n.type === 'consumer' && !!n.foodTruck && n.anchor?.footprintId === fp.id);
  if (!node) return null;
  return (
    <>
      <h4>Strom</h4>
      <dl className="props">
        <dt>Anschluss</dt>
        <dd>
          <OffToggle node={node} />
        </dd>
        {!node.off && (
          <>
            <dt>Leistung (kW)</dt>
            <dd>
              <DemandInput node={node} />
            </dd>
            <dt>Angeschlossen an</dt>
            <dd>
              <FeedPath project={project} nodeId={node.id} />
            </dd>
          </>
        )}
      </dl>
      <div className="props-actions">
        <button type="button" onClick={() => select(node.id)}>
          Anschluss auswählen
        </button>
      </div>
    </>
  );
}

export function SegmentProps({ project, seg }: { project: Project; seg: NetworkSegment }) {
  const ix = networkIndex(project);
  const rating = segmentRating(ix, seg);
  const route = ix.routes.get(seg.id) ?? [];
  const parallel = !!ix.followsValid.get(seg.id);
  const length = cableLength(polylineLength(route));
  return (
    <>
      <h4 data-testid="props-title">{seg.medium === 'power' ? `Kabel${rating ? ` CEE ${rating} A` : ''}` : 'Schlauch'}</h4>
      <dl className="props">
        <dt>Von</dt>
        <dd>
          <NodeLink project={project} id={seg.from.nodeId} />
        </dd>
        <dt>Nach</dt>
        <dd>
          <NodeLink project={project} id={seg.to.nodeId} />
        </dd>
        <dt>Länge</dt>
        <dd data-testid="cable-length">{formatDecimal(length, 1)} m</dd>
        {parallel && (
          <>
            <dt>Führung</dt>
            <dd>parallel an der Leitung entlang</dd>
          </>
        )}
        {needsAdapter(ix, seg) && (
          <>
            <dt>Hinweis</dt>
            <dd>Adapter nötig (Stecker passt nicht zum Anschluss)</dd>
          </>
        )}
      </dl>
      <div className="props-actions">
        {seg.vertices.length > 0 && (
          <button type="button" onClick={() => straightenCable(seg.id)}>
            Gerade ziehen
          </button>
        )}
        {parallel && (
          <button type="button" onClick={() => detachParallel(seg.id)} title="Die Linie wird zu eigenen Stützpunkten und folgt der Leitung nicht mehr">
            Eigene Linie
          </button>
        )}
        <button type="button" onClick={() => deleteSelection([], [], [], [seg.id])}>
          Löschen
        </button>
      </div>
    </>
  );
}

/** "Strom" and "Wasser" rows in the properties of a stand or pitch: its consumers. */
export function OwnerNetworkRows({ project, ownerId }: { project: Project; ownerId: string }) {
  const power = ownerConsumers(project, ownerId, 'power');
  const water = ownerConsumers(project, ownerId, 'water');
  return (
    <>
      {power.count > 0 && (
        <>
          <dt>Strom</dt>
          <dd data-testid="owner-power">
            {power.count} Verbraucher · {kw(power.kw)}
          </dd>
        </>
      )}
      {water.count > 0 && (
        <>
          <dt>Wasser</dt>
          <dd data-testid="owner-water">{water.count} Verbraucher</dd>
        </>
      )}
    </>
  );
}
