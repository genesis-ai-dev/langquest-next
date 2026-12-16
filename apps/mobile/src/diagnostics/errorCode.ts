import { classifyTransferFailure, UNRENEWED_TEXT } from '@langquest-next/sync';

// An error's class and code for field diagnostics (docs/diagnostics.md), read
// from its fields, never recorded from its message: report.ts records them,
// authDiag.ts names sign-in outcomes by them. Apart from report.ts, so the
// recorder (diagnostics.ts) names its own delivery failures without it.

/** A code-written code: Supabase Auth's (`invalid_credentials`), a SQLSTATE (`42501`), PostgREST's (`PGRST301`) or ours. */
const CODE = /^[A-Za-z0-9_]{1,40}$/;

const httpStatus = (s: unknown): number | undefined => (typeof s === 'number' && s >= 100 && s < 600 ? s : undefined);

/**
 * A fixed code for an error, never its message: Supabase Auth's and
 * PostgREST's `code` (`invalid_credentials`, `42501`, `PGRST301`); an HTTP
 * status as `http<status>`, the error's own or an Edge Function's reply's
 * (`context.status`, FunctionsHttpError); `unrenewed` when the phone held
 * it back because the sign-in could not be renewed yet (sessionSafeFetch.ts,
 * offline for every purpose but this); `offline` when the call never
 * reached the server: our transport's OfflineError, supabase-js's
 * FunctionsFetchError and AuthRetryableFetchError with no status, and a
 * failed fetch with no code or status, which only the platform's words tell
 * apart (PostgREST answers one as a plain `{ message, code: '' }`).
 */
export function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const e = error as { code?: unknown; status?: unknown; name?: unknown; message?: unknown; context?: { status?: unknown } | null };
  // `unknown` says there was none (a reply that was not JSON): a status says more, when there is one.
  const code = typeof e.code === 'string' && CODE.test(e.code) ? e.code : undefined;
  if (code !== undefined && code !== 'unknown') return code;
  const status = httpStatus(e.status) ?? httpStatus(e.context?.status);
  if (status !== undefined) return `http${status}`;
  const message = typeof e.message === 'string' ? e.message : '';
  if (e.name === 'UnrenewedError' || UNRENEWED_TEXT.test(message)) return 'unrenewed';
  if (e.name === 'OfflineError' || e.name === 'FunctionsFetchError' || e.name === 'AuthRetryableFetchError') return 'offline';
  if (message && classifyTransferFailure(error instanceof Error ? error : new Error(message)) === 'offline') return 'offline';
  return code;
}

/**
 * An error's class: its name, or `PostgrestError` for the plain object
 * PostgREST answers with (`{ message, code, details, hint }`), which is no
 * Error; anything else thrown is its `typeof`.
 */
export function errorName(error: unknown): string {
  if (error instanceof Error) return error.name;
  if (error && typeof error === 'object') {
    const e = error as Record<string, unknown>;
    if (typeof e['message'] === 'string' && typeof e['code'] === 'string' && ('details' in e || 'hint' in e)) return 'PostgrestError';
  }
  return typeof error;
}
