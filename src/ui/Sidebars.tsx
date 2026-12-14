import { SCHEMA_VERSION } from '../domain/project';
import { useProjectStore } from '../store/projectStore';
import { formatCoordinate, formatResolution } from './format';
import { LayerSwitcher } from './LayerSwitcher';

/** Catalog tabs; filled stage by stage. */
const TABS: [string, string][] = [
  ['Zelte & Stellplätze', 'Etappe 2'],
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
        <h3>Kataloge & Werkzeuge</h3>
        <ul className="tab-placeholders">
          {TABS.map(([name, stage]) => (
            <li key={name}>
              {name} <span className="muted">folgt in {stage}</span>
            </li>
          ))}
        </ul>
      </section>
      <LayerSwitcher />
    </aside>
  );
}

export function RightSidebar() {
  const project = useProjectStore((s) => s.project);
  if (!project) return <aside className="sidebar sidebar--right" />;
  const home = project.settings.homeView;
  return (
    <aside className="sidebar sidebar--right">
      <section className="panel" aria-label="Eigenschaften">
        <h3>Eigenschaften</h3>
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
          <dt>Zaunelement</dt>
          <dd>{project.settings.fenceElementLength.toLocaleString('de-DE')} m</dd>
          <dt>Datenformat</dt>
          <dd>Version {SCHEMA_VERSION}</dd>
        </dl>
      </section>
      <section className="panel" aria-label="Prüfliste">
        <h3>Prüfliste</h3>
        <p className="muted">Keine Probleme gefunden.</p>
      </section>
    </aside>
  );
}
