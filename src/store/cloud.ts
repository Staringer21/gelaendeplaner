import { create } from 'zustand';
import {
  BackendError,
  type AcquireResult,
  type Backend,
  type CloudProjectInfo,
  type LockInfo,
  type Role,
  type User,
} from '../backend/types';
import { createEmptyProject, SCHEMA_VERSION } from '../domain/project';
import type { Project } from '../domain/types';
import { loadProjectDocument } from '../io/projectFile';
import { useProjectStore } from './projectStore';
import { CLOUD_MARKER, DEFAULT_PROJECT_NAME, useSessionStore, type SaveStatus, type Session } from './session';

export type CloudMode = 'view' | 'edit';

/** The open cloud project. */
export interface CloudCurrent {
  id: string;
  role: Role;
  /** Server version the open document is based on. */
  version: number;
  mode: CloudMode;
  lock: LockInfo | null;
  saveStatus: SaveStatus;
  /** Shown from the offline copy because the server is not reachable (read-only). */
  offline?: { savedAt: string };
}

export interface CloudState {
  /** A backend is configured; without it the app is local only. */
  available: boolean;
  user: User | null;
  projects: CloudProjectInfo[];
  current: CloudCurrent | null;
}

export const useCloud = create<CloudState>()(() => ({ available: false, user: null, projects: [], current: null }));

export interface CloudSessionOptions {
  backend: Backend;
  session: Session;
  notify: (kind: 'info' | 'error', text: string) => void;
  newId?: () => string;
  autosaveDelayMs?: number;
  heartbeatMs?: number;
  /** Lock refresh while viewing (realtime may miss lock releases). */
  pollMs?: number;
}

const canEdit = (role: Role) => role === 'owner' || role === 'editor';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cloud projects: sign-in, opening, the edit lock with heartbeat, autosave with version check,
 * live updates while viewing, members. Without the lock a cloud project is read-only.
 */
