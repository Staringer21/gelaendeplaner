import type { ReactNode } from 'react';
import { SAFETY } from '../domain/config';
import { degToRad, distance, normalizeAngle, radToDeg } from '../domain/geometry/vec';
import { polylineLength } from '../domain/network/graph';
import { isAttachable, symbolPosition } from '../domain/safety/attach';
import { countableWidth, exitCapacity } from '../domain/safety/capacity';
import { AREA_LABEL, BOUNDARY_LABEL, EXIT_LABEL, LABEL_SIZE_TEXT, safetyKindName, safetyName, SYMBOLS } from '../domain/safety/catalog';
import { exitWidth, snapArrow } from '../domain/safety/exits';
import { polygonArea } from '../domain/safety/geometry';
import type { CorridorExit, FenceExit, PlanLabelSize, Project, SafetyAreaKind, SafetyObject, SafetySymbol, SafetySymbolKind } from '../domain/types';
import { deleteSelection, setStaff, updateSafetyObject } from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { CommitInput } from './CommitInput';
import { InspectorHead, Metric, MetricGrid, MetricInput } from './Inspector';
import { footprintName, formatDecimal, formatFixed, formatInteger, parseDecimal } from './names';
import { InfoHint } from './InfoHint';

/** Angle shown to the user: degrees in [0, 360), one decimal. */
const degrees = (rad: number) => formatDecimal(Math.round(radToDeg(normalizeAngle(rad)) * 10) / 10, 1);

