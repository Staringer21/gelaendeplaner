/**
 * Backend contract for accounts, cloud projects, members and the edit lock (stage 4).
 * Implemented by Supabase (`supabaseBackend.ts`) and by an in-memory fake for tests and e2e.
 * Raw project documents cross this boundary; the session migrates and checks them.
 */

export type Role = 'owner' | 'editor' | 'viewer';

export interface User {
  id: string;
  email: string;
}

export interface CloudProjectInfo {
  id: string;
  name: string;
  role: Role;
  version: number;
  updatedAt: string;
  /** E-mail of the person editing right now, if any. */
  lockedBy: string | null;
}

export interface CloudProject {
  /** The stored project document (not yet migrated). */
  data: unknown;
  version: number;
  role: Role;
}

export interface LockInfo {
  userId: string;
  email: string;
  heartbeatAt: string;
  /** False once the heartbeat is older than two minutes. */
  valid: boolean;
}

export interface Member {
  userId: string;
  email: string;
  role: Role;
}

export interface Invite {
  email: string;
  role: Role;
}

export type AcquireResult =
  | { ok: true }
  | { ok: false; reason: 'locked'; holder: string }
  | { ok: false; reason: 'not-allowed' }
  /** The app shows an offline copy; editing needs the server (stage 10). */
  | { ok: false; reason: 'offline' };

export type SaveResult = { ok: true; version: number } | { ok: false; reason: 'no-lock' | 'conflict' | 'not-allowed' };

export interface SaveRequest {
  id: string;
  name: string;
  schemaVersion: number;
  data: unknown;
  expectedVersion: number;
}

export type BackendErrorCode =
  | 'invalid-credentials'
  | 'email-taken'
  | 'weak-password'
  | 'invalid-email'
  | 'not-allowed'
  | 'not-found'
  | 'exists'
  | 'last-owner'
  | 'invalid'
  | 'confirmation-required'
  | 'network'
  | 'unknown';

export class BackendError extends Error {
  readonly code: BackendErrorCode;

  constructor(code: BackendErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'BackendError';
    this.code = code;
  }
}

/** What a realtime notification is about; listeners reload what they need. */
export type ChangeKind = 'project' | 'lock';

export interface Backend {
  // Accounts (e-mail and password; no e-mails are sent)
  currentUser(): Promise<User | null>;
  onAuthChange(listener: (user: User | null) => void): () => void;
  signIn(email: string, password: string): Promise<User>;
  signUp(email: string, password: string): Promise<User>;
  signOut(): Promise<void>;
  changePassword(password: string): Promise<void>;

  // Projects
  listProjects(): Promise<CloudProjectInfo[]>;
  loadProject(id: string): Promise<CloudProject>;
  /** Creates a project owned by the caller; returns its version (1). */
  createProject(id: string, name: string, schemaVersion: number, data: unknown): Promise<number>;
  saveProject(request: SaveRequest): Promise<SaveResult>;
  deleteProject(id: string): Promise<void>;

  // Edit lock
  getLock(id: string): Promise<LockInfo | null>;
  acquireLock(id: string, force: boolean): Promise<AcquireResult>;
  /** False if the caller no longer holds the lock. */
  heartbeat(id: string): Promise<boolean>;
  releaseLock(id: string): Promise<void>;

  // Members
  listMembers(id: string): Promise<Member[]>;
  /** Owner only; empty for others. */
  listInvites(id: string): Promise<Invite[]>;
  /** 'added' for an existing account, 'invited' until the person signs up with this address. */
  invite(id: string, email: string, role: Role): Promise<'added' | 'invited'>;
  removeInvite(id: string, email: string): Promise<void>;
  setRole(id: string, userId: string, role: Role): Promise<void>;
  removeMember(id: string, userId: string): Promise<void>;
  /** Turns invitations for the signed-in address into memberships; returns how many. */
  claimInvites(): Promise<number>;

  // Realtime
  subscribe(id: string, listener: (kind: ChangeKind) => void): () => void;
}
