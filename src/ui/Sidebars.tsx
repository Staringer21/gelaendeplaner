import { useState } from 'react';
import { useProjectStore } from '../store/projectStore';
import { CatalogPanel } from './CatalogPanel';
import { FencePanel } from './FencePanel';
import { LayerSwitcher } from './LayerSwitcher';
import { PowerPanel, PowerReport, WaterPanel, WaterReport } from './NetworkPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { ValidationPanel } from './ValidationPanel';

/** Catalog tabs; the others follow stage by stage. */
const LATER_TABS: [string, string][] = [
  ['Bühnen', 'Etappe 8'],
  ['Sonderbauten', 'Etappe 8'],
];

const TABS = [
  ['footprints', 'Zelte & Stellplätze'],
  ['fence', 'Zaun'],
  ['power', 'Strom'],
  ['water', 'Wasser'],
] as const;

type TabId = (typeof TABS)[number][0];

export function LeftSidebar() {
  const [tab, setTab] = useState<TabId>('footprints');
  const readOnly = useProjectStore((s) => s.readOnly);
  return (
    <aside className="sidebar sidebar--left">
      <section className="panel" aria-label="Kataloge und Werkzeuge">
        <div className="tabs" role="tablist">
          {TABS.map(([id, name]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`tab${tab === id ? ' is-active' : ''}`}
              onClick={() => setTab(id)}
            >
              {name}
            </button>
          ))}
          {LATER_TABS.map(([name, stage]) => (
            <button key={name} type="button" role="tab" aria-selected="false" className="tab" disabled title={`Folgt in ${stage}`}>
              {name}
            </button>
          ))}
        </div>
        <fieldset className="read-only-guard" disabled={readOnly}>
          {tab === 'footprints' ? (
            <CatalogPanel />
          ) : tab === 'fence' ? (
            <FencePanel />
          ) : tab === 'power' ? (
            <PowerPanel />
          ) : (
            <WaterPanel />
          )}
        </fieldset>
        {tab === 'power' && <PowerReport />}
        {tab === 'water' && <WaterReport />}
      </section>
      <LayerSwitcher />
    </aside>
  );
}

export function RightSidebar() {
  const readOnly = useProjectStore((s) => s.readOnly);
  return (
    <aside className="sidebar sidebar--right">
      <fieldset className="read-only-guard" disabled={readOnly}>
        <PropertiesPanel />
      </fieldset>
      <ValidationPanel />
    </aside>
  );
}
