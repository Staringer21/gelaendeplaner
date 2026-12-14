import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../domain/project';
import { createLocalProjectRepository } from '../io/localProjects';
import { ProjectFileError, serializeProject } from '../io/projectFile';
import { renameProject } from './commands';
import { useProjectStore } from './projectStore';
import { createSession, DEFAULT_PROJECT_NAME, useSessionStore, type Session } from './session';

let n = 0;
let session: Session | undefined;

const setup = () => {
  let ids = 0;
  const repo = createLocalProjectRepository(`session-db-${++n}`);
  session = createSession({ repo, newId: () => `id-${++ids}`, autosaveDelayMs: 5 });
  return { repo, session };
};

const current = () => useProjectStore.getState().project!;

afterEach(() => session?.dispose());

describe('session', () => {
  it('creates a project on first start', async () => {
    const { repo, session } = setup();
    await session.start();
    expect(current().name).toBe(DEFAULT_PROJECT_NAME);
    expect(await repo.getLastOpenedId()).toBe(current().id);
    expect(useSessionStore.getState().ready).toBe(true);
  });

  it('reopens the last opened project', async () => {
    const { repo, session } = setup();
    await repo.save(createEmptyProject('a', 'A'));
    await repo.save(createEmptyProject('b', 'B'));
    await repo.setLastOpenedId('a');
    await session.start();
    expect(current().id).toBe('a');
  });

  it('skips unreadable projects on start and reports them', async () => {
    const { repo, session } = setup();
    await repo.save({ ...createEmptyProject('bad', 'Kaputt'), schemaVersion: 999 });
    await repo.save(createEmptyProject('ok', 'OK'));
    await repo.setLastOpenedId('bad');
    const result = await session.start();
    expect(current().id).toBe('ok');
    expect(result.failedId).toBe('bad');
  });

  it('autosaves edits', async () => {
    const { repo, session } = setup();
    await session.start();
    renameProject('Umbenannt');
    expect(useSessionStore.getState().saveStatus).toBe('pending');
    await session.flush();
    expect((await repo.load(current().id))?.name).toBe('Umbenannt');
    expect(useSessionStore.getState().saveStatus).toBe('saved');
    expect(useSessionStore.getState().localProjects[0]?.name).toBe('Umbenannt');
  });

  it('autosaves after the delay without an explicit flush', async () => {
    const { repo, session } = setup();
    await session.start();
    renameProject('Später');
    await new Promise((r) => setTimeout(r, 50));
    await session.flush();
    expect((await repo.load(current().id))?.name).toBe('Später');
  });

  it('saves pending edits before switching projects', async () => {
    const { repo, session } = setup();
    await session.start();
    const firstId = current().id;
    renameProject('Erstes');
    await session.createProject('Zweites');
    expect(current().name).toBe('Zweites');
    expect((await repo.load(firstId))?.name).toBe('Erstes');
    await session.openProject(firstId);
    expect(current().name).toBe('Erstes');
  });

  it('deletes the open project and switches to another', async () => {
    const { repo, session } = setup();
    await session.start();
    const first = current().id;
    await session.createProject('Zweites');
    const second = current().id;
    await session.deleteProject(second);
    expect(current().id).toBe(first);
    expect(await repo.has(second)).toBe(false);
  });

  it('creates a new project after deleting the last one', async () => {
    const { session } = setup();
    await session.start();
    const only = current().id;
    await session.deleteProject(only);
    expect(current().id).not.toBe(only);
    expect(useSessionStore.getState().localProjects).toHaveLength(1);
  });

  it('imports a file as a new project', async () => {
    const { repo, session } = setup();
    await session.start();
    const file = serializeProject(createEmptyProject('from-file', 'Aus Datei'));
    await session.importFile(file);
    expect(current().id).toBe('from-file');
    expect(await repo.has('from-file')).toBe(true);
  });

  it('imports a copy when the id already exists', async () => {
    const { session } = setup();
    await session.start();
    const original = current();
    await session.importFile(serializeProject(original));
    expect(current().id).not.toBe(original.id);
    expect(current().name).toBe(`${original.name} (Kopie)`);
    expect(useSessionStore.getState().localProjects).toHaveLength(2);
  });

  it('rejects broken files and keeps the open project', async () => {
    const { session } = setup();
    await session.start();
    const before = current().id;
    await expect(session.importFile('{"x":1}')).rejects.toBeInstanceOf(ProjectFileError);
    expect(current().id).toBe(before);
  });
});
