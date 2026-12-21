import { useMemo, useState, type FormEvent } from 'react';
import { entryOf, footprintSize, hasIndividualSize, isFittable, isStandKind, SIZE_LIMITS, standKindOf } from '../domain/catalog/footprints';
import { isOwnerFootprint } from '../domain/network/editing';
import { chainOf, chainRuns, fenceGaps, type FenceChain } from '../domain/fences/chains';
import { runLength } from '../domain/fences/geometry';
import { chainMaterial } from '../domain/fences/material';
import { fenceExitAt, outwardSide } from '../domain/safety/exits';
import { projectShapeIndex, shapeArea, type Shape } from '../domain/footprints/shapes';
import { degToRad, normalizeAngle, radToDeg } from '../domain/geometry/vec';
import { STAND_PALETTE } from '../domain/stands/colors';
import { checkJoin, standArea, standShapes, type JoinProblem } from '../domain/stands/grouping';
import { centroidOf, transformShapes } from '../domain/stands/snapping';
import type { FenceSide, Footprint, Placement, Project, Stand, ZoneKind } from '../domain/types';
import { isZoneKind, ZONE_LABEL } from '../domain/zones/zones';
import {
  deleteFootprints,
  deleteSelection,
  detachFromStand,
  dissolveStand,
  joinStand,
  openFenceExit,
  renameStand,
  setStandOperator,
  setFenceBoundary,
  setFenceLocked,
  setFenceRoller,
  setStandColor,
  setStandLocked,
  setFootprintLabel,
  setFootprintSize,
  setPlacements,
} from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { selectedFenceRunIds, selectedFootprintIds, selectedNodeIds, selectedSafetyIds, selectedSegmentIds, useSelection, type Target } from '../store/selection';
import { MaterialTable } from './FencePanel';
import { openStandEditor } from '../store/route';
import { standFrame, standItems } from '../domain/items/frame';
import { FoodTruckPower, NodeProps, OwnerNetworkRows, SegmentProps } from './NetworkProps';
import { CommitInput } from './CommitInput';
import { SafetyProps, StaffRow } from './SafetyProps';
import { formatCoordinate } from './format';
import { InspectorHead, Metric, MetricGrid, MetricInput } from './Inspector';
import { formatDecimal, formatFixed, footprintName, hasFootprintLabel, KIND_LABEL, parseDecimal, standName } from './names';
import { InfoHint } from './InfoHint';
import { DEFAULT_OPERATOR } from '../domain/permit/contents';

const JOIN_PROBLEM_TEXT: Record<JoinProblem, string> = {
  empty: 'Nichts ausgewählt.',
  'not-tent': 'Nur Zelte (zu einem Stand) oder Bühnenflächen (zu einer Bühne) lassen sich verbinden, keine Stellplätze oder Sonderbauten.',
  mixed: 'Zelte, Bühnenflächen und Sonderbereiche lassen sich nicht miteinander verbinden.',
  zone: 'Sonderbereiche werden nicht verbunden: zieh stattdessen die Ecken eines Bereichs größer.',
  'not-right-angled': 'Die Flächen stehen nicht rechtwinklig zueinander.',
  'not-connected': 'Die Flächen berühren sich nicht zu einem zusammenhängenden Verbund.',
};

/** Tooltip of the "einrichten" button: what goes into this kind of stand. */
const FIT_TITLE: Record<Stand['kind'], string> = {
  stand: 'Items wie Biertische im Stand setzen',
  stage: '',
  wc: 'WC-Kabinen, Urinale und Waschbecken setzen',
  storage: 'Items wie Kühlschränke oder Biertische ins Lager setzen (keine WC-Items)',
  custom: 'Beliebige Items setzen',
};

/** Texts of a zone (Sonderbereich); it never joins, so join texts are not shown. */
function zoneText(kind: ZoneKind) {
  const one = ZONE_LABEL[kind];
  return {
    one,
    part: 'Fläche',
    parts: 'Flächen',
    unnamed: `${one} ohne Namen`,
    nameLabel: `Name des ${one}s`,
    newName: `Name des neuen ${one}s`,
    placeholder: 'Name (Pflicht)',
    create: `Als ${one} anlegen`,
    detach: '',
    dissolve: '',
    join: '',
    merge: '',
    fit: `${one} einrichten`,
  };
}

