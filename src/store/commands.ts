import type { MapViewState } from '../domain/types';
import { useProjectStore, type ProjectStoreState } from './projectStore';

/**
 * Store commands: the only way map tools and panels change the project.
 * Labels are shown in the UI ("Rückgängig: …").
 */

const execute: ProjectStoreState['execute'] = (label, recipe) =>
  useProjectStore.getState().execute(label, recipe);

export function renameProject(name: string): void {
  const trimmed = name.trim();
  if (trimmed === '') return;
  execute('Projekt umbenennen', (p) => {
    p.name = trimmed;
  });
}

export function setHomeView(view: MapViewState): void {
  execute('Startansicht setzen', (p) => {
    p.settings.homeView = { center: [view.center[0], view.center[1]], resolution: view.resolution };
  });
}
