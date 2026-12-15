/**
 * In-memory stand-in for the Supabase backend. It follows the rules of the SQL functions in
 * supabase/migrations (roles, lock, versions, invitations) and serves unit tests and the
 * Playwright flows. With a storage key it keeps its state in localStorage, so several tabs act
 * like several people on one server; each tab keeps its own sign-in in sessionStorage.
 */
import {
  BackendError,
  type AcquireResult,
  type Backend,
  type ChangeKind,
  type CloudProjectInfo,
  type Invite,
  type LockInfo,
  type Member,
  type Role,
  type SaveRequest,
  type SaveResult,
  type User,
} from './types';

export const LOCK_TIMEOUT_MS = 2 * 60 * 1000;

interface State {
  users: { id: string; email: string; password: string }[];
  projects: { id: string; name: string; schemaVersion: number; version: number; data: unknown; updatedAt: string }[];
  members: { projectId: string; userId: string; role: Role }[];
  invites: { projectId: string; email: string; role: Role }[];
  locks: { projectId: string; userId: string; heartbeatAt: number }[];
}

const emptyState = (): State => ({ users: [], projects: [], members: [], invites: [], locks: [] });
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

type Listener = (projectId: string | null, kind: ChangeKind) => void;

export class FakeServer {
  state: State = emptyState();
  readonly now: () => number;
  private readonly storageKey: string | undefined;
  private readonly listeners = new Set<Listener>();

  constructor(opts: { now?: () => number; storageKey?: string } = {}) {
    this.now = opts.now ?? (() => Date.now());
    this.storageKey = opts.storageKey;
    if (this.storageKey && typeof localStorage !== 'undefined') {
      this.reload();
      // Another tab changed the server: reload and tell everyone to refresh.
      window.addEventListener('storage', (e) => {
        if (e.key !== this.storageKey) return;
        this.reload();
        for (const l of this.listeners) {
          l(null, 'project');
          l(null, 'lock');
        }
      });
    }
  }

  private reload() {
    const raw = localStorage.getItem(this.storageKey!);
    this.state = raw ? (JSON.parse(raw) as State) : emptyState();
  }

  /** Runs a change, stores it and notifies listeners of that project. */
  change<T>(projectId: string | null, kinds: ChangeKind[], fn: (s: State) => T): T {
    if (this.storageKey) this.reload();
    const result = fn(this.state);
    if (this.storageKey) localStorage.setItem(this.storageKey, JSON.stringify(this.state));
    for (const kind of kinds) for (const l of this.listeners) l(projectId, kind);
    return result;
  }

  read<T>(fn: (s: State) => T): T {
    if (this.storageKey) this.reload();
    return fn(this.state);
  }