export function createCloudSession({
  backend,
  session,
  notify,
  newId = () => crypto.randomUUID(),
  autosaveDelayMs = 1500,
  heartbeatMs = 30_000,
  pollMs = 30_000,
}: CloudSessionOptions) {
  let unsubscribeRealtime: (() => void) | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let saving: Promise<void> = Promise.resolve();
  /** The server could not be reached at startup: the offline copy may stand in. */
  let unreachable = false;

  const current = () => useCloud.getState().current;
  const patch = (p: Partial<CloudCurrent>) => {
    const c = current();
    if (c) useCloud.setState({ current: { ...c, ...p } });
  };

  // ---------------------------------------------------------------------------------------------
  // Accounts

  const refreshProjects = async () => {
    if (!useCloud.getState().user) return;
    useCloud.setState({ projects: await backend.listProjects() });
  };

  const afterSignIn = async (user: User) => {
    useCloud.setState({ user });
    const claimed = await backend.claimInvites();
    await refreshProjects();
    if (claimed > 0) notify('info', `Du wurdest zu ${claimed === 1 ? 'einem Projekt' : `${claimed} Projekten`} eingeladen.`);
  };

  const restoreUser = async () => {
    const user = await backend.currentUser();
    if (user) await afterSignIn(user);
  };

  const init = async () => {
    useCloud.setState({ available: true });
    try {
      await restoreUser();
    } catch (e) {
      unreachable = true;
      throw e;
    }
    backend.onAuthChange((u) => {
      const before = useCloud.getState().user;
      if (u?.id === before?.id) return;
      useCloud.setState({ user: u, projects: u ? useCloud.getState().projects : [] });
    });
  };

  const signIn = async (email: string, password: string) => afterSignIn(await backend.signIn(email, password));
  const signUp = async (email: string, password: string) => afterSignIn(await backend.signUp(email, password));

  const signOut = async () => {
    if (current()) {
      await close();
      await session.openLatestLocal();
    }
    await session.cloudCopies.clear();
    await backend.signOut();
    useCloud.setState({ user: null, projects: [] });
  };

  // ---------------------------------------------------------------------------------------------
  // Saving

  const saveNow = (): Promise<void> => {
    saving = saving.then(async () => {
      const c = current();
      const project = useProjectStore.getState().project;
      if (!dirty || !c || c.mode !== 'edit' || !project) return;
      dirty = false;
      patch({ saveStatus: 'saving' });
      try {
        const r = await backend.saveProject({
          id: c.id,
          name: project.name,
          schemaVersion: SCHEMA_VERSION,
          data: project,
          expectedVersion: c.version,
        });
        if (r.ok) {
          patch({ version: r.version, saveStatus: dirty ? 'pending' : 'saved' });
          keepCopy(c.id, project, r.version, c.role);
        } else {
          await lockLost(r.reason === 'conflict' ? 'conflict' : 'lock');
        }
      } catch (e) {
        dirty = true;
        patch({ saveStatus: 'error' });
        console.error('Cloud save failed', e);
      }
    });
    return saving;
  };

  const flush = (): Promise<void> => {
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    saveTimer = undefined;
    return saveNow();
  };

  const unsubscribeStore = useProjectStore.subscribe((state, prev) => {
    if (state.revision === prev.revision) return;
    const c = current();
    if (useSessionStore.getState().source !== 'cloud' || !c || c.mode !== 'edit') return;
    dirty = true;
    patch({ saveStatus: 'pending' });
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      void saveNow();
    }, autosaveDelayMs);
  });

  // ---------------------------------------------------------------------------------------------
  // Opening and live updates

  /** Keeps the server state for offline viewing; failures only cost the offline copy. */
  const keepCopy = (id: string, project: Project, version: number, role: Role) => {
    session.cloudCopies.save({ id, project, version, role }).catch((e: unknown) => console.error('Offline copy failed', e));
  };

  const loadDocument = async (id: string) => {
    const cp = await backend.loadProject(id);
    const project = loadProjectDocument(cp.data);
    // The cloud row id is authoritative.
    const loaded = { project: project.id === id ? project : { ...project, id }, version: cp.version, role: cp.role };
    keepCopy(id, loaded.project, loaded.version, loaded.role);
    return loaded;
  };

  const refreshLock = async () => {
    const c = current();
    if (!c) return;
    const lock = await backend.getLock(c.id);
    if (current()?.id !== c.id) return;
    patch({ lock: lock?.valid ? lock : null });
    // Taken over by an owner: notice it right away, not only at the next heartbeat.
    const me = useCloud.getState().user;
    if (current()?.mode === 'edit' && lock?.valid && me && lock.userId !== me.id) await lockLost('lock');
  };

  /** Viewers follow the saved state (`force`: also discard local edits of the same version). */
  const reloadFromServer = async (force = false) => {
    const c = current();
    if (!c || c.mode === 'edit') return;
    const loaded = await loadDocument(c.id);
    if (current()?.id !== c.id || current()?.mode === 'edit') return;
    if (force || loaded.version !== c.version || loaded.role !== c.role) {
      useProjectStore.getState().load(loaded.project);
      patch({ version: loaded.version, role: loaded.role });
    }
  };

  const stopTimers = () => {
    clearInterval(heartbeatTimer);
    clearInterval(pollTimer);
    heartbeatTimer = undefined;
    pollTimer = undefined;
  };

  /** Opens a cloud project in view mode. */
  const open = async (id: string): Promise<void> => {
    await session.flush();
    // Load first: if that fails, the open project stays as it is.
    const loaded = await loadDocument(id);
    await close();
    useProjectStore.getState().setReadOnly(true);
    useProjectStore.getState().load(loaded.project);
    useSessionStore.setState({ source: 'cloud' });
    useCloud.setState({
      current: { id, role: loaded.role, version: loaded.version, mode: 'view', lock: null, saveStatus: 'saved' },
    });
    unsubscribeRealtime = backend.subscribe(id, (kind) => {
      if (kind === 'lock') void refreshLock();
      else {
        void reloadFromServer().catch((e: unknown) => console.error(e));
        void refreshLock();
      }
    });
    pollTimer = setInterval(() => void refreshLock().catch(() => {}), pollMs);
    await refreshLock();
    await session.setLastOpened(CLOUD_MARKER + id);
  };

  /** Shows the offline copy of a cloud project, read-only; false if there is none. */
  const openOffline = async (id: string): Promise<boolean> => {
    const copy = await session.cloudCopies.load(id);
    if (!copy) return false;
    await close();
    useProjectStore.getState().setReadOnly(true);
    useProjectStore.getState().load(copy.project);
    useSessionStore.setState({ source: 'cloud' });
    useCloud.setState({
      current: {
        id,
        role: copy.role,
        version: copy.version,
        mode: 'view',
        lock: null,
        saveStatus: 'saved',
        offline: { savedAt: copy.savedAt },
      },
    });
    return true;
  };

  /**
   * For startup: reopens a cloud project if signed in and still a member. Without a connection
   * the offline copy stands in.
   */
  const reopen = async (id: string): Promise<boolean> => {
    if (!useCloud.getState().user) return unreachable ? openOffline(id) : false;
    try {
      await open(id);
      return true;
    } catch (e) {
      if (e instanceof BackendError && (e.code === 'not-found' || e.code === 'not-allowed')) {
        await session.cloudCopies.clear();
        return false;
      }
      if (await openOffline(id)) return true;
      throw e;
    }
  };

  /** Back online: replaces the offline copy with the server state (stays offline on failure). */
  const reconnect = async (): Promise<boolean> => {
    const c = current();
    if (!c?.offline) return false;
    try {
      if (!useCloud.getState().user) await restoreUser();
      if (!useCloud.getState().user) return false;
      await open(c.id);
      unreachable = false;
      notify('info', 'Wieder verbunden: Der Plan ist auf dem Stand des Servers.');
      return true;
    } catch (e) {
      console.error('Still offline', e);
      return false;
    }
  };

  /** Leaves the open cloud project (saving and releasing the lock if editing). */
  const close = async () => {
    const c = current();
    if (!c) return;
    if (c.mode === 'edit') await stopEditing();
    unsubscribeRealtime?.();
    unsubscribeRealtime = null;
    stopTimers();
    useCloud.setState({ current: null });
  };
  session.onLeaveCloud(close);

  // ---------------------------------------------------------------------------------------------
  // Edit lock

  const startEditing = async (force = false): Promise<AcquireResult> => {
    const c = current();
    if (!c || !canEdit(c.role)) return { ok: false, reason: 'not-allowed' };
    if (c.offline) return { ok: false, reason: 'offline' };
    const r = await backend.acquireLock(c.id, force);
    if (!r.ok) {
      await refreshLock();
      return r;
    }
    // Edit the latest saved state.
    const loaded = await loadDocument(c.id);
    useProjectStore.getState().load(loaded.project);
    useProjectStore.getState().setReadOnly(false);
    dirty = false;
    patch({ mode: 'edit', version: loaded.version, saveStatus: 'saved' });
    await refreshLock();
    clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      const id = current()?.id;
      if (!id) return;
      backend
        .heartbeat(id)
        .then((ok) => (ok ? undefined : lockLost('lock')))
        .catch((e: unknown) => console.error('Heartbeat failed', e));
    }, heartbeatMs);
    return r;
  };

  const toViewMode = () => {
    clearInterval(heartbeatTimer);
    heartbeatTimer = undefined;
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    saveTimer = undefined;
    dirty = false;
    useProjectStore.getState().setReadOnly(true);
    patch({ mode: 'view', saveStatus: 'saved' });
  };

  /** "Bearbeiten beenden": saves, releases the lock, back to view mode. */
  const stopEditing = async () => {
    const c = current();
    if (!c || c.mode !== 'edit') return;
    await flush();
    await backend.releaseLock(c.id).catch((e: unknown) => console.error(e));
    toViewMode();
    await refreshLock();
  };

  /** Someone took the lock over (or it expired): back to the saved state. */
  const lockLost = async (why: 'lock' | 'conflict') => {
    if (current()?.mode !== 'edit') return;
    toViewMode();
    await refreshLock();
    const holder = current()?.lock?.email;
    notify(
      'error',
      why === 'conflict'
        ? 'Der Plan wurde inzwischen anders gespeichert. Deine letzten Änderungen wurden verworfen.'
        : `Die Bearbeitung wurde ${holder ? `von ${holder} ` : ''}übernommen. Nicht gespeicherte Änderungen wurden verworfen.`,
    );
    await reloadFromServer(true);
  };

  /** Best effort when the tab closes: release the lock so others need not wait two minutes. */
  const onPageHide = () => {
    const c = current();
    if (c?.mode === 'edit') {
      void flush().then(() => backend.releaseLock(c.id));
    }
  };

  // ---------------------------------------------------------------------------------------------
  // Projects

  /** Creates a cloud project, opens it and starts editing. */
  const createProject = async (name = DEFAULT_PROJECT_NAME): Promise<string> => {
    const project = createEmptyProject(newId(), name);
    await backend.createProject(project.id, project.name, SCHEMA_VERSION, project);
    await open(project.id);
    await startEditing();
    await refreshProjects();
    return project.id;
  };

  /** "In die Cloud übernehmen": copies a local project into the cloud (as owner) and opens it. */
  const uploadLocal = async (localId: string): Promise<string> => {
    await session.flush();
    const local = await session.loadLocal(localId);
    if (!local) throw new BackendError('not-found');
    // The server keys projects by UUID; hand-made backup files may carry other ids.
    let project: Project = UUID.test(local.id) ? local : { ...local, id: newId() };
    try {
      await backend.createProject(project.id, project.name, SCHEMA_VERSION, project);
    } catch (e) {
      if (!(e instanceof BackendError && e.code === 'exists')) throw e;
      project = { ...project, id: newId() };
      await backend.createProject(project.id, project.name, SCHEMA_VERSION, project);
    }
    await open(project.id);
    await startEditing();
    await refreshProjects();
    return project.id;
  };

  const deleteProject = async (id: string) => {
    await session.cloudCopies.clear();
    if (current()?.id === id) {
      await close();
      await backend.deleteProject(id);
      await session.openLatestLocal();
    } else {
      await backend.deleteProject(id);
    }
    await refreshProjects();
  };

  /** Leaves a project the user does not own. */
  const leaveProject = async (id: string) => {
    const user = useCloud.getState().user;
    if (!user) return;
    await session.cloudCopies.clear();
    if (current()?.id === id) {
      await close();
      await session.openLatestLocal();
    }
    await backend.removeMember(id, user.id);
    await refreshProjects();
  };

  /** Role changes of the signed-in user show up after a reload of the open project. */
  const refreshCurrent = async () => {
    await reloadFromServer();
    await refreshLock();
  };

  const dispose = () => {
    unsubscribeStore();
    unsubscribeRealtime?.();
    stopTimers();
    if (saveTimer !== undefined) clearTimeout(saveTimer);
  };

  return {
    backend,
    init,
    signIn,
    signUp,
    signOut,
    changePassword: (password: string) => backend.changePassword(password),
    refreshProjects,
    open,
    reopen,
    reconnect,
    close,
    startEditing,
    stopEditing,
    flush,
    onPageHide,
    createProject,
    uploadLocal,
    deleteProject,
    leaveProject,
    refreshCurrent,
    dispose,
  };
}

export type CloudSession = ReturnType<typeof createCloudSession>;
