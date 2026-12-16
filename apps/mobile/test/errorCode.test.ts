/**
 * The fixed code and class field diagnostics keep for a failure (docs/diagnostics.md), never its
 * words. Why these tests: supabase-js answers a failed fetch as a plain `{ message, code: '' }`,
 * an Edge Function's refusal keeps its status on `context`, and our own code rethrew both as a
 * bare Error, so a whole class of field failures arrived as `object` with no code: support could
 * not tell "no connection" from "the server said no".
 */
import { OfflineError, UnrenewedError } from '@langquest-next/sync';
import { errorCode, errorName } from '../src/diagnostics/errorCode';
import { ResetError } from '../src/auth/passwordReset';
import { RpcError, failureOutcome } from '../src/session/authOutcome';
import { NOT_RENEWED } from '../src/server/sessionSafeFetch';

vi.mock('../src/server/auth', () => ({ passwordReset: async () => ({ data: null, error: null }) }));

const named = (name: string, fields: Record<string, unknown> = {}) => Object.assign(new Error('x'), { name }, fields);
/** What postgrest-js answers when the fetch itself failed. */
const unreached = { message: 'TypeError: Network request failed', details: 'TypeError: Network request failed', hint: '', code: '' };

describe('an error\'s code (errorCode.ts)', () => {
  it('a PostgREST answer keeps its code; one that never reached the server is offline', () => {
    expect(errorCode({ message: 'permission denied for function x', details: null, hint: null, code: '42501' })).toBe('42501');
    expect(errorCode(unreached)).toBe('offline');
    // Rethrown with its code kept (RpcError), it says the same.
    expect(errorCode(new RpcError(unreached))).toBe('offline');
    expect(errorCode(new RpcError({ message: 'Could not find the function', code: 'PGRST202' }))).toBe('PGRST202');
  });

  it('an Edge Function\'s refusal is its reply\'s status; one never reached is offline', () => {
    expect(errorCode(named('FunctionsHttpError', { context: { status: 503 } }))).toBe('http503');
    expect(errorCode(named('FunctionsRelayError', { context: { status: 502 } }))).toBe('http502');
    expect(errorCode(named('FunctionsFetchError', { context: {} }))).toBe('offline');
  });

  it('Supabase Auth: its code, else its status, and no status at all is no connection', () => {
    expect(errorCode(named('AuthApiError', { status: 400, code: 'invalid_credentials' }))).toBe('invalid_credentials');
    expect(errorCode(named('AuthRetryableFetchError', { status: 503 }))).toBe('http503');
    expect(errorCode(named('AuthRetryableFetchError', { status: 0 }))).toBe('offline');
  });

  it('our own offline errors, and a request held back while the sign-in waits to renew', () => {
    expect(errorCode(new OfflineError('no network'))).toBe('offline');
    expect(errorCode(new TypeError('Network request failed: no answer in time'))).toBe('offline');
    expect(errorCode(new UnrenewedError(NOT_RENEWED))).toBe('unrenewed');
    expect(errorCode(new TypeError(NOT_RENEWED))).toBe('unrenewed');
    // Offline for the person, whichever it was.
    expect(failureOutcome(new TypeError(NOT_RENEWED), errorCode(new TypeError(NOT_RENEWED)))).toBe('offline');
  });

  it('a reply with no code of its own says its status; `unknown` alone says nothing more', () => {
    expect(errorCode(new ResetError('unknown', 'Bad gateway', 502))).toBe('http502');
    expect(errorCode(new ResetError('unknown', 'something'))).toBe('unknown');
    expect(errorCode(new ResetError('expired', 'That link has expired', 400))).toBe('expired');
    expect(errorCode(new ResetError('offline', 'Failed to send a request'))).toBe('offline');
  });

  it('a message never becomes a code', () => {
    expect(errorCode(new Error('someone@example.org typed this'))).toBeUndefined();
    expect(errorCode({ message: 'x', code: 'not a code!' })).toBeUndefined();
    expect(errorCode({ code: 'bad_body', status: 200 })).toBe('bad_body');
    expect(errorCode('Network request failed')).toBeUndefined();
    expect(errorCode(null)).toBeUndefined();
  });
});

describe('an error\'s class (errorName)', () => {
  it('names PostgREST\'s plain answer for what it is, and anything else by its class or type', () => {
    expect(errorName(unreached)).toBe('PostgrestError');
    expect(errorName({ message: 'x', code: '42501', details: null, hint: null })).toBe('PostgrestError');
    expect(errorName(new TypeError('x'))).toBe('TypeError');
    expect(errorName({ message: 'x' })).toBe('object');
    expect(errorName('x')).toBe('string');
  });
});
