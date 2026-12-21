import { DEFAULTS } from './config';
import { emptyPermit } from './permit/sheet';
import type { Project } from './types';

/** Current schema version of the project document. Bump together with a migration. */
export const SCHEMA_VERSION = 10;

/** A new, empty project. The caller supplies the id so this stays pure and testable. */
export function createEmptyProject(id: string, name: string): Project {
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    name,
    crs: 'EPSG:25832',
    settings: {
      fenceElementLength: DEFAULTS.fenceElementLength,
      homeView: { center: [...DEFAULTS.homeView.center], resolution: DEFAULTS.homeView.resolution },
    },
    catalogs: { footprints: [], items: [] },
    footprints: [],
    stands: [],
    items: [],
    nodes: [],
    segments: [],
    fences: [],
    permit: emptyPermit(),
    safety: [],
  };
}