/** Width field in metres; rejects anything below 0.1 m or above 100 m. */
function WidthInput({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  return (
    <MetricInput
      label={label}
      inputLabel={`${label} in Metern`}
      unit="m"
      value={formatDecimal(value)}
      onCommit={(t) => {
        const v = parseDecimal(t);
        if (!(v >= 0.1 && v <= 100)) return false;
        onCommit(v);
      }}
    />
  );
}

function AngleInput({ label, value, onCommit }: { label: string; value: number; onCommit: (rad: number) => void }) {
  return (
    <MetricInput
      label={label}
      inputLabel={`${label} in Grad`}
      unit="°"
      value={degrees(value)}
      onCommit={(t) => {
        const deg = parseDecimal(t);
        if (!Number.isFinite(deg)) return false;
        onCommit(degToRad(deg));
      }}
    />
  );
}

/** The eight arrow directions (radians counter-clockwise from east, in 45° steps). */
const ARROW_NAMES = ['Osten', 'Nordosten', 'Norden', 'Nordwesten', 'Westen', 'Südwesten', 'Süden', 'Südosten'];
const arrowIndex = (rad: number) => Math.round(snapArrow(rad) / (Math.PI / 4)) % 8;

/** Arrow direction of a corridor exit: eight directions, turned in steps of 45°. */
function ArrowControl({ exit }: { exit: CorridorExit }) {
  const set = (rad: number) => updateSafetyObject(exit.id, { arrow: snapArrow(rad) }, 'Pfeil drehen');
  const step = Math.PI / 4;
  return (
    <>
      <dt>Pfeil</dt>
      <dd className="arrow-control">
        <button type="button" className="btn btn--icon" aria-label="Pfeil 45° gegen den Uhrzeigersinn drehen" onClick={() => set(exit.arrow + step)}>
          ↺
        </button>
        <select aria-label="Richtung des Pfeils" value={arrowIndex(exit.arrow)} onChange={(e) => set(Number(e.target.value) * step)}>
          {ARROW_NAMES.map((name, i) => (
            <option key={name} value={i}>
              {`${name} (${i * 45}°)`}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn--icon" aria-label="Pfeil 45° im Uhrzeigersinn drehen" onClick={() => set(exit.arrow - step)}>
          ↻
        </button>
      </dd>
    </>
  );
}

/** Where an attached sign hangs, with a button to detach it. */
function AttachedRow({ project, sign }: { project: Project; sign: SafetySymbol }) {
  const fp = project.footprints.find((f) => f.id === sign.attached?.footprintId);
  if (!sign.attached || !fp) return null;
  return (
    <>
      <dt>Hängt an</dt>
      <dd>
        <span data-testid="symbol-attached">{footprintName(project, fp)}</span>
        <button
          type="button"
          className="link"
          onClick={() => {
            const at = symbolPosition(project, sign);
            if (at) updateSafetyObject(sign.id, { attached: undefined, position: at }, 'Lösen');
          }}
        >
          Lösen
        </button>
      </dd>
    </>
  );
}

/** Inspector of one safety object. */
export function SafetyProps({ object: o }: { object: SafetyObject }) {
  const project = useProjectStore((s) => s.project)!;
  const update = (patch: Parameters<typeof updateSafetyObject>[1], label?: string) => updateSafetyObject(o.id, patch, label);
  const nameRow = (placeholder: string) => (
    <>
      <dt>Name</dt>
      <dd>
        <CommitInput
          key={(o as { name: string }).name}
          label="Name"
          placeholder={placeholder}
          value={(o as { name: string }).name}
          onCommit={(t) => update({ name: t.trim() }, 'Umbenennen')}
        />
      </dd>
    </>
  );

  let type = safetyKindName(o);
  let body;
  switch (o.type) {
    case 'area': {
      const m2 = polygonArea(o.points);
      type = `${AREA_LABEL[o.kind]} · ${formatInteger(m2)} m²`;
      body = (
        <>
          <MetricGrid>
            <Metric label="Fläche">{formatInteger(m2)} m²</Metric>
            <Metric label="Ecken">{o.points.length}</Metric>
          </MetricGrid>
          <dl className="props">
            {nameRow(AREA_LABEL[o.kind])}
            <dt>Art</dt>
            <dd>
              <select aria-label="Art der Fläche" value={o.kind} onChange={(e) => update({ kind: e.target.value as SafetyAreaKind }, 'Art ändern')}>
                {(Object.keys(AREA_LABEL) as SafetyAreaKind[]).map((k) => (
                  <option key={k} value={k}>
                    {AREA_LABEL[k]}
                  </option>
                ))}
              </select>
            </dd>
          </dl>
        </>
      );
      break;
    }
    case 'boundary': {
      const len = polylineLength(o.points);
      type = `${BOUNDARY_LABEL} · ${formatFixed(len, 1)} m`;
      body = (
        <>
          <MetricGrid>
            <Metric label="Länge">{formatFixed(len, 1)} m</Metric>
            <Metric label="Punkte">{o.points.length}</Metric>
          </MetricGrid>
          <InfoHint>Erscheint im Genehmigungsplan wie eine Außenbegrenzung, braucht aber keine Zaunelemente.</InfoHint>
        </>
      );
      break;
    }
    case 'exit':
      if (o.form === 'corridor') {
        const len = polylineLength(o.points);
        const capacity = exitCapacity(o.width);
        type = `Notausgang mit Korridor · ${formatFixed(o.width, 2)} m breit · ${formatFixed(len, 1)} m lang`;
        body = (
          <>
            <MetricGrid>
              <WidthInput label="Breite" value={o.width} onCommit={(width) => update({ width }, 'Breite ändern')} />
              <Metric label="Länge">{formatFixed(len, 1)} m</Metric>
              <Metric label="Anrechenbar" testId="exit-countable">
                {formatFixed(countableWidth(o.width), 2)} m
              </Metric>
              <Metric label="Kapazität" testId="exit-capacity">
                {formatInteger(capacity)} Pers.
              </Metric>
            </MetricGrid>
            {o.width < SAFETY.minWidth && <p className="alert alert--error">Notausgänge brauchen mindestens 1,20 m Breite.</p>}
            <dl className="props">
              {nameRow(EXIT_LABEL)}
              <ArrowControl exit={o} />
            </dl>
            <InfoHint>Am letzten Punkt steht das Notausgang-Schild mit dem Richtungspfeil. Führt der Korridor durch einen Zaun, setze dort einen Notausgang im Zaun.</InfoHint>
            <div className="props-actions">
              <button type="button" onClick={() => update({ points: [...o.points].reverse(), arrow: snapArrow(o.arrow + Math.PI) }, 'Richtung umkehren')}>
                Richtung umkehren
              </button>
            </div>
          </>
        );
      } else {
        body = <FenceExitBody project={project} exit={o} nameRow={nameRow(EXIT_LABEL)} />;
        type = `Notausgang im Zaun · ${o.count} ${o.count === 1 ? 'Element' : 'Elemente'} · ${formatFixed(exitWidth(project, o), 2)} m`;
      }
      break;
    case 'symbol':
      body = (
        <dl className="props">
          <dt>Symbol</dt>
          <dd>
            <select
              aria-label="Symbol"
              value={o.kind}
              onChange={(e) => {
                const kind = e.target.value as SafetySymbolKind;
                // Only extinguishers hang at a footprint; other signs stay where they are, free.
                const at = o.attached && !isAttachable(kind) ? symbolPosition(project, o) : null;
                update(at ? { kind, attached: undefined, position: at } : { kind }, 'Symbol ändern');
              }}
            >
              {SYMBOLS.map((d) => (
                <option key={d.kind} value={d.kind}>
                  {d.label}
                </option>
              ))}
            </select>
          </dd>
          <dt>Hinweis</dt>
          <dd>
            <CommitInput key={o.note} label="Hinweis" placeholder="z. B. 6 kg" value={o.note} onCommit={(t) => update({ note: t.trim() }, 'Hinweis ändern')} />
          </dd>
          <AttachedRow project={project} sign={o} />
        </dl>
      );
      break;
    case 'dimension': {
      const len = distance(o.from, o.to);
      type = `Bemaßung · ${formatFixed(len, 2)} m`;
      body = (
        <MetricGrid>
          <Metric label="Länge">{formatFixed(len, 2)} m</Metric>
        </MetricGrid>
      );
      break;
    }
    case 'label':
      body = (
        <>
          <MetricGrid>
            <AngleInput label="Drehung" value={o.rotation} onCommit={(rotation) => update({ rotation }, 'Drehen')} />
          </MetricGrid>
          <dl className="props">
            <dt>Text</dt>
            <dd>
              <CommitInput
                key={o.text}
                label="Text"
                value={o.text}
                onCommit={(t) => {
                  if (!t.trim()) return false;
                  update({ text: t.trim() }, 'Text ändern');
                }}
              />
            </dd>
            <dt>Größe</dt>
            <dd>
              <select aria-label="Schriftgröße" value={o.size} onChange={(e) => update({ size: e.target.value as PlanLabelSize }, 'Größe ändern')}>
                {(Object.keys(LABEL_SIZE_TEXT) as PlanLabelSize[]).map((k) => (
                  <option key={k} value={k}>
                    {LABEL_SIZE_TEXT[k]}
                  </option>
                ))}
              </select>
            </dd>
          </dl>
        </>
      );
      break;
  }

  return (
    <>
      <InspectorHead title={safetyName(o)} type={type} />
      {body}
      <div className="props-actions">
        <button type="button" onClick={() => deleteSelection([], [], [], [], [o.id])}>
          Löschen
        </button>
      </div>
    </>
  );
}

/** Fence exit: width from its elements, arrow side, back to one element. */
function FenceExitBody({ project, exit: o, nameRow }: { project: Project; exit: FenceExit; nameRow: ReactNode }) {
  const width = exitWidth(project, o);
  return (
    <>
      <MetricGrid>
        <Metric label="Lichte Breite" testId="exit-width">
          {formatFixed(width, 2)} m
        </Metric>
        <Metric label="Elemente">{o.count}</Metric>
        <Metric label="Anrechenbar" testId="exit-countable">
          {formatFixed(countableWidth(width), 2)} m
        </Metric>
        <Metric label="Kapazität" testId="exit-capacity">
          {formatInteger(exitCapacity(width))} Pers.
        </Metric>
      </MetricGrid>
      <dl className="props">{nameRow}</dl>
      <InfoHint>
        Das Zaunelement öffnet sich im Notfall. Mit dem Notausgang-Werkzeug ein Nachbar-Element anklicken, um den Ausgang auf 2 Elemente zu verbreitern.
      </InfoHint>
      <div className="props-actions">
        <button type="button" onClick={() => updateSafetyObject(o.id, { side: o.side === 1 ? -1 : 1 }, 'Pfeil umdrehen')}>
          Pfeil umdrehen
        </button>
        {o.count === 2 && (
          <button type="button" onClick={() => updateSafetyObject(o.id, { count: 1 }, 'Notausgang verkleinern')}>
            Auf 1 Element verkleinern
          </button>
        )}
      </div>
    </>
  );
}

/** "Mitwirkende" row of a stand, stage or single area (counts for the permit plans). */
export function StaffRow({ ownerId, staff }: { ownerId: string; staff: number | undefined }) {
  return (
    <>
      <dt>Mitwirkende</dt>
      <dd>
        <CommitInput
          key={staff ?? ''}
          label="Mitwirkende"
          inputMode="decimal"
          placeholder="Anzahl"
          value={staff === undefined ? '' : String(staff)}
          onCommit={(t) => {
            if (!t.trim()) return void setStaff(ownerId, null);
            const n = Number(t.trim());
            if (!Number.isInteger(n) || n < 0 || n > 100000) return false;
            setStaff(ownerId, n);
          }}
        />
      </dd>
    </>
  );
}