/** Texts that depend on the kind of stand: stand (tents), stage, zone. */
const STAND_TEXT: Record<
  Stand['kind'],
  { one: string; part: string; parts: string; unnamed: string; nameLabel: string; newName: string; placeholder: string; create: string; detach: string; dissolve: string; join: string; merge: string; fit: string }
> = {
  stand: {
    one: 'Stand',
    part: 'Zelt',
    parts: 'Zelte',
    unnamed: 'Stand ohne Namen',
    nameLabel: 'Standname',
    newName: 'Name des neuen Stands',
    placeholder: 'Standname (Pflicht)',
    create: 'Als Stand anlegen',
    detach: 'Aus Stand lösen',
    dissolve: 'Stand auflösen',
    join: 'Zu Stand verbinden',
    merge: 'Stände zusammenführen',
    fit: 'Stand einrichten',
  },
  stage: {
    one: 'Bühne',
    part: 'Fläche',
    parts: 'Flächen',
    unnamed: 'Bühne ohne Namen',
    nameLabel: 'Bühnenname',
    newName: 'Name der neuen Bühne',
    placeholder: 'Bühnenname (Pflicht)',
    create: 'Als Bühne anlegen',
    detach: 'Aus Bühne lösen',
    dissolve: 'Bühne auflösen',
    join: 'Zu Bühne verbinden',
    merge: 'Bühnen zusammenführen',
    fit: '',
  },
  wc: zoneText('wc'),
  storage: zoneText('storage'),
  custom: zoneText('custom'),
};

/** Rotation shown to the user: degrees in [0, 360), one decimal. */
const rotationText = (rad: number) => formatDecimal(Math.round(radToDeg(normalizeAngle(rad)) * 10) / 10, 1);

/** Rotates shapes around their common centroid so the first one ends at `targetDeg`. */
function rotateTo(shapes: Shape[], reference: Shape, targetDeg: number): Map<string, Placement> {
  const delta = degToRad(targetDeg) - reference.placement.rotation;
  const pivot = shapes.length === 1 ? reference.placement.center : centroidOf(shapes);
  return new Map(transformShapes(shapes, pivot, delta, [0, 0]).map((s) => [s.id, s.placement]));
}

function RotationInput({ shapes, reference, locked }: { shapes: Shape[]; reference: Shape; locked?: boolean }) {
  const value = rotationText(reference.placement.rotation);
  return (
    <MetricInput
      label="Drehung"
      inputLabel="Drehung in Grad"
      unit="°"
      value={value}
      disabled={locked}
      title={locked ? 'Position des Stands ist gesperrt' : undefined}
      onCommit={(t) => {
        const deg = parseDecimal(t);
        if (!Number.isFinite(deg)) return false;
        setPlacements(rotateTo(shapes, reference, deg), 'Drehen');
      }}
    />
  );
}

export function PropertiesPanel() {
  const project = useProjectStore((s) => s.project);
  const targets = useSelection((s) => s.targets);
  if (!project) return null;

  let body;
  const only = targets.length === 1 ? targets[0]! : undefined;
  if (targets.length === 0) body = <ProjectProps project={project} />;
  else if (only?.type === 'footprint') {
    const fp = project.footprints.find((f) => f.id === only.id);
    body = fp ? <FootprintProps key={fp.id} project={project} fp={fp} /> : null;
  } else if (only?.type === 'stand') {
    const stand = project.stands.find((s) => s.id === only.id);
    body = stand ? <StandProps project={project} stand={stand} /> : null;
  } else if (only?.type === 'fence') {
    const chain = chainOf(project, only.id);
    body = chain ? <FenceChainProps project={project} chain={chain} /> : null;
  } else if (only?.type === 'fenceElement') {
    body = <FenceElementProps project={project} target={only} />;
  } else if (only?.type === 'node') {
    const node = project.nodes.find((n) => n.id === only.id);
    body = node ? <NodeProps key={node.id} project={project} node={node} /> : null;
  } else if (only?.type === 'segment') {
    const seg = project.segments.find((x) => x.id === only.id);
    body = seg ? <SegmentProps key={seg.id} project={project} seg={seg} /> : null;
  } else if (only?.type === 'safety') {
    const o = project.safety.find((x) => x.id === only.id);
    body = o ? <SafetyProps key={o.id} object={o} /> : null;
  } else body = <MultiProps project={project} />;

  return (
    <section className="inspector-section" aria-label="Eigenschaften">
      {body}
    </section>
  );
}

