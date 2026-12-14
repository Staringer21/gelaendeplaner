import { create } from 'zustand';
import { createEmptyProject } from '../domain/project';
import type { Project } from '../domain/types';
import type { LocalProjectInfo, LocalProjectRepository } from '../io/localProjects';
import { parseProjectFile } from '../io/projectFile';
import { useProjectStore } from './projectStore';

export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error';

export interface SessionState {
  ready: boolean;
  saveStatus: SaveStatus;
  localProjects: LocalProjectInfo[];
  /** Set when the app cannot run at all, e.g. IndexedDB is unavailable. */
  fatalError: string | null;
}

export const useSessionStore = create<SessionState>()(() => ({
  ready: false,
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

/**
 * Connects the project store with local storage: startup, autosave, switching, import.
 * Stage 4 adds the Supabase backend next to it.
 */
export function createSession({ repo, newId = () => crypto.randomUUID(), autosaveDelayMs = 800 }: SessionOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let saving: Promise<void> = Promise.resolve();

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
    dirty = true;
    setStatus('pending');
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void saveNow();
    }, autosaveDelayMs);
  });

  const open = async (project: Project) => {
    useProjectStore.getState().load(project);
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

  /** Loads the last opened project, else the most recent one, else creates a new project. */
  const start = async (): Promise<{ failedId?: string }> => {
    const list = await repo.list();
    useSessionStore.setState({ localProjects: list });
    const lastId = await repo.getLastOpenedId();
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

  /** Deletes a local project; if it is open, switches to another one or a new one. */
  const deleteProject = async (id: string): Promise<void> => {
    const isOpen = useProjectStore.getState().project?.id === id;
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

  return { start, flush, createProject, openProject, deleteProject, importFile, dispose };
}

export type Session = ReturnType<typeof createSession>;
