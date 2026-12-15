import type { Backend } from './types';

/**
 * Supabase project of the app. Both values are public: the key is the publishable (anon) key,
 * access is protected by row level security. Set them in `.env` (see docs/SUPABASE.md).
 */
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_KEY as string | undefined)?.trim() ?? '';

/** "fake": in-browser test backend for Playwright (VITE_BACKEND=fake). */
const BACKEND = import.meta.env.VITE_BACKEND as string | undefined;

/**
 * The backend, or null if the app runs without cloud (no Supabase configured).
 * Loaded on demand so the Supabase client does not weigh on the first paint.
 */
export async function createBackend(): Promise<Backend | null> {
  if (BACKEND === 'fake') {
    const { FakeServer, createFakeBackend } = await import('./fakeBackend');
    return createFakeBackend(new FakeServer({ storageKey: 'gelaendeplaner.fake-server' }), {
      sessionKey: 'gelaendeplaner.fake-session',
    });
  }
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  const { createSupabaseBackend } = await import('./supabaseBackend');
  return createSupabaseBackend(SUPABASE_URL, SUPABASE_KEY);
}
