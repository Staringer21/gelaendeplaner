import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Role } from '../backend/types';
import type { Project } from '../domain/types';
import { loadProjectDocument } from './projectFile';

/** Summary row for the project list. */
export interface LocalProjectInfo {
  id: string;
  name: string;
  /** ISO timestamp of the last local save. */
  updatedAt: string;
}

interface StoredProject extends LocalProjectInfo {
  /** The project document as saved; migrated on load. */
  data: unknown;
}

/** Offline copy of a cloud project: the last state seen from the server (stage 10). */
export interface CloudCopy {
  id: string;
  /** Server version of the copy. */
  version: number;
  role: Role;
  /** ISO timestamp of when the copy was taken. */
  savedAt: string;
  project: Project;
}

interface StoredCloudCopy extends Omit<CloudCopy, 'project'> {
  data: unknown;
}

interface GelaendeplanerDb extends DBSchema {
  projects: { key: string; value: StoredProject };
  meta: { key: string; value: string };
  cloudCopies: { key: string; value: StoredCloudCopy };
}

const DB_VERSION = 2;
const LAST_OPENED_KEY = 'lastOpenedProjectId';

/** Local projects in IndexedDB. Survives reloads and offline use; Supabase takes over in stage 4. */
export interface LocalProjectRepository {
  list(): Promise<LocalProjectInfo[]>;
  /** Loads and migrates a project; undefined if it does not exist. */
  load(id: string): Promise<Project | undefined>;
  has(id: string): Promise<boolean>;
  save(project: Project): Promise<void>;
  remove(id: string): Promise<void>;
  getLastOpenedId(): Promise<string | undefined>;
  setLastOpenedId(id: string): Promise<void>;
  /** Keeps the latest server state of a cloud project for offline viewing (replaces older copies). */
  saveCloudCopy(copy: Omit<CloudCopy, 'savedAt'>): Promise<void>;
  loadCloudCopy(id: string): Promise<CloudCopy | undefined>;
  clearCloudCopies(): Promise<void>;
}

export function createLocalProjectRepository(
  dbName = 'gelaendeplaner',
  now: () => Date = () => new Date(),
): LocalProjectRepository {
  let dbPromise: Promise<IDBPDatabase<GelaendeplanerDb>> | undefined;
  const db = () =>
    (dbPromise ??= openDB<GelaendeplanerDb>(dbName, DB_VERSION, {
      upgrade(database, oldVersion) {
        if (oldVersion < 1) {
          database.createObjectStore('projects', { keyPath: 'id' });
          database.createObjectStore('meta');
        }
        if (oldVersion < 2) database.createObjectStore('cloudCopies', { keyPath: 'id' });
      },
    }));

  return {
    async list() {
      const rows = await (await db()).getAll('projects');
      return rows
        .map(({ id, name, updatedAt }) => ({ id, name, updatedAt }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async load(id) {
      const row = await (await db()).get('projects', id);
      return row ? loadProjectDocument(row.data) : undefined;
    },
    async has(id) {
      return (await (await db()).getKey('projects', id)) !== undefined;
    },
    async save(project) {
      const row: StoredProject = {
        id: project.id,
        name: project.name,
        updatedAt: now().toISOString(),
        data: project,
      };
      await (await db()).put('projects', row);
    },
    async remove(id) {
      await (await db()).delete('projects', id);
    },
    async getLastOpenedId() {
      return (await db()).get('meta', LAST_OPENED_KEY);
    },
    async setLastOpenedId(id) {
      await (await db()).put('meta', id, LAST_OPENED_KEY);
    },
    async saveCloudCopy({ id, version, role, project }) {
      // Only the project in use is kept offline.
      const tx = (await db()).transaction('cloudCopies', 'readwrite');
      await tx.store.clear();
      await tx.store.put({ id, version, role, savedAt: now().toISOString(), data: project });
      await tx.done;
    },
    async loadCloudCopy(id) {
      const row = await (await db()).get('cloudCopies', id);
      if (!row) return undefined;
      const { data, ...info } = row;
      return { ...info, project: loadProjectDocument(data) };
    },
    async clearCloudCopies() {
      await (await db()).clear('cloudCopies');
    },
  };
}
