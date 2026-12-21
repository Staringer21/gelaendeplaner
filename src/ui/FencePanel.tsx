import { useMemo } from 'react';
import { fenceMaterial, type FenceMaterial } from '../domain/fences/material';
import { SafetyTool } from '../map/tools/SafetyTool';
import { useTools } from '../map/tools/toolStore';
import { useProjectStore } from '../store/projectStore';
import { formatDecimal, formatFixed } from './names';
import { InfoHint } from './InfoHint';

/** Material list of fences: elements, length, feet, clamps, wheels. */
export function MaterialTable({ material, testId }: { material: FenceMaterial; testId?: string }) {
  const rows: [string, string][] = [
    ['Elemente', String(material.elements)],
    ['Länge', `${formatFixed(material.length, 2)} m`],
    ['Füße', String(material.feet)],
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
  const boundary = useTools((s) => s.tool instanceof SafetyTool && s.tool.mode.type === 'boundary');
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
      <InfoHint>
        Klick setzt den Startpunkt, jeder weitere Klick bestätigt einen Abschnitt. Enter oder Doppelklick beendet, ein Klick
        auf den eigenen Startpunkt schließt den Ring. Bewegliche Elemente: Zaun auswählen, dann das Element anklicken.
      </InfoHint>
      <button
        type="button"
        className={`catalog-entry${boundary ? ' is-active' : ''}`}
        aria-pressed={boundary}
        onClick={() => (boundary ? useTools.getState().select() : useTools.getState().safety({ type: 'boundary' }))}
      >
        <span className="swatch swatch--boundary" />
        <span className="catalog-name">Begrenzung ohne Zaun</span>
        <span className="muted">frei, ohne Material</span>
      </button>
      <InfoHint>
        Für Ränder ohne Bauzaun (Hauswand, Hecke, Straße): erscheint im Genehmigungsplan als Umrandung. Ihre Punkte rasten an Zäunen ein, an
        Füßen und auf der Zaunlinie, so schließt sie lückenlos an (Alt: ohne Fangen). Im Genehmigungsplan stehen nur Zäune, die du
        als Außenbegrenzung markierst (Zaunzug auswählen, rechts „Außenbegrenzung“).
      </InfoHint>
      <h4>Zaunmaterial gesamt</h4>
      <p className="muted">
        {material.chains.length} {material.chains.length === 1 ? 'Zaunzug' : 'Zaunzüge'}
      </p>
      <MaterialTable material={material.total} testId="fence-total" />
    </div>
  );
}
