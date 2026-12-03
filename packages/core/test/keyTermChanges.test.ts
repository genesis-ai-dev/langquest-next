import { describe, expect, it } from 'vitest';
import {
  changedKeyTerms, commands, emptyLanguageState, foldLanguage, keyMarkCounts, keyWordFlagOf, keyWordFlags, MAX_MARKED_PASSAGES, replacementsOf, usesWordBefore,
  validateEvent, wordsBefore,
  type AnyEvent, type EventSpec, type LanguageState
} from '../src';

// Key word changes and the versions they leave behind (keyTermChanges.ts,
// docs/decisions/2026-12-02-key-word-change-flags.md).

let n = 0;
const at = (minute: number) => `${String(1_700_000_000_000 + minute * 60_000).padStart(15, '0')}:00000:dev`;
const stamp = (spec: EventSpec, minute: number, actorId = 'lead'): AnyEvent =>
  ({ ...spec, orgId: 'org1', streamId: 'lang1', actorId, deviceId: 'dev', hlc: at(minute), id: spec.id || `e${++n}` }) as AnyEvent;
const fold = (events: AnyEvent[], s: LanguageState = emptyLanguageState()) => foldLanguage(events, s);

const T = 'kt-kog';
const OLD = 'rendering:c1';
const NEW = 'rendering:c2';

/** A key word with one word at minute 1. */
function withWord(): LanguageState {
  return fold(commands(emptyLanguageState()).defineKeyTerm({ commandId: 'c1', termId: T, term: 'kingdom of God', gloss: '', unitScope: [], rendering: 'rajya', note: 'first' }).map((s) => stamp(s, 1)));
}

/** The same with a second word at `minute`, said instead of the first or as well. */
function withSecond(minute: number, instead: boolean): LanguageState {
  const s = withWord();
  const specs = commands(s).adjustKeyTermRendering({
    commandId: 'c2', termId: T, rendering: 'shasan', note: 'rule, not a place', ...(instead ? { replacesWordId: OLD, unitIds: ['u1', 'u3', 'u1'] } : {})
  });
  return fold(specs.map((x) => stamp(x, minute)), s);
}

