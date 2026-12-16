// i18n-ignore-file: error messages for the sync layer and diagnostics, never shown.
import type { SupabaseClient } from '@supabase/supabase-js';
import { NOT_RENEWED } from './sessionSafeFetch';

/**
 * The person's access token, for a call to the app's Worker (blobTransport.ts,
 * nearby.ts), which goes through no Supabase client and so not through
 * sessionSafeFetch. While an expired sign-in cannot be renewed (no network, a
 * busy Supabase Auth), supabase-js answers no session (answerAtOnceWhileOffline):
 * with a sign-in still saved that is offline, so the call fails as a lost
 * network does (`NOT_RENEWED`) and its transfer is tried again, rather than as
 * "Not signed in", which diagnostics read as a refused sign-in. Supabase
 * Auth's own error is thrown as it came, with its code and status.
 */
export async function accessToken(client: Pick<SupabaseClient, 'auth'>, hasSavedSignIn: () => Promise<boolean>): Promise<string> {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (token) return token;
  if (await hasSavedSignIn().catch(() => false)) throw new TypeError(NOT_RENEWED);
  throw new Error('Not signed in.');
}