function ProjectProps({ project }: { project: Project }) {
  return (
    <>
      <InspectorHead label="Projekt" title={project.name} testId="props-name" />
      <p className="hint">Ein Objekt auf der Karte anklicken, um seine Eigenschaften zu sehen.</p>
    </>
  );
}

function FootprintProps({ project, fp }: { project: Project; fp: Footprint }) {
  const entry = entryOf(project, fp);
  const size = footprintSize(project, fp);
  const shape = projectShapeIndex(project).byId.get(fp.id)!;
  const stand = project.stands.find((s) => s.id === fp.standId);
  const individual = hasIndividualSize(fp.kind);
  const labelName = fp.kind === 'pitch' ? 'Betreiber' : 'Bezeichnung';

  const commitSize = (which: 'width' | 'depth') => (t: string) => {
    const v = parseDecimal(t);
    if (!(v >= SIZE_LIMITS.min && v <= SIZE_LIMITS.max)) return false;
    setFootprintSize(fp.id, { ...size, [which]: v });
  };

  const label = hasFootprintLabel(fp.kind) && fp.label?.trim() ? ` · ${fp.label.trim()}` : '';
  const zone = isZoneKind(fp.kind);
  const area = shapeArea(shape);
  return (
    <>
      <InspectorHead
        title={zone && stand ? stand.name?.trim() || entry.name : entry.name}
        type={
          zone
            ? `${KIND_LABEL[fp.kind]} · ${fp.outline?.length ?? 0} Ecken · ${formatDecimal(area, 1)} m²`
            : `${KIND_LABEL[fp.kind]} ${formatDecimal(size.width)} × ${formatDecimal(size.depth)} m · ${formatDecimal(area, 1)} m²${label}`
        }
      />
      <MetricGrid>
        {zone ? (
          <Metric label="Ecken">{fp.outline?.length ?? 0}</Metric>
        ) : individual ? (
          <>
            <MetricInput label="Breite" inputLabel="Breite in Metern" unit="m" value={formatDecimal(size.width)} onCommit={commitSize('width')} />
            <MetricInput label="Tiefe" inputLabel="Tiefe in Metern" unit="m" value={formatDecimal(size.depth)} onCommit={commitSize('depth')} />
          </>
        ) : (
          <>
            <Metric label="Breite">{formatFixed(size.width, 2)} m</Metric>
            <Metric label="Tiefe">{formatFixed(size.depth, 2)} m</Metric>
          </>
        )}
        <RotationInput shapes={[shape]} reference={shape} locked={!!stand?.locked} />
        <Metric label="Fläche">{formatDecimal(area, 1)} m²</Metric>
      </MetricGrid>
      {individual && fp.size && (
        <button type="button" className="link" onClick={() => setFootprintSize(fp.id, null)}>
          Katalogmaß verwenden
        </button>
      )}
      <dl className="props">
        <dt>Mittelpunkt</dt>
        <dd data-testid="props-center">{formatCoordinate(fp.placement.center)}</dd>
        {hasFootprintLabel(fp.kind) && (
          <>
            <dt>{labelName}</dt>
            <dd>
              <CommitInput key={fp.label ?? ''} label={labelName} value={fp.label ?? ''} onCommit={(t) => setFootprintLabel(fp.id, t)} />
            </dd>
          </>
        )}
        {isStandKind(fp.kind) && (
          <>
            <dt>{STAND_TEXT[standKindOf(fp.kind)].one}</dt>
            <dd>{stand ? standName(stand) : 'keine'}</dd>
          </>
        )}
        {isOwnerFootprint(fp) && <StaffRow ownerId={fp.id} staff={fp.staff} />}
        {isOwnerFootprint(fp) && <OwnerNetworkRows project={project} ownerId={fp.id} />}
      </dl>
      <FoodTruckPower project={project} fp={fp} />
      <div className="props-actions">
        {stand && !zone && (
          <button type="button" onClick={() => detachFromStand([fp.id])}>
            {STAND_TEXT[stand.kind].detach}
          </button>
        )}
        {!stand && isStandKind(fp.kind) && (
          <StandNameForm
            kind={standKindOf(fp.kind)}
            label={STAND_TEXT[standKindOf(fp.kind)].create}
            onSubmit={(name) => {
              const id = joinStand([fp.id], name);
              if (id) useSelection.getState().set([{ type: 'stand', id }]);
            }}
          />
        )}
        <button type="button" onClick={() => deleteFootprints([fp.id])}>
          Löschen
        </button>
      </div>
    </>
  );
}

