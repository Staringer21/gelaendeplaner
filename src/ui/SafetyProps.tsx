import { SAFETY } from '../domain/config';
import { degToRad, distance, normalizeAngle, radToDeg } from '../domain/geometry/vec';
import { polylineLength } from '../domain/network/graph';
import { countableWidth, exitCapacity } from '../domain/safety/capacity';
import { AREA_LABEL, EXIT_LABEL, LABEL_SIZE_TEXT, safetyKindName, safetyName, SYMBOLS } from '../domain/safety/catalog';
import { polygonArea } from '../domain/safety/geometry';
import type { ExitKind, PlanLabelSize, SafetyAreaKind, SafetyObject, SafetySymbolKind } from '../domain/types';
import { deleteSelection, setStaff, updateSafetyObject } from '../store/commands';
import { CommitInput } from './CommitInput';
import { InspectorHead, Metric, MetricGrid, MetricInput } from './Inspector';
import { formatDecimal, formatFixed, formatInteger, parseDecimal } from './names';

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

/** Inspector of one safety object. */
export function SafetyProps({ object: o }: { object: SafetyObject }) {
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
    case 'route': {
      const len = polylineLength(o.points);
      type = `Rettungsweg · ${formatFixed(o.width, 2)} m breit · ${formatFixed(len, 1)} m lang`;
      body = (
        <>
          <MetricGrid>
            <WidthInput label="Breite" value={o.width} onCommit={(width) => update({ width }, 'Breite ändern')} />
            <Metric label="Länge">{formatFixed(len, 1)} m</Metric>
          </MetricGrid>
          {o.width < SAFETY.minWidth && <p className="alert alert--error">Rettungswege müssen mindestens 1,20 m breit sein.</p>}
          <dl className="props">{nameRow('Rettungsweg')}</dl>
          <p className="hint">Die Pfeile zeigen die Fluchtrichtung: vom ersten zum letzten Punkt.</p>
          <div className="props-actions">
            <button type="button" onClick={() => update({ points: [...o.points].reverse() }, 'Richtung umkehren')}>
              Richtung umkehren
            </button>
          </div>
        </>
      );
      break;
    }
    case 'exit': {
      const capacity = exitCapacity(o.width);
      type = `${EXIT_LABEL[o.kind]} · lichte Breite ${formatFixed(o.width, 2)} m`;
      body = (
        <>
          <MetricGrid>
            <WidthInput label="Lichte Breite" value={o.width} onCommit={(width) => update({ width }, 'Breite ändern')} />
            <Metric label="Anrechenbar" testId="exit-countable">
              {formatFixed(countableWidth(o.width), 2)} m
            </Metric>
            <Metric label="Kapazität" testId="exit-capacity">
              {formatInteger(capacity)} Pers.
            </Metric>
            <AngleInput label="Richtung" value={o.direction} onCommit={(direction) => update({ direction }, 'Drehen')} />
          </MetricGrid>
          {o.width < SAFETY.minWidth && <p className="alert alert--error">Ausgänge brauchen mindestens 1,20 m lichte Breite.</p>}
          <dl className="props">
            {nameRow(EXIT_LABEL[o.kind])}
            <dt>Art</dt>
            <dd>
              <select aria-label="Art des Ausgangs" value={o.kind} onChange={(e) => update({ kind: e.target.value as ExitKind }, 'Art ändern')}>
                {(Object.keys(EXIT_LABEL) as ExitKind[]).map((k) => (
                  <option key={k} value={k}>
                    {EXIT_LABEL[k]}
                  </option>
                ))}
              </select>
            </dd>
          </dl>
          <p className="hint">Je angefangene 0,60 m über 1,20 m zählen nur volle Schritte: 600 Personen je 1,20 m.</p>
          <div className="props-actions">
            <button type="button" onClick={() => update({ direction: o.direction + Math.PI }, 'Richtung umkehren')}>
              Richtung umkehren
            </button>
          </div>
        </>
      );
      break;
    }
    case 'symbol':
      body = (
        <dl className="props">
          <dt>Symbol</dt>
          <dd>
            <select aria-label="Symbol" value={o.kind} onChange={(e) => update({ kind: e.target.value as SafetySymbolKind }, 'Symbol ändern')}>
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
