import { useMemo } from 'react';
import { fenceMaterial, type FenceMaterial } from '../domain/fences/material';
import { useTools } from '../map/tools/toolStore';
import { useProjectStore } from '../store/projectStore';
import { formatDecimal, formatFixed } from './names';

/** Material list of fences: elements, length, feet, weights, clamps, wheels. */
export function MaterialTable({ material, testId }: { material: FenceMaterial; testId?: string }) {
  const rows: [string, string][] = [
    ['Elemente', String(material.elements)],
    ['Länge', `${formatFixed(material.length, 1)} m`],
    ['Füße', String(material.feet)],
    ['Gewichte', String(material.weights)],
    ['Schellen', String(material.clamps)],
    ['Rollen', String(material.rollers)],
  ];
  return (
    <dl className="props material" data-testid={testId}>
      {rows.map(([k, v]) => (
        <div key={k} className="material-row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "Zaun" tab: the fence tool and the live material count of the whole plan. */
export function FencePanel() {
  const project = useProjectStore((s) => s.project)!;
  const active = useTools((s) => s.tool.name === 'fence');
  const material = useMemo(() => fenceMaterial(project), [project]);
  const L = project.settings.fenceElementLength;

  return (
    <div className="catalog">
      <button
        type="button"
        className={`catalog-entry${active ? ' is-active' : ''}`}
        aria-pressed={active}
        onClick={() => (active ? useTools.getState().select() : useTools.getState().fence())}
      >
        <span className="swatch swatch--fence" />
        <span className="catalog-name">Zaun zeichnen</span>
        <span className="muted">Element {formatDecimal(L)} m</span>
      </button>
      <p className="hint">
        Klick setzt den Startpunkt, jeder weitere Klick bestätigt einen Abschnitt. Enter oder Doppelklick beendet, ein Klick
        auf den eigenen Startpunkt schließt den Ring. Bewegliche Elemente: Zaun auswählen, dann das Element anklicken.
      </p>
      <h4>Zaunmaterial gesamt</h4>
      <p className="muted">
        {material.chains.length} {material.chains.length === 1 ? 'Zaunzug' : 'Zaunzüge'}
      </p>
      <MaterialTable material={material.total} testId="fence-total" />
    </div>
  );
}
