import 'fake-indexeddb/auto';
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
});
