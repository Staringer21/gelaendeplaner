/**
 * Runs the Supabase migration against PGlite (Postgres in WebAssembly) with a minimal stand-in
 * for Supabase's auth schema, and checks the security functions and row level security.
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const MIGRATIONS = fileURLToPath(new URL('../migrations', import.meta.url));

const AUTH_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, email varchar(255));
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.email() returns text language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.email', true), '') $$;
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  grant usage on schema auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  create publication supabase_realtime;
`;

const USERS = {
  owner: { id: '00000000-0000-4000-8000-000000000001', email: 'owner@example.org' },
  editor: { id: '00000000-0000-4000-8000-000000000002', email: 'editor@example.org' },
  viewer: { id: '00000000-0000-4000-8000-000000000003', email: 'viewer@example.org' },
  stranger: { id: '00000000-0000-4000-8000-000000000004', email: 'stranger@example.org' },
};
type UserName = keyof typeof USERS;
const P = '11111111-1111-4111-8111-111111111111';

let db: PGlite;

async function signIn(id: string, email: string) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.email', $2, false)`, [
    id,
    email,
  ]);
  await db.exec('set role authenticated');
}

/** Runs `sql` as a signed-in user (role authenticated), like a supabase-js call. */
async function as<T = Record<string, unknown>>(user: UserName, sql: string, params: unknown[] = []): Promise<T[]> {
  await signIn(USERS[user].id, USERS[user].email);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

/** Calls a function returning jsonb and gives back that object. */
async function call(user: UserName, fn: string, ...args: unknown[]): Promise<Record<string, unknown>> {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
  const rows = await as<{ r: Record<string, unknown> }>(user, `select public.${fn}(${placeholders}) as r`, args);
  return rows[0]!.r;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  for (const file of readdirSync(MIGRATIONS).sort()) await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  for (const u of Object.values(USERS)) await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email]);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.projects, public.project_invites cascade;');
  await call('owner', 'create_project', P, 'Straßenfest', 2, JSON.stringify({ schemaVersion: 2 }));
  await call('owner', 'invite_member', P, USERS.editor.email, 'editor');
  await call('owner', 'invite_member', P, USERS.viewer.email, 'viewer');
});

describe('projects and reading rights', () => {
  it('makes the creator owner and lets only members read', async () => {
    expect(await as('owner', 'select role, name from public.my_projects()')).toEqual([{ role: 'owner', name: 'Straßenfest' }]);
    expect(await as('viewer', 'select id from public.projects')).toHaveLength(1);
    expect(await as('stranger', 'select id from public.projects')).toHaveLength(0);
    expect(await as('stranger', 'select * from public.project_members')).toHaveLength(0);
    expect(await call('stranger', 'load_project', P)).toMatchObject({ ok: false, reason: 'not-found' });
    expect(await call('viewer', 'load_project', P)).toMatchObject({ ok: true, version: 1, role: 'viewer' });
  });

  it('refuses direct writes', async () => {
    await expect(as('owner', `update public.projects set name = 'x'`)).rejects.toThrow(/permission denied/);
    await expect(
      as('owner', `insert into public.project_members values ('${P}', '${USERS.stranger.id}', 'owner')`),
    ).rejects.toThrow(/permission denied/);
  });

  it('refuses a second project with the same id', async () => {
    expect(await call('editor', 'create_project', P, 'Kopie', 2, '{}')).toMatchObject({ ok: false, reason: 'exists' });
  });
});

