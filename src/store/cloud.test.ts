import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeBackend, FakeServer, LOCK_TIMEOUT_MS } from '../backend/fakeBackend';
import type { Backend } from '../backend/types';
import { createEmptyProject, SCHEMA_VERSION } from '../domain/project';
import type { Project } from '../domain/types';
import { createLocalProjectRepository } from '../io/localProjects';
import { createCloudSession, useCloud, type CloudSession } from './cloud';
import { renameProject } from './commands';
import { useProjectStore } from './projectStore';
import { CLOUD_MARKER, createSession, useSessionStore, type Session } from './session';

let n = 0;
let disposers: (() => void)[] = [];

afterEach(() => {
  for (const d of disposers) d();
  disposers = [];
});

const project = () => useProjectStore.getState().project!;
const current = () => useCloud.getState().current!;

/** "Me" uses the app session; other people talk to the fake server directly. */
async function setup(opts: { heartbeatMs?: number } = {}) {
  let clock = Date.parse('2026-12-15T10:00:00Z');
  const server = new FakeServer({ now: () => clock });
  let ids = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;
  const repo = createLocalProjectRepository(`cloud-db-${++n}`);
  const session: Session = createSession({ repo, newId, autosaveDelayMs: 5 });
  const notices: { kind: string; text: string }[] = [];
  useCloud.setState({ available: false, user: null, projects: [], current: null });
  useSessionStore.setState({ source: 'local' });
  useProjectStore.getState().setReadOnly(false);
  const backend = createFakeBackend(server, { newId });
  const cloud: CloudSession = createCloudSession({
    backend,
    session,
    notify: (kind, text) => notices.push({ kind, text }),
    newId,
    autosaveDelayMs: 5,
    heartbeatMs: opts.heartbeatMs ?? 60_000,
    pollMs: 60_000,
  });
  disposers.push(() => {
    cloud.dispose();
    session.dispose();
  });
  await cloud.init();
  await session.start();
  const person = async (email: string): Promise<Backend> => {
    const b = createFakeBackend(server, { newId });
    await b.signUp(email, 'geheim123');
    return b;
  };
  const advance = (ms: number) => {
    clock += ms;
  };
  return { server, repo, session, cloud, backend, notices, person, advance };
}

const doc = (id: string, name: string): Project => createEmptyProject(id, name);

