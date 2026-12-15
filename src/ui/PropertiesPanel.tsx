import { useState } from 'react';
import { entryOf, footprintSize, hasIndividualSize, SIZE_LIMITS } from '../domain/catalog/footprints';
import { projectShapeIndex, type Shape } from '../domain/footprints/shapes';
import { degToRad, normalizeAngle, radToDeg } from '../domain/geometry/vec';
import { SCHEMA_VERSION } from '../domain/project';
import { checkJoin, standArea, standShapes, type JoinProblem } from '../domain/stands/grouping';
import { centroidOf, transformShapes } from '../domain/stands/snapping';
import type { Footprint, Placement, Project, Stand } from '../domain/types';
import {
  deleteFootprints,
  detachFromStand,
  dissolveStand,
  joinStand,
  renameStand,
  setFootprintLabel,
  setFootprintSize,
  setPlacements,
} from '../store/commands';
import { useProjectStore } from '../store/projectStore';
import { selectedFootprintIds, useSelection } from '../store/selection';
import { CommitInput } from './CommitInput';
import { formatCoordinate, formatResolution } from './format';
import { formatDecimal, footprintName, parseDecimal, standName } from './names';

const JOIN_PROBLEM_TEXT: Record<JoinProblem, string> = {
  empty: 'Nichts ausgewählt.',
  'not-tent': 'Nur Zelte lassen sich zu einem Stand verbinden, keine Stellplätze.',
  'not-right-angled': 'Die Zelte stehen nicht rechtwinklig zueinander.',
  'not-connected': 'Die Zelte berühren sich nicht zu einem zusammenhängenden Verbund.',
};

/** Rotation shown to the user: degrees in [0, 360), one decimal. */
const rotationText = (rad: number) => formatDecimal(Math.round(radToDeg(normalizeAngle(rad)) * 10) / 10, 1);

/** Rotates shapes around their common centroid so the first one ends at `targetDeg`. */
function rotateTo(shapes: Shape[], reference: Shape, targetDeg: number): Map<string, Placement> {
  const delta = degToRad(targetDeg) - reference.placement.rotation;
  const pivot = shapes.length === 1 ? reference.placement.center : centroidOf(shapes);
  return new Map(transformShapes(shapes, pivot, delta, [0, 0]).map((s) => [s.id, s.placement]));
}