describe('edit lock and saving', () => {
  const save = (user: UserName, expected: number) =>
    call(user, 'save_project', P, 'Straßenfest', 2, JSON.stringify({ schemaVersion: 2, by: user }), expected);

  it('saves only with the lock and the expected version', async () => {
    expect(await save('editor', 1)).toMatchObject({ ok: false, reason: 'no-lock' });
    expect(await call('editor', 'acquire_lock', P, false)).toEqual({ ok: true });
    expect(await save('editor', 1)).toEqual({ ok: true, version: 2 });
    expect(await save('editor', 1)).toMatchObject({ ok: false, reason: 'conflict' });
  });

  it('lets one person edit at a time; the owner can take over', async () => {
    await call('editor', 'acquire_lock', P, false);
    expect(await call('owner', 'acquire_lock', P, false)).toMatchObject({
      ok: false,
      reason: 'locked',
      holder: USERS.editor.email,
    });
    expect(await call('owner', 'acquire_lock', P, true)).toEqual({ ok: true });
    expect(await as<{ r: boolean }>('editor', 'select public.heartbeat_lock($1) as r', [P])).toEqual([{ r: false }]);
    expect(await save('editor', 1)).toMatchObject({ ok: false, reason: 'no-lock' });
    expect((await as('viewer', 'select email, valid from public.get_lock($1)', [P]))[0]).toEqual({
      email: USERS.owner.email,
      valid: true,
    });
  });

  it('lets an editor take an expired lock, but not force a valid one', async () => {
    await call('owner', 'acquire_lock', P, false);
    expect(await call('editor', 'acquire_lock', P, true)).toMatchObject({ ok: false, reason: 'locked' });
    await db.exec(`update public.edit_locks set heartbeat_at = now() - interval '3 minutes'`);
    expect(await call('editor', 'acquire_lock', P, false)).toEqual({ ok: true });
  });

  it('never gives viewers or strangers the lock', async () => {
    expect(await call('viewer', 'acquire_lock', P, false)).toMatchObject({ ok: false, reason: 'not-allowed' });
    expect(await call('stranger', 'acquire_lock', P, true)).toMatchObject({ ok: false, reason: 'not-allowed' });
  });

  it('releases the lock', async () => {
    await call('editor', 'acquire_lock', P, false);
    await as('editor', 'select public.release_lock($1)', [P]);
    expect(await call('owner', 'acquire_lock', P, false)).toEqual({ ok: true });
  });
});

describe('members and invitations', () => {
  it('turns invitations into memberships on sign-in', async () => {
    expect(await call('owner', 'invite_member', P, 'Neu@Example.org', 'editor')).toEqual({ ok: true, result: 'invited' });
    expect(await as('owner', 'select email, role from public.list_invites($1)', [P])).toContainEqual({
      email: 'neu@example.org',
      role: 'editor',
    });
    const id = '00000000-0000-4000-8000-000000000009';
    await db.query('insert into auth.users (id, email) values ($1, $2)', [id, 'neu@example.org']);
    await signIn(id, 'neu@example.org');
    const claimed = (await db.query<{ n: number }>('select public.claim_invites() as n')).rows[0]!.n;
    const mine = (await db.query<{ role: string }>('select role from public.my_projects()')).rows;
    await db.exec('reset role');
    expect(claimed).toBe(1);
    expect(mine).toEqual([{ role: 'editor' }]);
  });

  it('adds existing accounts directly and lists members', async () => {
    // editor and viewer existed already: no invitations left.
    expect(await as('owner', 'select * from public.list_invites($1)', [P])).toEqual([]);
    expect((await as('viewer', 'select email, role from public.list_members($1)', [P])).map((m) => m.role)).toEqual([
      'owner',
      'editor',
      'viewer',
    ]);
    expect(await as('stranger', 'select * from public.list_members($1)', [P])).toEqual([]);
  });

  it('lets only the owner manage members and keeps one owner', async () => {
    expect(await call('editor', 'invite_member', P, 'x@example.org', 'owner')).toMatchObject({ reason: 'not-allowed' });
    expect(await call('editor', 'set_member_role', P, USERS.editor.id, 'owner')).toMatchObject({ reason: 'not-allowed' });
    expect(await call('owner', 'set_member_role', P, USERS.owner.id, 'viewer')).toMatchObject({ reason: 'last-owner' });
    expect(await call('owner', 'remove_member', P, USERS.owner.id)).toMatchObject({ reason: 'last-owner' });
    expect(await call('owner', 'set_member_role', P, USERS.viewer.id, 'editor')).toEqual({ ok: true });
    expect(await call('viewer', 'remove_member', P, USERS.viewer.id)).toEqual({ ok: true }); // leaves
    expect(await call('viewer', 'load_project', P)).toMatchObject({ ok: false });
  });

  it('drops the lock when the holder becomes a viewer', async () => {
    await call('editor', 'acquire_lock', P, false);
    await call('owner', 'set_member_role', P, USERS.editor.id, 'viewer');
    expect(await as('owner', 'select * from public.get_lock($1)', [P])).toEqual([]);
  });

  it('deletes projects only for owners', async () => {
    expect(await call('editor', 'delete_project', P)).toMatchObject({ ok: false });
    expect(await call('owner', 'delete_project', P)).toEqual({ ok: true });
    expect(await as('owner', 'select * from public.my_projects()')).toEqual([]);
  });
});