function StandProps({ project, stand }: { project: Project; stand: Stand }) {
  const shapes = standShapes(project, stand);
  const reference = shapes.find((s) => s.id === stand.referenceFootprintId) ?? shapes[0];
  const counts = new Map<string, number>();
  for (const id of stand.footprintIds) {
    const fp = project.footprints.find((f) => f.id === id);
    if (fp) counts.set(entryOf(project, fp).name, (counts.get(entryOf(project, fp).name) ?? 0) + 1);
  }
  const text = STAND_TEXT[stand.kind];
  const fittable = isFittable(stand.kind);
  const zone = isZoneKind(stand.kind);
  const n = stand.footprintIds.length;
  const corners = zone && n === 1 ? (project.footprints.find((f) => f.id === stand.footprintIds[0])?.outline?.length ?? 0) : 0;
  const area = standArea(shapes);
  return (
    <>
      <InspectorHead
        title={stand.name?.trim() || text.unnamed}
        type={`${text.one} · ${n} ${n === 1 ? text.part : text.parts} · ${formatDecimal(area, 1)} m²`}
        testId="stand-title"
      />
      <MetricGrid>
        <Metric label="Fläche">{formatDecimal(area, 1)} m²</Metric>
        {reference && <RotationInput shapes={shapes} reference={reference} locked={!!stand.locked} />}
        {corners ? <Metric label="Ecken">{corners}</Metric> : <Metric label={text.parts}>{n}</Metric>}
        {fittable && <StandItemsMetric project={project} standId={stand.id} />}
      </MetricGrid>
      <dl className="props">
        <dt>Name</dt>
        <dd>
          <CommitInput
            key={stand.name ?? ''}
            label={text.nameLabel}
            placeholder="Name eingeben"
            value={stand.name ?? ''}
            onCommit={(t) => renameStand(stand.id, t)}
          />
        </dd>
        {!zone && (
          <>
            <dt>Betreiber</dt>
            <dd>
              <CommitInput
                key={stand.operator ?? DEFAULT_OPERATOR}
                label="Betreiber"
                placeholder="Betreiber eingeben"
                value={stand.operator ?? DEFAULT_OPERATOR}
                onCommit={(t) => setStandOperator(stand.id, t)}
              />
            </dd>
          </>
        )}
        <StaffRow ownerId={stand.id} staff={stand.staff} />
        <dt>Farbe</dt>
        <dd>
          <StandColorPicker stand={stand} />
        </dd>
        <dt>Position</dt>
        <dd>
          <label className="checkbox">
            <input type="checkbox" checked={!!stand.locked} onChange={(e) => setStandLocked(stand.id, e.target.checked)} />
            gesperrt (nicht verschieben/drehen)
          </label>
        </dd>
        {!zone && (
          <>
            <dt>{text.parts}</dt>
            <dd>
              {[...counts].map(([name, n]) => (
                <div key={name}>
                  {n} × {name}
                </div>
              ))}
            </dd>
          </>
        )}
        <OwnerNetworkRows project={project} ownerId={stand.id} />
      </dl>
      {zone ? (
        <InfoHint>
          Ecken ziehen ändert die Form, ein Punkt auf einer Kante fügt eine Ecke ein, eine Ecke auf ihre Nachbarecke gezogen entfernt sie. Die Items
          bleiben dabei stehen.
        </InfoHint>
      ) : (
        <p className="hint">{`Doppelklick auf ${stand.kind === 'stand' ? 'ein Zelt wählt nur dieses Zelt' : 'eine Fläche wählt nur diese Fläche'}.`}</p>
      )}
      <div className="props-actions">
        {fittable && (
          <button
            type="button"
            disabled={!stand.name?.trim()}
            title={!stand.name?.trim() ? 'Erst einen Namen vergeben' : FIT_TITLE[stand.kind]}
            onClick={() => openStandEditor(stand.id)}
          >
            {text.fit}
          </button>
        )}
        {!zone && (
          <button type="button" onClick={() => dissolveStand(stand.id)}>
            {text.dissolve}
          </button>
        )}
        <button type="button" onClick={() => deleteFootprints([...stand.footprintIds])}>
          Löschen
        </button>
      </div>
    </>
  );
}

