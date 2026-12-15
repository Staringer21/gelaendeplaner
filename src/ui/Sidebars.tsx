import { CatalogPanel } from './CatalogPanel';
import { LayerSwitcher } from './LayerSwitcher';
import { PropertiesPanel } from './PropertiesPanel';
import { ValidationPanel } from './ValidationPanel';

/** Catalog tabs; the others follow stage by stage. */
const LATER_TABS: [string, string][] = [
  ['Zaun', 'Etappe 3'],
  ['Strom', 'Etappe 5'],
  ['Wasser', 'Etappe 6'],
  ['Bühnen', 'Etappe 8'],
  ['Sonderbauten', 'Etappe 8'],
];

export function LeftSidebar() {
  return (
    <aside className="sidebar sidebar--left">
      <section className="panel" aria-label="Kataloge und Werkzeuge">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected="true" className="tab is-active">
            Zelte & Stellplätze
          </button>
          {LATER_TABS.map(([name, stage]) => (
            <button key={name} type="button" role="tab" aria-selected="false" className="tab" disabled title={`Folgt in ${stage}`}>
              {name}
            </button>
          ))}
        </div>
        <CatalogPanel />
      </section>
      <LayerSwitcher />
    </aside>
  );
}

export function RightSidebar() {
  return (
    <aside className="sidebar sidebar--right">
      <PropertiesPanel />
      <ValidationPanel />
    </aside>
  );
}
