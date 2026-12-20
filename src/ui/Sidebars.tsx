import { X } from 'lucide-react';
import { useState } from 'react';
import { SCHEMA_VERSION } from '../domain/project';
import { useProjectStore } from '../store/projectStore';
import { openStandEditor } from '../store/route';
import { useSelection, type Target } from '../store/selection';
import { CatalogPanel, LibraryHead } from './CatalogPanel';
import { FencePanel } from './FencePanel';
import { formatCoordinate, formatResolution } from './format';
import { LayerSwitcher } from './LayerSwitcher';
import { ICON, LIBRARY_TABS, useLibrary } from './libraryStore';
import { PowerPanel, PowerReport, WaterPanel, WaterReport } from './NetworkPanel';
import { PlansPanel } from './PlansPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { SafetyPanel } from './SafetyPanel';
import { SettingsPanel } from './SettingsPanel';
import { ValidationPanel } from './ValidationPanel';
import { ZonePanel } from './ZonePanel';

/** Library on the left: the panel of the category picked in the rail, layers at the bottom. */
export function LeftSidebar() {
  const tab = useLibrary((s) => s.tab);
  const open = useLibrary((s) => s.open);
  const readOnly = useProjectStore((s) => s.readOnly);
  const sheetCount = useProjectStore((s) => s.project?.permit.sheets.length ?? 0);
  const def = LIBRARY_TABS.find((t) => t.id === tab)!;
  const head = <LibraryHead title={def.title} />;
  return (
    <section id="library-panel" role="tabpanel" className={`panel panel--left library library--main${open ? ' is-open' : ''}`} aria-label={def.title}>
      <div className="library__scroll">
        <button type="button" className="btn btn--ghost btn--icon library__close" aria-label="Bibliothek schließen" onClick={() => useLibrary.getState().setOpen(false)}>
          <X {...ICON} />
        </button>
        {tab === 'settings' ? (
          <>
            {head}
            <SettingsPanel />
          </>
        ) : tab === 'plans' ? (
          <>
            <LibraryHead title={def.title} count={sheetCount} />
            <PlansPanel />
          </>
        ) : (
          <fieldset className="read-only-guard" disabled={readOnly}>
            {tab === 'footprints' ? (
              <CatalogPanel kinds={['tent', 'pitch']} title={def.title} />
            ) : tab === 'stages' ? (
              <CatalogPanel kinds={['stage']} title={def.title} />
            ) : tab === 'specials' ? (
              <CatalogPanel kinds={['special']} title={def.title} extra={<ZonePanel />} />
            ) : (
              <>
                {head}
                {tab === 'fence' ? <FencePanel /> : tab === 'power' ? <PowerPanel /> : tab === 'safety' ? <SafetyPanel /> : <WaterPanel />}
              </>
            )}
          </fieldset>
        )}
        {tab === 'power' && <PowerReport />}
        {tab === 'water' && <WaterReport />}
      </div>
      <div className="library__layers">
        <LayerSwitcher />
      </div>
    </section>
  );
}

/** Inspector on the right: the selected object, the check list, project facts at the bottom. */
export function RightSidebar() {
  const readOnly = useProjectStore((s) => s.readOnly);
  const targets = useSelection((s) => s.targets);
  // Medium screens: the inspector is a drawer that opens on selection and can be closed.
  // Closing hides it for this selection; the next selection opens it again.
  const [dismissedFor, setDismissedFor] = useState<readonly Target[] | null>(null);
  const open = targets.length > 0 && dismissedFor !== targets;
  return (
    <aside className={`panel panel--right inspector inspector--main${open ? ' is-open' : ''}`} aria-label="Eigenschaften und Prüfliste">
      <div className="inspector__scroll">
        <button type="button" className="btn btn--ghost btn--icon inspector__close" aria-label="Eigenschaften schließen" onClick={() => setDismissedFor(targets)}>
          <X {...ICON} />
        </button>
        <fieldset className="read-only-guard" disabled={readOnly}>
          <PropertiesPanel />
        </fieldset>
        {readOnly && <ViewStandButton />}
        <ValidationPanel />
      </div>
      <ProjectMeta />
    </aside>
  );
}

/** Facts about the project, always at the bottom of the inspector. */
function ProjectMeta() {
  const project = useProjectStore((s) => s.project);
  if (!project) return null;
  const home = project.settings.homeView;
  const stands = project.stands.length;
  return (
    <dl className="meta">
      <dt>Koordinaten</dt>
      <dd title={project.crs}>ETRS89 / UTM 32N</dd>
      <dt>Startansicht</dt>
      <dd data-testid="props-home" className="num">
        {formatCoordinate(home.center)}
        <br />
        {formatResolution(home.resolution)}
      </dd>
      <dt>Objekte</dt>
      <dd>
        {project.footprints.length} Flächen · {stands} {stands === 1 ? 'Stand' : 'Stände'} · {project.fences.length} Zaunabschnitte
      </dd>
      <dt>Format</dt>
      <dd>Version {SCHEMA_VERSION}</dd>
    </dl>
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