describe('cloud session', () => {
  it('creates a cloud project, edits it and autosaves with versions', async () => {
    const { cloud, backend } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Festival');
    expect(current()).toMatchObject({ id, role: 'owner', mode: 'edit', version: 1 });
    expect(useSessionStore.getState().source).toBe('cloud');
    expect(useProjectStore.getState().readOnly).toBe(false);

    renameProject('Festival 2027');
    expect(current().saveStatus).toBe('pending');
    await cloud.flush();
    expect(current()).toMatchObject({ version: 2, saveStatus: 'saved' });
    const stored = await backend.loadProject(id);
    expect((stored.data as Project).name).toBe('Festival 2027');
    expect(useCloud.getState().projects.map((p) => p.id)).toEqual([id]);
  });

  it('does not write local projects while a cloud project is open', async () => {
    const { cloud, repo } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Cloud');
    renameProject('Nur Cloud');
    await cloud.flush();
    expect(await repo.has(id)).toBe(false);
  });

  it('opens projects of others read-only and follows their saves live', async () => {
    const { cloud, person } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const other = await person('anna@example.org');
    await other.createProject('p1', 'Annas Plan', SCHEMA_VERSION, doc('p1', 'Annas Plan'));
    await other.invite('p1', 'ich@example.org', 'editor');

    await cloud.refreshProjects();
    await cloud.open('p1');
    expect(current()).toMatchObject({ role: 'editor', mode: 'view' });
    expect(useProjectStore.getState().readOnly).toBe(true);
    renameProject('Darf nicht');
    expect(project().name).toBe('Annas Plan');

    expect(await other.acquireLock('p1', false)).toEqual({ ok: true });
    await vi.waitFor(() => expect(current().lock?.email).toBe('anna@example.org'));
    await other.saveProject({
      id: 'p1',
      name: 'Annas neuer Plan',
      schemaVersion: SCHEMA_VERSION,
      data: doc('p1', 'Annas neuer Plan'),
      expectedVersion: 1,
    });
    await vi.waitFor(() => expect(project().name).toBe('Annas neuer Plan'));
    expect(current().version).toBe(2);

    // Someone else is editing: no lock for me (I am not an owner).
    expect(await cloud.startEditing()).toEqual({ ok: false, reason: 'locked', holder: 'anna@example.org' });
    await other.releaseLock('p1');
    expect(await cloud.startEditing()).toEqual({ ok: true });
    expect(current().mode).toBe('edit');
  });

  it('viewers cannot edit', async () => {
    const { cloud, person } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const other = await person('anna@example.org');
    await other.createProject('p1', 'Plan', SCHEMA_VERSION, doc('p1', 'Plan'));
    await other.invite('p1', 'ich@example.org', 'viewer');
    await cloud.open('p1');
    expect(await cloud.startEditing()).toEqual({ ok: false, reason: 'not-allowed' });
    expect(useProjectStore.getState().readOnly).toBe(true);
  });

  it('an owner takes the lock over; the editor falls back to view mode at once', async () => {
    const { cloud, person, notices } = await setup({ heartbeatMs: 5 });
    await cloud.signUp('ich@example.org', 'geheim123');
    const owner = await person('chefin@example.org');
    await owner.createProject('p1', 'Plan', SCHEMA_VERSION, doc('p1', 'Plan'));
    await owner.invite('p1', 'ich@example.org', 'editor');
    await cloud.open('p1');
    await cloud.startEditing();

    expect(await owner.acquireLock('p1', false)).toMatchObject({ ok: false, reason: 'locked' });
    expect(await owner.acquireLock('p1', true)).toEqual({ ok: true });
    await vi.waitFor(() => expect(notices.at(-1)?.text).toContain('chefin@example.org'));
    expect(current().mode).toBe('view');
    expect(useProjectStore.getState().readOnly).toBe(true);
  });

  it('as owner, takes over the lock of someone else', async () => {
    const { cloud, person } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Plan');
    await cloud.stopEditing();
    const other = await person('anna@example.org');
    await cloud.backend.invite(id, 'anna@example.org', 'editor');
    await other.acquireLock(id, false);
    expect(await cloud.startEditing()).toMatchObject({ ok: false, reason: 'locked' });
    expect(await cloud.startEditing(true)).toEqual({ ok: true });
    expect(await other.heartbeat(id)).toBe(false);
  });

  it('an expired lock lets others in; saving then fails and discards the changes', async () => {
    const { cloud, person, advance, notices } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Plan');
    const other = await person('anna@example.org');
    await cloud.backend.invite(id, 'anna@example.org', 'editor');

    advance(LOCK_TIMEOUT_MS + 1000);
    expect(await other.acquireLock(id, false)).toEqual({ ok: true });
    renameProject('Zu spät');
    await cloud.flush();
    expect(current().mode).toBe('view');
    expect(project().name).toBe('Plan');
    expect(notices.at(-1)?.kind).toBe('error');
  });

  it('stopping saves and releases the lock', async () => {
    const { cloud, backend } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Plan');
    renameProject('Fertig');
    await cloud.stopEditing();
    expect(current().mode).toBe('view');
    expect(await backend.getLock(id)).toBeNull();
    expect(((await backend.loadProject(id)).data as Project).name).toBe('Fertig');
  });

  it('opening a local project leaves the cloud project and releases the lock', async () => {
    const { cloud, backend, session, repo } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const localId = project().id;
    const id = await cloud.createProject('Plan');
    renameProject('Gespeichert beim Verlassen');
    await session.openProject(localId);
    expect(useCloud.getState().current).toBeNull();
    expect(useSessionStore.getState().source).toBe('local');
    expect(useProjectStore.getState().readOnly).toBe(false);
    expect(await backend.getLock(id)).toBeNull();
    expect(((await backend.loadProject(id)).data as Project).name).toBe('Gespeichert beim Verlassen');
    expect(await repo.getLastOpenedId()).toBe(localId);
  });

  it('uploads a local project, keeping its id unless it is taken', async () => {
    const { cloud, repo, person } = await setup();
    const localId = project().id;
    await repo.save({ ...project(), name: 'Lokal' });
    await cloud.signUp('ich@example.org', 'geheim123');
    expect(await cloud.uploadLocal(localId)).toBe(localId);
    expect(current()).toMatchObject({ id: localId, role: 'owner', mode: 'edit' });
    expect(project().name).toBe('Lokal');
    expect(await repo.has(localId)).toBe(true);

    const other = await person('anna@example.org');
    const taken = 'aaaaaaaa-0000-4000-8000-000000000001';
    await other.createProject(taken, 'Fremd', SCHEMA_VERSION, doc(taken, 'Fremd'));
    await repo.save(doc(taken, 'Meins'));
    const copyId = await cloud.uploadLocal(taken);
    expect(copyId).not.toBe(taken);
    expect(project()).toMatchObject({ id: copyId, name: 'Meins' });

    // Ids of hand-made backup files are replaced by UUIDs.
    await repo.save(doc('handgemacht', 'Datei'));
    expect(await cloud.uploadLocal('handgemacht')).not.toBe('handgemacht');
  });

  it('reopens the last cloud project on start', async () => {
    const { cloud, repo, session } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Plan');
    expect(await repo.getLastOpenedId()).toBe(CLOUD_MARKER + id);
    await cloud.close();
    await session.start((x) => cloud.reopen(x));
    expect(current()).toMatchObject({ id, mode: 'view' });
    expect(project().id).toBe(id);
  });

  it('falls back to local projects if the cloud project is gone', async () => {
    const { cloud, repo, session } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    await repo.setLastOpenedId(`${CLOUD_MARKER}unknown`);
    await session.start((x) => cloud.reopen(x));
    expect(useSessionStore.getState().source).toBe('local');
    expect(useCloud.getState().current).toBeNull();
  });

  it('claims invitations on sign-up', async () => {
    const { cloud, person, notices } = await setup();
    const other = await person('anna@example.org');
    await other.createProject('p1', 'Plan', SCHEMA_VERSION, doc('p1', 'Plan'));
    expect(await other.invite('p1', 'Neu@Example.org', 'editor')).toBe('invited');
    await cloud.signUp('neu@example.org', 'geheim123');
    expect(useCloud.getState().projects).toMatchObject([{ id: 'p1', role: 'editor' }]);
    expect(notices.at(-1)?.text).toContain('eingeladen');
  });

  it('deleting the open project switches to a local one', async () => {
    const { cloud } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Plan');
    await cloud.deleteProject(id);
    expect(useCloud.getState().current).toBeNull();
    expect(useCloud.getState().projects).toEqual([]);
    expect(useSessionStore.getState().source).toBe('local');
  });

  it('signing out leaves the cloud project', async () => {
    const { cloud } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    await cloud.createProject('Plan');
    await cloud.signOut();
    expect(useCloud.getState()).toMatchObject({ user: null, projects: [], current: null });
    expect(useSessionStore.getState().source).toBe('local');
  });
});