function StandItemsMetric({ project, standId }: { project: Project; standId: string }) {
  const frame = standFrame(project, standId);
  const n = frame ? standItems(project, frame).length : 0;
  return (
    <Metric label="Items" testId={n ? 'stand-item-count' : undefined}>
      {n}
    </Metric>
  );
}

/** Palette swatches plus a free colour field. */
function StandColorPicker({ stand }: { stand: Stand }) {
  return (
    <div className="color-picker" role="group" aria-label="Standfarbe">
      {STAND_PALETTE.map((c) => (
        <button
          key={c}
          type="button"
          className={`color-swatch${stand.color.toLowerCase() === c ? ' is-active' : ''}`}
          style={{ background: c }}
          aria-label={`Farbe ${c}`}
          aria-pressed={stand.color.toLowerCase() === c}
          onClick={() => setStandColor(stand.id, c)}
        />
      ))}
      <input
        type="color"
        aria-label="Eigene Standfarbe"
        value={stand.color}
        onChange={(e) => setStandColor(stand.id, e.target.value)}
      />
    </div>
  );
}

/** Name input that must be filled before a new stand is created. */
function StandNameForm({
  label,
  kind,
  disabled,
  title,
  onSubmit,
}: {
  label: string;
  kind: Stand['kind'];
  disabled?: boolean;
  title?: string;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !disabled) onSubmit(name.trim());
  };
  return (
    <form className="stand-name-form" onSubmit={submit}>
      <input
        aria-label={STAND_TEXT[kind].newName}
        placeholder={STAND_TEXT[kind].placeholder}
        value={name}
        disabled={disabled}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" disabled={disabled || !name.trim()} title={title ?? (name.trim() ? undefined : 'Bitte zuerst einen Namen eingeben')}>
        {label}
      </button>
    </form>
  );
}

