// Why: a draft is written a moment after each change, so a draft that could
// not be written reported a fault with a new id at every pause in typing, and
// a full phone (which says itself) was a fault too. Now a full phone is noted
// as `nospace`, and anything else is reported once per draft, then counted.
import { describe, expect, it, vi } from 'vitest';
import { draftWriteFailed, writeFailureCode } from '../src/drafts/draftFailure';

const reported: [string, string | undefined][] = [];
const noted: [string, string | undefined][] = [];
vi.mock('../src/diagnostics/report', () => ({
  reportError: (where: string, _e: unknown, _fatal?: boolean, code?: string) => { reported.push([where, code]); return 'E-TEST01'; },
  noteExpected: (where: string, _e: unknown, code?: string) => { noted.push([where, code]); }
}));

describe('a draft that could not be written', () => {
  it('is a full phone or a write that failed, by a fixed code', () => {
    expect(writeFailureCode(Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' }))).toBe('nospace');
    expect(writeFailureCode(new Error('write failed: ENOSPC (No space left on device)'))).toBe('nospace');
    expect(writeFailureCode(new Error('database is locked'))).toBe('write');
  });

  it('is reported once per draft, then only counted; a full phone is only counted', () => {
    reported.length = 0; noted.length = 0;
    const broken = new Error('database is locked');
    expect(draftWriteFailed('draft: write', 'draft:v1:note:a', broken)).toBe('E-TEST01');
    expect(draftWriteFailed('draft: write', 'draft:v1:note:a', broken)).toBeNull();
    expect(draftWriteFailed('draft: write', 'draft:v1:note:a', broken)).toBeNull();
    // Another draft is its own.
    expect(draftWriteFailed('draft: write', 'draft:v1:note:b', broken)).toBe('E-TEST01');
    expect(draftWriteFailed('draft: write', 'draft:v1:note:c', new Error('ENOSPC'))).toBeNull();
    expect(reported).toEqual([['draft: write', 'write'], ['draft: write', 'write']]);
    expect(noted).toEqual([['draft: write', 'write'], ['draft: write', 'write'], ['draft: write', 'nospace']]);
  });
});