describe('offline copy', () => {
  /** A backend that fails like a lost connection while `offline` is set. */
  function unreliable(inner: Backend) {
    const state = { offline: false };
    const backend = new Proxy(inner, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver) as unknown;
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          if (state.offline && key !== 'subscribe' && key !== 'onAuthChange') return Promise.reject(new Error('Failed to fetch'));
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    return { backend, state };
  }

  /** Signs up, creates "Festival" in the cloud and leaves it saved; returns what a restart needs. */
  async function firstVisit() {
    const { cloud, server, repo } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Festival');
    renameProject('Festival offline');
    await cloud.flush();
    await cloud.stopEditing();
    return { server, repo, id };
  }

  async function restart(server: FakeServer, repo: ReturnType<typeof createLocalProjectRepository>, offline: boolean) {
    const { backend, state } = unreliable(createFakeBackend(server));
    await backend.signIn('ich@example.org', 'geheim123');
    state.offline = offline;
    const session = createSession({ repo, autosaveDelayMs: 5 });
    useCloud.setState({ available: false, user: null, projects: [], current: null });
    const cloud = createCloudSession({ backend, session, notify: () => {}, autosaveDelayMs: 5, heartbeatMs: 60_000, pollMs: 60_000 });
    disposers.push(() => {
      cloud.dispose();
      session.dispose();
    });
    await cloud.init().catch(() => {});
    await session.start((id) => cloud.reopen(id));
    return { cloud, state };
  }

  it('shows the last server state read-only without a connection', async () => {
    const { server, repo, id } = await firstVisit();
    const { cloud, state } = await restart(server, repo, true);
    expect(project().name).toBe('Festival offline');
    expect(current()).toMatchObject({ id, mode: 'view', version: 2 });
    expect(current().offline?.savedAt).toBeTruthy();
    expect(useProjectStore.getState().readOnly).toBe(true);
    expect(await cloud.startEditing()).toEqual({ ok: false, reason: 'offline' });

    expect(await cloud.reconnect()).toBe(false);
    state.offline = false;
    expect(await cloud.reconnect()).toBe(true);
    expect(current().offline).toBeUndefined();
    expect(await cloud.startEditing()).toEqual({ ok: true });
  });

  it('opens the server state when online', async () => {
    const { server, repo, id } = await firstVisit();
    await restart(server, repo, false);
    expect(current()).toMatchObject({ id, mode: 'view' });
    expect(current().offline).toBeUndefined();
  });

  it('forgets the copy on sign-out', async () => {
    const { cloud, repo } = await setup();
    await cloud.signUp('ich@example.org', 'geheim123');
    const id = await cloud.createProject('Festival');
    expect(await repo.loadCloudCopy(id)).toMatchObject({ id, version: 1, role: 'owner' });
    await cloud.signOut();
    expect(await repo.loadCloudCopy(id)).toBeUndefined();
  });
});
