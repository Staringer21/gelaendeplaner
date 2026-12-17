import { create } from 'zustand';
import { createEmptyProject } from '../domain/project';
import type { Project } from '../domain/types';
import type { LocalProjectInfo, LocalProjectRepository } from '../io/localProjects';
import { parseProjectFile } from '../io/projectFile';
import { useProjectStore } from './projectStore';

export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error';

/** Where the open project lives. */
export type ProjectSource = 'local' | 'cloud';

export interface SessionState {
  ready: boolean;
  source: ProjectSource;
  /** Status of the local autosave (cloud projects have their own, see cloud.ts). */
  saveStatus: SaveStatus;
  localProjects: LocalProjectInfo[];
  /** Set when the app cannot run at all, e.g. IndexedDB is unavailable. */
  fatalError: string | null;
}

export const useSessionStore = create<SessionState>()(() => ({
  ready: false,
  source: 'local',
  saveStatus: 'saved',
  localProjects: [],
  fatalError: null,
}));

export const DEFAULT_PROJECT_NAME = 'Neues Projekt';

export interface SessionOptions {
  repo: LocalProjectRepository;
  newId?: () => string;
  /** Delay between the last edit and the local autosave. */
  autosaveDelayMs?: number;
}

/** Prefix of the "last opened" marker for cloud projects. */
export const CLOUD_MARKER = 'cloud:';

/**
 * Connects the project store with local storage: startup, autosave, switching, import.
 * Cloud projects (stage 4) are handled by cloud.ts; while one is open, local autosave rests.
 */
export function createSession({ repo, newId = () => crypto.randomUUID(), autosaveDelayMs = 800 }: SessionOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let saving: Promise<void> = Promise.resolve();
  /** Called before a local project replaces an open cloud project (releases the lock). */
  let leaveCloud: () => Promise<void> = async () => {};

  const setStatus = (saveStatus: SaveStatus) => useSessionStore.setState({ saveStatus });
  const refreshList = async () => useSessionStore.setState({ localProjects: await repo.list() });

  const saveNow = (): Promise<void> => {
    saving = saving.then(async () => {
      const project = useProjectStore.getState().project;
      if (!dirty || !project) return;
      dirty = false;
      setStatus('saving');
      try {
        await repo.save(project);
        // Further edits may have arrived while saving.
        setStatus(dirty ? 'pending' : 'saved');
        await refreshList();
      } catch (e) {
        dirty = true;
        setStatus('error');
        console.error('Local save failed', e);
      }
    });
    return saving;
  };

  /** Writes pending changes immediately. */
  const flush = (): Promise<void> => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    return saveNow();
  };

  const unsubscribe = useProjectStore.subscribe((state, prev) => {
    if (state.revision === prev.revision) return;
    if (useSessionStore.getState().source !== 'local') return;
    dirty = true;
    setStatus('pending');
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void saveNow();
    }, autosaveDelayMs);
  });

  const open = async (project: Project) => {
    if (useSessionStore.getState().source === 'cloud') await leaveCloud();
    useProjectStore.getState().setReadOnly(false);
    useProjectStore.getState().load(project);
    useSessionStore.setState({ source: 'local' });
    await repo.setLastOpenedId(project.id);
    setStatus('saved');
  };

  const createProject = async (name = DEFAULT_PROJECT_NAME): Promise<Project> => {
    await flush();
    const project = createEmptyProject(newId(), name);
    await repo.save(project);
    await open(project);
    await refreshList();
    return project;
  };

  /** Opens a local project. Throws ProjectFileError if the stored document cannot be read. */
  const openProject = async (id: string): Promise<void> => {
    await flush();
    const project = await repo.load(id);
    if (!project) throw new Error(`Unknown local project ${id}`);
    await open(project);
  };

  /**
   * Loads the last opened project, else the most recent one, else creates a new project.
   * `openCloud` reopens a cloud project if that was the last one (false: fall back to local).
   */
  const start = async (openCloud?: (id: string) => Promise<boolean>): Promise<{ failedId?: string }> => {
    const list = await repo.list();
    useSessionStore.setState({ localProjects: list });
    const lastId = await repo.getLastOpenedId();
    if (lastId?.startsWith(CLOUD_MARKER) && openCloud) {
      try {
        if (await openCloud(lastId.slice(CLOUD_MARKER.length))) {
          useSessionStore.setState({ ready: true });
          return {};
        }
      } catch (e) {
        console.error('Cloud project could not be reopened', e);
      }
    }
    const candidates = [lastId, ...list.map((p) => p.id)].filter((id): id is string => !!id);
    let failedId: string | undefined;
    for (const id of new Set(candidates)) {
      try {
        const project = await repo.load(id);
        if (project) {
          await open(project);
          useSessionStore.setState({ ready: true });
          return { failedId };
        }
      } catch (e) {
        failedId ??= id;
        console.error(`Local project ${id} could not be loaded`, e);
      }
    }
    await createProject();
    useSessionStore.setState({ ready: true });
    return { failedId };
  };

  /** Opens the most recent local project, or a new one (e.g. after leaving the cloud). */
  const openLatestLocal = async (): Promise<void> => {
    await refreshList();
    for (const p of useSessionStore.getState().localProjects) {
      try {
        await openProject(p.id);
        return;
      } catch (e) {
        console.error(`Local project ${p.id} could not be loaded`, e);
      }
    }
    await createProject();
  };

  /** Deletes a local project; if it is open, switches to another one or a new one. */
  const deleteProject = async (id: string): Promise<void> => {
    const isOpen = useSessionStore.getState().source === 'local' && useProjectStore.getState().project?.id === id;
    if (isOpen) {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      dirty = false;
      await saving;
    }
    await repo.remove(id);
    await refreshList();
    if (!isOpen) return;
    const next = useSessionStore.getState().localProjects[0];
    if (next) await openProject(next.id);
    else await createProject();
  };

  /**
   * Creates a local project from a backup file and opens it.
   * If a project with the same id exists locally, the file becomes a copy with a new id.
   * Throws ProjectFileError for unreadable files.
   */
  const importFile = async (text: string): Promise<Project> => {
    let project = parseProjectFile(text);
    await flush();
    if (await repo.has(project.id)) {
      project = { ...project, id: newId(), name: `${project.name} (Kopie)` };
    }
    await repo.save(project);
    await open(project);
    await refreshList();
    return project;
  };

  const dispose = () => {
    unsubscribe();
    if (timer !== undefined) clearTimeout(timer);
  };

  /** Loads a local project without opening it (e.g. to upload it). */
  const loadLocal = (id: string) => repo.load(id);
  const setLastOpened = (marker: string) => repo.setLastOpenedId(marker);
  const onLeaveCloud = (fn: () => Promise<void>) => {
    leaveCloud = fn;
  };
  /** Offline copies of cloud projects (stage 10). */
  const cloudCopies = {
    save: repo.saveCloudCopy.bind(repo),
    load: repo.loadCloudCopy.bind(repo),
    clear: repo.clearCloudCopies.bind(repo),
  };

  return {
    start,
    flush,
    createProject,
    openProject,
    openLatestLocal,
    deleteProject,
    importFile,
    loadLocal,
    setLastOpened,
    onLeaveCloud,
    cloudCopies,
    dispose,
  };
}

export type Session = ReturnType<typeof createSession>;