function MultiProps({ project }: { project: Project }) {
  const targets = useSelection((s) => s.targets);
  const ids = selectedFootprintIds(project, targets);
  const fenceRuns = selectedFenceRunIds(project, targets);
  for (const t of targets) if (t.type === 'fenceElement') fenceRuns.add(t.id);
  const chains = new Set([...fenceRuns].map((id) => chainOf(project, id)?.id));
  const nodeIds = selectedNodeIds(targets);
  const segmentIds = selectedSegmentIds(targets);
  const safetyIds = selectedSafetyIds(targets);
  const check = checkJoin(project, ids);
  const named = check.ok ? check.plan.named : [];
  const [keepName, setKeepName] = useState<string | null>(null);
  const chosen = keepName && named.some((n) => n.name === keepName) ? keepName : named[0]?.name;
  const merging = check.ok && check.plan.standIds.length > 1;
  const kind: Stand['kind'] = check.ok ? check.plan.kind : 'stand';
  const joinLabel = merging ? STAND_TEXT[kind].merge : STAND_TEXT[kind].join;

  const join = (name?: string) => {
    const id = joinStand(ids, name);
    if (id) useSelection.getState().set([{ type: 'stand', id }]);
  };

  const count = ids.length + chains.size + nodeIds.length + segmentIds.length + safetyIds.length;
  return (
    <>
      <InspectorHead title={`${count} Objekte ausgewählt`} />
      <ul className="plain-list">
        {ids.slice(0, 8).map((id) => {
          const fp = project.footprints.find((f) => f.id === id)!;
          return <li key={id}>{footprintName(project, fp)}</li>;
        })}
        {ids.length > 8 && <li>… und {ids.length - 8} weitere</li>}
        {chains.size > 0 && <li>{chains.size === 1 ? '1 Zaunzug' : `${chains.size} Zaunzüge`}</li>}
        {nodeIds.length > 0 && <li>{nodeIds.length === 1 ? '1 Netzobjekt' : `${nodeIds.length} Netzobjekte`}</li>}
        {segmentIds.length > 0 && <li>{segmentIds.length === 1 ? '1 Leitung' : `${segmentIds.length} Leitungen`}</li>}
        {safetyIds.length > 0 && <li>{safetyIds.length === 1 ? '1 Sicherheitsobjekt' : `${safetyIds.length} Sicherheitsobjekte`}</li>}
      </ul>
      {ids.length > 0 && check.ok && named.length > 1 && (
        <fieldset className="name-choice">
          <legend>Welcher Name bleibt?</legend>
          {named.map((n) => (
            <label key={n.id}>
              <input type="radio" name="keep-name" checked={chosen === n.name} onChange={() => setKeepName(n.name)} />
              {n.name}
            </label>
          ))}
        </fieldset>
      )}
      <div className="props-actions">
        {ids.length > 0 &&
          (check.ok && named.length === 0 ? (
            <StandNameForm label={joinLabel} kind={kind} onSubmit={(name) => join(name)} />
          ) : (
            <button
              type="button"
              onClick={() => join(named.length > 1 ? chosen : undefined)}
              disabled={!check.ok}
              title={check.ok ? `Name bleibt: „${chosen}“` : JOIN_PROBLEM_TEXT[check.problem]}
            >
              {joinLabel}
            </button>
          ))}
        <button type="button" onClick={() => deleteSelection(ids, [...fenceRuns], nodeIds, segmentIds, safetyIds)}>
          Löschen
        </button>
      </div>
      {ids.length > 0 && !check.ok && <p className="hint">{JOIN_PROBLEM_TEXT[check.problem]}</p>}
    </>
  );
}

function FenceChainProps({ project, chain }: { project: Project; chain: FenceChain }) {
  const material = useMemo(() => chainMaterial(project, chain), [project, chain]);
  const runs = chainRuns(project, chain);
  const members = new Set(chain.runIds);
  const gaps = fenceGaps(project).filter((g) => members.has(g.nextId));
  const locked = runs.some((r) => r.locked);
  const boundaries = runs.filter((r) => r.boundary).length;
  return (
    <>
      <InspectorHead title="Zaunzug" type={`${chain.closed ? 'Ring' : 'Offen'} · ${runs.length} ${runs.length === 1 ? 'Abschnitt' : 'Abschnitte'}`} />
      <dl className="props">
        <dt>Abschnitte</dt>
        <dd>{runs.length}</dd>
        <dt>Form</dt>
        <dd>{chain.closed ? 'geschlossener Ring' : 'offen'}</dd>
        <dt>Lage</dt>
        <dd>
          <label className="checkbox">
            <input type="checkbox" checked={locked} onChange={(e) => setFenceLocked(chain.runIds, e.target.checked)} />
            gesperrt (nicht verschieben/drehen/ändern)
          </label>
        </dd>
        <dt>Genehmigungsplan</dt>
        <dd>
          <label className="checkbox" title="Nur Außenbegrenzungen erscheinen im Genehmigungsplan">
            <input
              type="checkbox"
              checked={boundaries === runs.length}
              ref={(el) => {
                if (el) el.indeterminate = boundaries > 0 && boundaries < runs.length;
              }}
              onChange={(e) => setFenceBoundary(chain.runIds, e.target.checked)}
            />
            Außenbegrenzung{boundaries > 0 && boundaries < runs.length ? ` (${boundaries} von ${runs.length} Abschnitten)` : ''}
          </label>
        </dd>
        {gaps.length > 0 && (
          <>
            <dt>Lücke</dt>
            <dd>{gaps.map((g) => `${formatDecimal(g.gap, 2)} m`).join(', ')}</dd>
          </>
        )}
      </dl>
      <h4>Material</h4>
      <MaterialTable material={material} testId="fence-chain-material" />
      <InfoHint>
        {locked
          ? 'Die Lage ist gesperrt. Elemente lassen sich weiterhin anklicken und beweglich machen.'
          : 'Enden und Knicke ziehen ändert Richtung und Elementzahl (Umschalt: 15°-Schritte). Ein Element anklicken, um es beweglich zu machen.'}
      </InfoHint>
      <div className="props-actions">
        <button type="button" onClick={() => deleteSelection([], [...chain.runIds])}>
          Löschen
        </button>
      </div>
    </>
  );
}