function RotationInput({ shapes, reference }: { shapes: Shape[]; reference: Shape }) {
  const value = rotationText(reference.placement.rotation);
  return (
    <CommitInput
      key={value}
      label="Drehung in Grad"
      inputMode="decimal"
      value={value}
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
  if (targets.length === 0) body = <ProjectProps project={project} />;
  else if (targets.length === 1 && targets[0]!.type === 'footprint') {
    const fp = project.footprints.find((f) => f.id === targets[0]!.id);
    body = fp ? <FootprintProps project={project} fp={fp} /> : null;
  } else if (targets.length === 1 && targets[0]!.type === 'stand') {
    const stand = project.stands.find((s) => s.id === targets[0]!.id);
    body = stand ? <StandProps project={project} stand={stand} /> : null;
  } else body = <MultiProps project={project} />;

  return (
    <section className="panel" aria-label="Eigenschaften">
      <h3>Eigenschaften</h3>
      {body}
    </section>
  );
}

function ProjectProps({ project }: { project: Project }) {
  const home = project.settings.homeView;
  return (
    <>
      <dl className="props">
        <dt>Projekt</dt>
        <dd data-testid="props-name">{project.name}</dd>
        <dt>Koordinatensystem</dt>
        <dd>ETRS89 / UTM 32N ({project.crs})</dd>
        <dt>Startansicht</dt>
        <dd data-testid="props-home">
          {formatCoordinate(home.center)}
          <br />
          {formatResolution(home.resolution)}
        </dd>
        <dt>Objekte</dt>
        <dd>
          {project.footprints.length} Zelte/Stellplätze, {project.stands.length} Stände
        </dd>
        <dt>Datenformat</dt>
        <dd>Version {SCHEMA_VERSION}</dd>
      </dl>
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

  const commitSize = (which: 'width' | 'depth') => (t: string) => {
    const v = parseDecimal(t);
    if (!(v >= SIZE_LIMITS.min && v <= SIZE_LIMITS.max)) return false;
    setFootprintSize(fp.id, { ...size, [which]: v });
  };

  return (
    <>
      <h4 data-testid="props-title">{entry.name}</h4>
      <dl className="props">
        <dt>Art</dt>
        <dd>{fp.kind === 'tent' ? 'Zelt' : 'Stellplatz'}</dd>
        <dt>Maße</dt>
        <dd>
          {individual ? (
            <span className="size-inputs">
              <CommitInput key={`w${size.width}`} label="Breite in Metern" inputMode="decimal" value={formatDecimal(size.width)} onCommit={commitSize('width')} />
              ×
              <CommitInput key={`d${size.depth}`} label="Tiefe in Metern" inputMode="decimal" value={formatDecimal(size.depth)} onCommit={commitSize('depth')} />
              m
            </span>
          ) : (
            `${formatDecimal(size.width)} × ${formatDecimal(size.depth)} m`
          )}
          {individual && fp.size && (
            <button type="button" className="link" onClick={() => setFootprintSize(fp.id, null)}>
              Katalogmaß verwenden
            </button>
          )}
        </dd>
        <dt>Drehung (°)</dt>
        <dd>
          <RotationInput shapes={[shape]} reference={shape} />
        </dd>
        <dt>Mittelpunkt</dt>
        <dd data-testid="props-center">{formatCoordinate(fp.placement.center)}</dd>
        <dt>{fp.kind === 'pitch' ? 'Betreiber' : 'Beschriftung'}</dt>
        <dd>
          <CommitInput key={fp.label ?? ''} label={fp.kind === 'pitch' ? 'Betreiber' : 'Objektbeschriftung'} value={fp.label ?? ''} onCommit={(t) => setFootprintLabel(fp.id, t)} />
        </dd>
        {fp.kind === 'tent' && (
          <>
            <dt>Stand</dt>
            <dd>{stand ? standName(stand) : 'keiner'}</dd>
          </>
        )}
      </dl>
      <div className="props-actions">
        {stand && (
          <button type="button" onClick={() => detachFromStand([fp.id])}>
            Aus Stand lösen
          </button>
        )}
        {!stand && fp.kind === 'tent' && (
          <button
            type="button"
            onClick={() => {
              const id = joinStand([fp.id]);
              if (id) useSelection.getState().set([{ type: 'stand', id }]);
            }}
          >
            Als Stand anlegen
          </button>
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
  return (
    <>
      <h4>Stand</h4>
      <dl className="props">
        <dt>Name</dt>
        <dd>
          <CommitInput
            key={stand.name ?? ''}
            label="Standname"
            placeholder="Name eingeben"
            value={stand.name ?? ''}
            onCommit={(t) => renameStand(stand.id, t)}
          />
        </dd>
        <dt>Zelte</dt>
        <dd>
          {[...counts].map(([name, n]) => (
            <div key={name}>
              {n} × {name}
            </div>
          ))}
        </dd>
        <dt>Fläche</dt>
        <dd>{formatDecimal(standArea(shapes), 1)} m²</dd>
        {reference && (
          <>
            <dt>Drehung (°)</dt>
            <dd>
              <RotationInput shapes={shapes} reference={reference} />
            </dd>
          </>
        )}
      </dl>
      <p className="hint">Doppelklick auf ein Zelt wählt nur dieses Zelt.</p>
      <div className="props-actions">
        <button type="button" disabled title="Folgt in Etappe 7">
          Stand einrichten
        </button>
        <button type="button" onClick={() => dissolveStand(stand.id)}>
          Stand auflösen
        </button>
        <button type="button" onClick={() => deleteFootprints([...stand.footprintIds])}>
          Löschen
        </button>
      </div>
    </>
  );
}

function MultiProps({ project }: { project: Project }) {
  const targets = useSelection((s) => s.targets);
  const ids = selectedFootprintIds(project, targets);
  const check = checkJoin(project, ids);
  const named = check.ok ? check.plan.named : [];
  const [keepName, setKeepName] = useState<string | null>(null);
  const chosen = keepName && named.some((n) => n.name === keepName) ? keepName : named[0]?.name;

  const join = () => {
    const id = joinStand(ids, named.length > 1 ? chosen : undefined);
    if (id) useSelection.getState().set([{ type: 'stand', id }]);
  };

  return (
    <>
      <h4>{ids.length} Objekte ausgewählt</h4>
      <ul className="plain-list">
        {ids.slice(0, 8).map((id) => {
          const fp = project.footprints.find((f) => f.id === id)!;
          return <li key={id}>{footprintName(project, fp)}</li>;
        })}
        {ids.length > 8 && <li>… und {ids.length - 8} weitere</li>}
      </ul>
      {check.ok && named.length > 1 && (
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
        <button type="button" onClick={join} disabled={!check.ok} title={check.ok ? undefined : JOIN_PROBLEM_TEXT[check.problem]}>
          {check.ok && check.plan.standIds.length > 1 ? 'Stände zusammenführen' : 'Zu Stand verbinden'}
        </button>
        <button type="button" onClick={() => deleteFootprints(ids)}>
          Löschen
        </button>
      </div>
      {!check.ok && <p className="hint">{JOIN_PROBLEM_TEXT[check.problem]}</p>}
    </>
  );
}
