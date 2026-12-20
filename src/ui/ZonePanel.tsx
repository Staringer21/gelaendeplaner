import { ZONE_COLOR } from '../domain/catalog/footprints';
import type { ZoneKind } from '../domain/types';
import { ZONE_KINDS, ZONE_LABEL } from '../domain/zones/zones';
import { SafetyTool } from '../map/tools/SafetyTool';
import { useTools } from '../map/tools/toolStore';
import { InfoHint } from './InfoHint';

const ZONE_TEXT: Record<ZoneKind, string> = {
  wc: 'WC-Kabinen, Urinale, Waschbecken',
  storage: 'alles außer WC-Items',
  custom: 'alle Items erlaubt',
};

/** "Sonderbereiche" in the Bauten tab: draw a zone as a polygon, fit it out later like a stand. */
export function ZonePanel() {
  const active = useTools((s) => (s.tool instanceof SafetyTool && s.tool.mode.type === 'zone' ? s.tool.mode.kind : null));
  return (
    <section className="catalog-group" aria-label="Sonderbereiche">
      <h3 className="label">Sonderbereiche</h3>
      {ZONE_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          className={`catalog-entry${active === kind ? ' is-active' : ''}`}
          aria-pressed={active === kind}
          onClick={() => (active === kind ? useTools.getState().select() : useTools.getState().safety({ type: 'zone', kind }))}
        >
          <span className="swatch" style={{ background: ZONE_COLOR[kind] }} />
          <span className="catalog-name">{ZONE_LABEL[kind]}</span>
          <span className="muted">{ZONE_TEXT[kind]}</span>
        </button>
      ))}
      <InfoHint>
        <p>Ecke für Ecke auf der Karte klicken, Doppelklick oder Enter schließt die Fläche. Die erste Kante gibt die Richtung der Items vor.</p>
        <p>
          Danach den Bereich anklicken: Ecken ziehen ändert die Form, ein Punkt auf einer Kante fügt eine Ecke ein, eine Ecke auf ihre Nachbarecke gezogen
          entfernt sie. „einrichten“ öffnet den Editor für die Items.
        </p>
      </InfoHint>
    </section>
  );
}