const SIDE_TEXT: Record<FenceSide, string> = { start: 'Anfang', end: 'Ende' };
const otherSide = (side: FenceSide): FenceSide => (side === 'start' ? 'end' : 'start');

function FenceElementProps({ project, target }: { project: Project; target: Extract<Target, { type: 'fenceElement' }> }) {
  const run = project.fences.find((r) => r.id === target.id);
  const chain = run && chainOf(project, run.id);
  if (!run || !chain) return null;
  const runs = chainRuns(project, chain);
  const runIndex = runs.findIndex((r) => r.id === run.id);
  const before = runs.slice(0, runIndex).reduce((n, r) => n + r.count, 0);
  const total = runs.reduce((n, r) => n + r.count, 0);
  const roller = run.rollers.find((r) => r.elementIndex === target.index);
  const exit = fenceExitAt(project, run.id, target.index);
  const L = project.settings.fenceElementLength;

  return (
    <>
      <InspectorHead title="Zaunelement" type={`Element ${before + target.index + 1} von ${total}`} />
      <dl className="props">
        <dt>Element</dt>
        <dd data-testid="fence-element-position">
          {before + target.index + 1} von {total}
        </dd>
        <dt>Abschnitt</dt>
        <dd>
          {runIndex + 1} von {runs.length} ({run.count} {run.count === 1 ? 'Element' : 'Elemente'}, {formatFixed(runLength(run.count, L), 2)} m)
        </dd>
        <dt>Beweglich</dt>
        <dd data-testid="fence-element-roller">{roller ? `ja, Rolle am ${SIDE_TEXT[roller.side]}` : 'nein'}</dd>
        <dt>Notausgang</dt>
        <dd data-testid="fence-element-exit">
          {exit ? (
            <button type="button" className="link" onClick={() => useSelection.getState().set([{ type: 'safety', id: exit.id }])}>
              {exit.name.trim() || 'Notausgang'}
            </button>
          ) : (
            'nein'
          )}
        </dd>
        <dt>Genehmigungsplan</dt>
        <dd>
          <label className="checkbox">
            <input type="checkbox" checked={!!run.boundary} onChange={(e) => setFenceBoundary([run.id], e.target.checked)} />
            Abschnitt ist Außenbegrenzung
          </label>
        </dd>
      </dl>
      <div className="props-actions">
        {roller ? (
          <>
            <button type="button" onClick={() => setFenceRoller(run.id, target.index, otherSide(roller.side))}>
              Seite wechseln
            </button>
            <button type="button" onClick={() => setFenceRoller(run.id, target.index, null)}>
              Rolle entfernen
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setFenceRoller(run.id, target.index, target.side)}>
            Beweglich machen
          </button>
        )}
        {!exit && (
          <button
            type="button"
            title="Das Element öffnet sich im Notfall; ein Nachbar-Element daneben verbreitert den Ausgang auf 2 Elemente"
            onClick={() => {
              const id = openFenceExit({ runId: run.id, elementIndex: target.index, side: outwardSide(project, run, target.index) });
              if (id) useSelection.getState().set([{ type: 'safety', id }]);
            }}
          >
            Als Notausgang
          </button>
        )}
        <button type="button" onClick={() => useSelection.getState().set([{ type: 'fence', id: chain.id }])}>
          Zaunzug auswählen
        </button>
        <button type="button" onClick={() => deleteSelection([], [run.id])}>
          Abschnitt löschen
        </button>
      </div>
    </>
  );
}
