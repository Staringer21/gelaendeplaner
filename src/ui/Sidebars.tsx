import { useState } from 'react';
import { useProjectStore } from '../store/projectStore';
import { CatalogPanel } from './CatalogPanel';
import { FencePanel } from './FencePanel';
import { LayerSwitcher } from './LayerSwitcher';
import { openStandEditor } from '../store/route';
import { useSelection } from '../store/selection';
import { PowerPanel, PowerReport, WaterPanel, WaterReport } from './NetworkPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { SettingsPanel } from './SettingsPanel';
import { ValidationPanel } from './ValidationPanel';

const TABS = [
  ['footprints', 'Zelte & Stellplätze'],
  ['stages', 'Bühnen'],
  ['specials', 'Sonderbauten'],
  ['fence', 'Zaun'],
  ['power', 'Strom'],
  ['water', 'Wasser'],
  ['settings', 'Einstellungen'],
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
        </div>
        {tab === 'settings' ? (
          <SettingsPanel />
        ) : (
          <fieldset className="read-only-guard" disabled={readOnly}>
            {tab === 'footprints' ? (
              <CatalogPanel kinds={['tent', 'pitch']} />
            ) : tab === 'stages' ? (
              <CatalogPanel kinds={['stage']} />
            ) : tab === 'specials' ? (
              <CatalogPanel kinds={['special']} />
            ) : tab === 'fence' ? (
              <FencePanel />
            ) : tab === 'power' ? (
              <PowerPanel />
            ) : (
              <WaterPanel />
            )}
          </fieldset>
        )}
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
      {readOnly && <ViewStandButton />}
      <ValidationPanel />
    </aside>
  );
}

/** In view mode the properties are locked; looking into a stand stays possible. */
function ViewStandButton() {
  const project = useProjectStore((s) => s.project);
  const targets = useSelection((s) => s.targets);
  const t = targets.length === 1 && targets[0]!.type === 'stand' ? targets[0]! : null;
  const stand = t && project?.stands.find((s) => s.id === t.id);
  if (!stand?.name?.trim() || stand.kind !== 'stand') return null;
  return (
    <div className="props-actions view-stand">
      <button type="button" onClick={() => openStandEditor(stand.id)}>
        Stand ansehen
      </button>
    </div>
  );
}
