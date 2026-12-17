import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../domain/project';
import { createLocalProjectRepository } from './localProjects';

let dbCounter = 0;
const freshRepo = () => {
  let t = Date.parse('2026-12-15T10:00:00Z');
  // Each save happens one minute later, so the list order is deterministic.
  return createLocalProjectRepository(`test-db-${++dbCounter}`, () => new Date((t += 60_000)));
};

describe('local project repository', () => {
  it('saves and loads a project', async () => {
    const repo = freshRepo();
    const p = createEmptyProject('a', 'Fest A');
    await repo.save(p);
    expect(await repo.load('a')).toEqual(p);
    expect(await repo.has('a')).toBe(true);
    expect(await repo.has('b')).toBe(false);
  });

  it('returns undefined for unknown projects', async () => {
    expect(await freshRepo().load('missing')).toBeUndefined();
  });

  it('lists projects, most recently saved first', async () => {
    const repo = freshRepo();
    await repo.save(createEmptyProject('a', 'Fest A'));
    await repo.save(createEmptyProject('b', 'Fest B'));
    await repo.save({ ...createEmptyProject('a', 'Fest A neu') });
    const list = await repo.list();
    expect(list.map((p) => [p.id, p.name])).toEqual([
      ['a', 'Fest A neu'],
      ['b', 'Fest B'],
    ]);
  });

  it('removes projects', async () => {
    const repo = freshRepo();
    await repo.save(createEmptyProject('a', 'Fest A'));
    await repo.remove('a');
    expect(await repo.list()).toEqual([]);
  });

  it('remembers the last opened project', async () => {
    const repo = freshRepo();
    expect(await repo.getLastOpenedId()).toBeUndefined();
    await repo.setLastOpenedId('b');
    expect(await repo.getLastOpenedId()).toBe('b');
  });

  it('upgrades a database of stage 1–9 and keeps its projects', async () => {
    const name = `test-db-${++dbCounter}`;
    const old = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('projects', { keyPath: 'id' });
        db.createObjectStore('meta');
      },
    });
    const p = createEmptyProject('alt', 'Altes Fest');
    await old.put('projects', { id: 'alt', name: 'Altes Fest', updatedAt: '2026-01-01T00:00:00Z', data: p });
    old.close();
    const repo = createLocalProjectRepository(name);
    expect(await repo.load('alt')).toEqual(p);
    await repo.saveCloudCopy({ id: 'c', version: 3, role: 'viewer', project: p });
    expect(await repo.loadCloudCopy('c')).toMatchObject({ id: 'c', version: 3, role: 'viewer', project: p });
    // Only one copy is kept.
    await repo.saveCloudCopy({ id: 'd', version: 1, role: 'owner', project: p });
    expect(await repo.loadCloudCopy('c')).toBeUndefined();
  });
});