  listen(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export interface FakeBackendOptions {
  /** Keeps the sign-in of this tab across reloads. */
  sessionKey?: string;
  newId?: () => string;
}

export function createFakeBackend(server: FakeServer, opts: FakeBackendOptions = {}): Backend {
  const newId = opts.newId ?? (() => crypto.randomUUID());
  const authListeners = new Set<(u: User | null) => void>();
  let user: User | null = null;
  if (opts.sessionKey && typeof sessionStorage !== 'undefined') {
    const raw = sessionStorage.getItem(opts.sessionKey);
    user = raw ? (JSON.parse(raw) as User) : null;
  }
  const setUser = (u: User | null) => {
    user = u;
    if (opts.sessionKey) {
      if (u) sessionStorage.setItem(opts.sessionKey, JSON.stringify(u));
      else sessionStorage.removeItem(opts.sessionKey);
    }
    for (const l of authListeners) l(u);
  };
  const me = (): User => {
    if (!user) throw new BackendError('not-allowed');
    return user;
  };
  const roleIn = (s: State, projectId: string): Role | null =>
    s.members.find((m) => m.projectId === projectId && m.userId === user?.id)?.role ?? null;
  const emailOf = (s: State, id: string) => s.users.find((u) => u.id === id)?.email ?? '?';
  const validLock = (s: State, projectId: string) => {
    const l = s.locks.find((x) => x.projectId === projectId);
    return l && l.heartbeatAt > server.now() - LOCK_TIMEOUT_MS ? l : undefined;
  };
  const owner = (s: State, projectId: string) => {
    if (roleIn(s, projectId) !== 'owner') throw new BackendError('not-allowed');
  };
  const lastOwner = (s: State, projectId: string, userId: string) =>
    s.members.find((m) => m.projectId === projectId && m.userId === userId)?.role === 'owner' &&
    s.members.filter((m) => m.projectId === projectId && m.role === 'owner').length === 1;
  const normal = (email: string) => email.trim().toLowerCase();

  return {
    async currentUser() {
      return user;
    },
    onAuthChange(listener) {
      authListeners.add(listener);
      return () => authListeners.delete(listener);
    },
    async signIn(email, password) {
      const found = server.read((s) => s.users.find((u) => u.email === normal(email) && u.password === password));
      if (!found) throw new BackendError('invalid-credentials');
      const u = { id: found.id, email: found.email };
      setUser(u);
      return u;
    },
    async signUp(email, password) {
      const e = normal(email);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new BackendError('invalid-email');
      if (password.length < 8) throw new BackendError('weak-password');
      const u = server.change(null, [], (s) => {
        if (s.users.some((x) => x.email === e)) throw new BackendError('email-taken');
        const created = { id: newId(), email: e, password };
        s.users.push(created);
        return { id: created.id, email: e };
      });
      setUser(u);
      return u;
    },
    async signOut() {
      setUser(null);
    },
    async changePassword(password) {
      const u = me();
      if (password.length < 8) throw new BackendError('weak-password');
      server.change(null, [], (s) => {
        s.users.find((x) => x.id === u.id)!.password = password;
      });
    },

    async listProjects() {
      const u = me();
      return server.read((s) =>
        s.members
          .filter((m) => m.userId === u.id)
          .map((m): CloudProjectInfo => {
            const p = s.projects.find((x) => x.id === m.projectId)!;
            const lock = validLock(s, p.id);
            return {
              id: p.id,
              name: p.name,
              role: m.role,
              version: p.version,
              updatedAt: p.updatedAt,
              lockedBy: lock ? emailOf(s, lock.userId) : null,
            };
          })
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      );
    },
    async loadProject(id) {
      me();
      return server.read((s) => {
        const role = roleIn(s, id);
        const p = s.projects.find((x) => x.id === id);
        if (!role || !p) throw new BackendError('not-found');
        return { data: clone(p.data), version: p.version, role };
      });
    },
    async createProject(id, name, schemaVersion, data) {
      const u = me();
      return server.change(id, ['project'], (s) => {
        if (s.projects.some((p) => p.id === id)) throw new BackendError('exists');
        s.projects.push({ id, name, schemaVersion, version: 1, data: clone(data), updatedAt: new Date(server.now()).toISOString() });
        s.members.push({ projectId: id, userId: u.id, role: 'owner' });
        return 1;
      });
    },
    async saveProject(r: SaveRequest): Promise<SaveResult> {
      const u = me();
      return server.change(r.id, ['project'], (s): SaveResult => {
        const role = roleIn(s, r.id);
        if (role !== 'owner' && role !== 'editor') return { ok: false, reason: 'not-allowed' };
        const lock = validLock(s, r.id);
        if (!lock || lock.userId !== u.id) return { ok: false, reason: 'no-lock' };
        const p = s.projects.find((x) => x.id === r.id)!;
        if (p.version !== r.expectedVersion) return { ok: false, reason: 'conflict' };
        Object.assign(p, {
          name: r.name,
          schemaVersion: r.schemaVersion,
          data: clone(r.data),
          version: p.version + 1,
          updatedAt: new Date(server.now()).toISOString(),
        });
        lock.heartbeatAt = server.now();
        return { ok: true, version: p.version };
      });
    },
    async deleteProject(id) {
      me();
      server.change(id, ['project'], (s) => {
        owner(s, id);
        s.projects = s.projects.filter((p) => p.id !== id);
        s.members = s.members.filter((m) => m.projectId !== id);
        s.invites = s.invites.filter((i) => i.projectId !== id);
        s.locks = s.locks.filter((l) => l.projectId !== id);
      });
    },

    async getLock(id): Promise<LockInfo | null> {
      me();
      return server.read((s) => {
        if (!roleIn(s, id)) return null;
        const l = s.locks.find((x) => x.projectId === id);
        if (!l) return null;
        return {
          userId: l.userId,
          email: emailOf(s, l.userId),
          heartbeatAt: new Date(l.heartbeatAt).toISOString(),
          valid: l.heartbeatAt > server.now() - LOCK_TIMEOUT_MS,
        };
      });
    },
    async acquireLock(id, force): Promise<AcquireResult> {
      const u = me();
      return server.change(id, ['lock'], (s): AcquireResult => {
        const role = roleIn(s, id);
        if (role !== 'owner' && role !== 'editor') return { ok: false, reason: 'not-allowed' };
        const current = s.locks.find((l) => l.projectId === id);
        const free = !current || current.userId === u.id || current.heartbeatAt <= server.now() - LOCK_TIMEOUT_MS;
        if (!free && !(force && role === 'owner')) return { ok: false, reason: 'locked', holder: emailOf(s, current!.userId) };
        s.locks = s.locks.filter((l) => l.projectId !== id);
        s.locks.push({ projectId: id, userId: u.id, heartbeatAt: server.now() });
        return { ok: true };
      });
    },
    async heartbeat(id) {
      const u = me();
      return server.change(id, [], (s) => {
        const l = s.locks.find((x) => x.projectId === id && x.userId === u.id);
        if (!l) return false;
        l.heartbeatAt = server.now();
        return true;
      });
    },
    async releaseLock(id) {
      const u = me();
      server.change(id, ['lock'], (s) => {
        s.locks = s.locks.filter((l) => !(l.projectId === id && l.userId === u.id));
      });
    },

    async listMembers(id): Promise<Member[]> {
      me();
      const rank: Record<Role, number> = { owner: 0, editor: 1, viewer: 2 };
      return server.read((s) =>
        roleIn(s, id)
          ? s.members
              .filter((m) => m.projectId === id)
              .map((m) => ({ userId: m.userId, email: emailOf(s, m.userId), role: m.role }))
              .sort((a, b) => rank[a.role] - rank[b.role] || a.email.localeCompare(b.email))
          : [],
      );
    },
    async listInvites(id): Promise<Invite[]> {
      me();
      return server.read((s) =>
        roleIn(s, id) === 'owner'
          ? s.invites.filter((i) => i.projectId === id).map((i) => ({ email: i.email, role: i.role }))
          : [],
      );
    },
    async invite(id, email, role) {
      me();
      const e = normal(email);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new BackendError('invalid');
      return server.change(id, ['project'], (s) => {
        owner(s, id);
        const existing = s.users.find((u) => u.email === e);
        if (existing) {
          const m = s.members.find((x) => x.projectId === id && x.userId === existing.id);
          if (m) m.role = role;
          else s.members.push({ projectId: id, userId: existing.id, role });
          return 'added' as const;
        }
        s.invites = s.invites.filter((i) => !(i.projectId === id && i.email === e));
        s.invites.push({ projectId: id, email: e, role });
        return 'invited' as const;
      });
    },
    async removeInvite(id, email) {
      me();
      server.change(id, [], (s) => {
        owner(s, id);
        s.invites = s.invites.filter((i) => !(i.projectId === id && i.email === normal(email)));
      });
    },
    async setRole(id, userId, role) {
      me();
      server.change(id, ['project', 'lock'], (s) => {
        owner(s, id);
        if (role !== 'owner' && lastOwner(s, id, userId)) throw new BackendError('last-owner');
        const m = s.members.find((x) => x.projectId === id && x.userId === userId);
        if (m) m.role = role;
        if (role === 'viewer') s.locks = s.locks.filter((l) => !(l.projectId === id && l.userId === userId));
      });
    },
    async removeMember(id, userId) {
      const u = me();
      server.change(id, ['project', 'lock'], (s) => {
        if (userId !== u.id) owner(s, id);
        if (lastOwner(s, id, userId)) throw new BackendError('last-owner');
        s.members = s.members.filter((m) => !(m.projectId === id && m.userId === userId));
        s.locks = s.locks.filter((l) => !(l.projectId === id && l.userId === userId));
      });
    },
    async claimInvites() {
      const u = me();
      return server.change(null, ['project'], (s) => {
        const mine = s.invites.filter((i) => i.email === u.email);
        for (const i of mine) {
          if (!s.members.some((m) => m.projectId === i.projectId && m.userId === u.id)) {
            s.members.push({ projectId: i.projectId, userId: u.id, role: i.role });
          }
        }
        s.invites = s.invites.filter((i) => i.email !== u.email);
        return mine.length;
      });
    },

    subscribe(id, listener) {
      return server.listen((projectId, kind) => {
        if (projectId === null || projectId === id) listener(kind);
      });
    },
  };
}