describe('a word said instead of another', () => {
  it('is saved with the new word only when the person says so, with each passage once', () => {
    expect(replacementsOf(withSecond(10, true), T).map((r) => [r.wordId, r.replacedWordId, r.unitIds])).toEqual([[NEW, OLD, ['u1', 'u3']]]);
    expect(replacementsOf(withSecond(10, false), T)).toEqual([]);
    expect(changedKeyTerms(withSecond(10, true))).toEqual([T]);
  });

  it('marks a version published before it in a passage it names, and not one published after', () => {
    const s = withSecond(10, true);
    expect(keyWordFlagOf(s, { unitId: 'u1', termId: T, takeId: 'take-old', versionHlc: at(5) })).toMatchObject({ wordId: NEW, replacedWordId: OLD, takeId: 'take-old' });
    expect(keyWordFlagOf(s, { unitId: 'u1', termId: T, takeId: 'take-new', versionHlc: at(20) })).toBeNull();
    expect(keyWordFlagOf(s, { unitId: 'u2', termId: T, takeId: 'take-old', versionHlc: at(5) })).toBeNull();
  });

  it('marks nothing when the new word is said as well', () => {
    expect(keyWordFlagOf(withSecond(10, false), { unitId: 'u1', termId: T, takeId: 'take-old', versionHlc: at(5) })).toBeNull();
  });

  it('names a passage only when its newest version may say the older word', () => {
    const s = withSecond(10, true);
    expect(usesWordBefore(s, { termId: T, replacedWordId: OLD })).toBe(true);
    expect(usesWordBefore(s, { termId: T, replacedWordId: OLD, mark: {} })).toBe(true);
    expect(usesWordBefore(s, { termId: T, replacedWordId: OLD, mark: { adjustmentId: 'adjustment:c1' } })).toBe(true);
    expect(usesWordBefore(s, { termId: T, replacedWordId: OLD, mark: { adjustmentId: 'adjustment:c7' } })).toBe(false);
    // c3 instead of c2 instead of c1: a version that said c1 says an older word too.
    expect([...wordsBefore(s, T, NEW)].sort()).toEqual(['c1', 'c2']);
    expect(usesWordBefore(s, { termId: T, replacedWordId: NEW, mark: { adjustmentId: 'adjustment:c1' } })).toBe(true);
    expect(usesWordBefore(s, { termId: T, replacedWordId: NEW, mark: { adjustmentId: 'adjustment:c2' } })).toBe(true);
  });

  it('is cleared by a keep, until a newer word is said instead', () => {
    let s = withSecond(10, true);
    s = fold(commands(s).keepKeyWordUse({ commandId: 'k1', takeId: 't', termId: T, wordId: NEW }).map((x) => stamp(x, 12, 't1')), s);
    expect(keyWordFlagOf(s, { unitId: 'u1', termId: T, takeId: 't', versionHlc: at(5) })).toBeNull();
    // Keeping twice adds nothing.
    expect(commands(s).keepKeyWordUse({ commandId: 'k2', takeId: 't', termId: T, wordId: NEW })).toEqual([]);
    s = fold(commands(s).adjustKeyTermRendering({ commandId: 'c3', termId: T, rendering: 'raj', note: 'shorter', replacesWordId: NEW, unitIds: ['u1'] }).map((x) => stamp(x, 30)), s);
    expect(keyWordFlagOf(s, { unitId: 'u1', termId: T, takeId: 't', versionHlc: at(5) })).toMatchObject({ wordId: 'rendering:c3', replacedWordId: NEW });
    // Keeping the newest answers the older change too.
    s = fold(commands(s).keepKeyWordUse({ commandId: 'k3', takeId: 't', termId: T, wordId: 'rendering:c3' }).map((x) => stamp(x, 31, 't1')), s);
    expect(keyWordFlagOf(s, { unitId: 'u1', termId: T, takeId: 't', versionHlc: at(5) })).toBeNull();
  });

  it('can be taken back', () => {
    let s = withSecond(10, true);
    s = fold([stamp(commands(s).replaceKeyWord({ commandId: 'off', termId: T, wordId: NEW, replacedWordId: OLD, replaced: false })[0]!, 11)], s);
    expect(replacementsOf(s, T)).toEqual([]);
    expect(commands(s).replaceKeyWord({ commandId: 'off2', termId: T, wordId: NEW, replacedWordId: OLD, replaced: false })).toEqual([]);
    expect(keyWordFlagOf(s, { unitId: 'u1', termId: T, takeId: 't', versionHlc: at(5) })).toBeNull();
  });

  it('lists every marked passage the changes name, with what a passage records after', () => {
    const s = withSecond(10, true);
    const latest: Record<string, { takeId: string; hlc: string }> = { u1: { takeId: 'a', hlc: at(5) }, u3: { takeId: 'c', hlc: at(2) } };
    const flags = keyWordFlags(s, { latest: (u) => latest[u] });
    expect(flags.map((f) => [f.unitId, f.takeId])).toEqual([['u1', 'a'], ['u3', 'c']]);
    expect(keyWordFlags(s, { latest: (u) => latest[u], only: new Set(['u3']) }).map((f) => f.unitId)).toEqual(['u3']);
    expect([...keyMarkCounts(flags)]).toEqual([['u1', 1], ['u3', 1]]);
    // Recording again: the newest version is after the change.
    latest['u1'] = { takeId: 'a2', hlc: at(20) };
    expect(keyWordFlags(s, { latest: (u) => latest[u] }).map((f) => f.unitId)).toEqual(['u3']);
  });

  it('names at most MAX_MARKED_PASSAGES passages', () => {
    const many = Array.from({ length: MAX_MARKED_PASSAGES + 5 }, (_, i) => `u${i}`);
    const [spec] = commands(withWord()).replaceKeyWord({ commandId: 'm', termId: T, wordId: NEW, replacedWordId: OLD, replaced: true, unitIds: many });
    expect((spec!.payload as { unitIds: string[] }).unitIds).toHaveLength(MAX_MARKED_PASSAGES);
    expect(validateEvent(stamp(spec!, 3))).toBeNull();
  });

  it('is checked at the door', () => {
    const ok = stamp({ id: 'x', type: 'v1.KeyTermWordReplaced', payload: { termId: T, wordId: NEW, replacedWordId: OLD, replaced: true, unitIds: ['u1'] } } as EventSpec, 1);
    expect(validateEvent(ok)).toBeNull();
    expect(validateEvent({ ...ok, payload: { termId: T, wordId: NEW, replacedWordId: NEW, replaced: true, unitIds: [] } } as AnyEvent)).not.toBeNull();
    expect(validateEvent({ ...ok, payload: { termId: T, wordId: NEW, replacedWordId: OLD, replaced: true } } as AnyEvent)).not.toBeNull();
    expect(validateEvent({ ...ok, payload: { termId: T, wordId: NEW, replacedWordId: OLD, replaced: true, unitIds: Array.from({ length: MAX_MARKED_PASSAGES + 1 }, (_, i) => `u${i}`) } } as AnyEvent)).not.toBeNull();
    expect(validateEvent({ ...ok, type: 'v1.KeyTermUseKept', payload: { takeId: 't', termId: T } } as AnyEvent)).not.toBeNull();
  });
});
