/**
 * Backend on Supabase: e-mail/password auth, and the security-definer functions of
 * supabase/migrations for everything else (clients never write tables directly).
 */
import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';
import {
  BackendError,
  type AcquireResult,
  type Backend,
  type BackendErrorCode,
  type CloudProjectInfo,
  type Invite,
  type LockInfo,
  type Member,
  type Role,
  type SaveResult,
  type User,
} from './types';

const toUser = (u: SupabaseUser | null | undefined): User | null => (u?.email ? { id: u.id, email: u.email } : null);

const AUTH_CODES: Record<string, BackendErrorCode> = {
  invalid_credentials: 'invalid-credentials',
  user_already_exists: 'email-taken',
  email_exists: 'email-taken',
  weak_password: 'weak-password',
  email_address_invalid: 'invalid-email',
  validation_failed: 'invalid-email',
};

function fail(error: { message: string; code?: string; status?: number } | null): never {
  if (!error) throw new BackendError('unknown');
  const code = (error.code && AUTH_CODES[error.code]) || (error.status === 0 || /fetch/i.test(error.message) ? 'network' : 'unknown');
  throw new BackendError(code, error.message);
}

/** Result object of the jsonb functions: { ok, reason?, ... }. */
type FnResult = { ok: boolean; reason?: string } & Record<string, unknown>;

export function createSupabaseBackend(url: string, key: string): Backend {
  const client: SupabaseClient = createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  async function rpc<T>(fn: string, params: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await client.rpc(fn, params);
    if (error) fail(error);
    return data as T;
  }

  /** Calls a function returning { ok, reason } and turns `ok: false` into a BackendError. */
  async function command(fn: string, params: Record<string, unknown>): Promise<FnResult> {
    const r = await rpc<FnResult>(fn, params);
    if (!r.ok) throw new BackendError((r.reason as BackendErrorCode) ?? 'unknown');
    return r;
  }

  return {
    async currentUser() {
      const { data } = await client.auth.getSession();
      return toUser(data.session?.user);
    },
    onAuthChange(listener) {
      const { data } = client.auth.onAuthStateChange((_event, session) => listener(toUser(session?.user)));
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) fail(error);
      return toUser(data.user)!;
    },
    async signUp(email, password) {
      const { data, error } = await client.auth.signUp({ email: email.trim(), password });
      if (error) fail(error);
      // Without a session, e-mail confirmation is still switched on in Supabase (docs/SUPABASE.md).
      if (!data.session) throw new BackendError('confirmation-required');
      return toUser(data.user)!;
    },
    async signOut() {
      const { error } = await client.auth.signOut();
      if (error) fail(error);
    },
    async changePassword(password) {
      const { error } = await client.auth.updateUser({ password });
      if (error) fail(error);
    },

    async listProjects() {
      const rows = await rpc<
        { id: string; name: string; role: Role; version: number; updated_at: string; locked_by: string | null }[]
      >('my_projects');
      return rows.map(
        (r): CloudProjectInfo => ({
          id: r.id,
          name: r.name,
          role: r.role,
          version: r.version,
          updatedAt: r.updated_at,
          lockedBy: r.locked_by,
        }),
      );
    },
    async loadProject(id) {
      const r = await command('load_project', { p_project: id });
      return { data: r.data, version: r.version as number, role: r.role as Role };
    },
    async createProject(id, name, schemaVersion, data) {
      const r = await command('create_project', { p_project: id, p_name: name, p_schema: schemaVersion, p_data: data });
      return r.version as number;
    },
    async saveProject(req): Promise<SaveResult> {
      const r = await rpc<FnResult>('save_project', {
        p_project: req.id,
        p_name: req.name,
        p_schema: req.schemaVersion,
        p_data: req.data,
        p_expected: req.expectedVersion,
      });
      return r.ok ? { ok: true, version: r.version as number } : { ok: false, reason: r.reason as 'no-lock' | 'conflict' | 'not-allowed' };
    },
    async deleteProject(id) {
      await command('delete_project', { p_project: id });
    },

    async getLock(id): Promise<LockInfo | null> {
      const rows = await rpc<{ user_id: string; email: string; heartbeat_at: string; valid: boolean }[]>('get_lock', {
        p_project: id,
      });
      const r = rows[0];
      return r ? { userId: r.user_id, email: r.email, heartbeatAt: r.heartbeat_at, valid: r.valid } : null;
    },
    async acquireLock(id, force): Promise<AcquireResult> {
      const r = await rpc<FnResult>('acquire_lock', { p_project: id, p_force: force });
      if (r.ok) return { ok: true };
      return r.reason === 'locked' ? { ok: false, reason: 'locked', holder: String(r.holder ?? '') } : { ok: false, reason: 'not-allowed' };
    },
    async heartbeat(id) {
      return rpc<boolean>('heartbeat_lock', { p_project: id });
    },
    async releaseLock(id) {
      await rpc('release_lock', { p_project: id });
    },

    async listMembers(id): Promise<Member[]> {
      const rows = await rpc<{ user_id: string; email: string; role: Role }[]>('list_members', { p_project: id });
      return rows.map((r) => ({ userId: r.user_id, email: r.email, role: r.role }));
    },
    async listInvites(id): Promise<Invite[]> {
      return rpc<Invite[]>('list_invites', { p_project: id });
    },
    async invite(id, email, role) {
      const r = await command('invite_member', { p_project: id, p_email: email, p_role: role });
      return r.result as 'added' | 'invited';
    },
    async removeInvite(id, email) {
      await command('remove_invite', { p_project: id, p_email: email });
    },
    async setRole(id, userId, role) {
      await command('set_member_role', { p_project: id, p_user: userId, p_role: role });
    },
    async removeMember(id, userId) {
      await command('remove_member', { p_project: id, p_user: userId });
    },
    async claimInvites() {
      return rpc<number>('claim_invites');
    },

    subscribe(id, listener) {
      const channel = client
        .channel(`project:${id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'projects', filter: `id=eq.${id}` }, () =>
          listener('project'),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'edit_locks', filter: `project_id=eq.${id}` }, () =>
          listener('lock'),
        )
        .subscribe();
      return () => void client.removeChannel(channel);
    },
  };
}
