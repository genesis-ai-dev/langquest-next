// Key marks (docs/decisions/2026-12-02-key-word-change-flags.md,
// keyTerms/keyMarksModel.ts): which passages a word said instead of another
// marks when it is saved, the marks by passage and by key word, the two
// words a mark shows, and the word page's "Older word" rows.
import { describe, expect, it } from 'vitest';
import { commands, emptyLanguageState, foldLanguage, type AnyEvent, type EventSpec, type LanguageState } from '@langquest-next/core';
import { keyMarksByPassage, keyMarksByTerm, markWords, olderWordRows, passagesToMark, toAskAgain } from '../src/keyTerms/keyMarksModel';

let n = 0;
const at = (minute: number) => `${String(1_700_000_000_000 + minute * 60_000).padStart(15, '0')}:00000:dev`;
const stamp = (spec: EventSpec, minute: number): AnyEvent =>
  ({ ...spec, orgId: 'org1', streamId: 'lang1', actorId: 'lead', deviceId: 'dev', hlc: at(minute), id: spec.id || `e${++n}` }) as AnyEvent;
const T = 'kt-kog';

function language(): LanguageState {
  const s = foldLanguage(commands(emptyLanguageState()).defineKeyTerm({ commandId: 'c1', termId: T, term: 'kingdom of God', gloss: '', unitScope: [], rendering: 'rajya', note: 'first' })
    .map((x) => stamp(x, 1)), emptyLanguageState());
  // A second word said as well, at minute 2.
  return foldLanguage(commands(s).adjustKeyTermRendering({ commandId: 'c4', termId: T, rendering: 'raj', note: 'short' }).map((x) => stamp(x, 2)), s);
}

describe('the passages a word said instead of another marks', () => {
  const s = language();
  const latest: Record<string, { takeId: string; hlc: string }> = {
    u1: { takeId: 'v1', hlc: at(5) }, u2: { takeId: 'v2', hlc: at(5) }, u3: { takeId: 'v3', hlc: at(5) }, u4: { takeId: 'v4', hlc: at(5) }
  };
  const passages = ['u1', 'u2', 'u3', 'u4', 'u5'].map((unitId) => ({ unitId }));

  it('are the listed passages with a version, less those whose newest version marked another word', () => {
    const uses = [
      { takeId: 'v1', adjustmentId: 'adjustment:c1' }, // said the older word
      { takeId: 'v2', adjustmentId: 'adjustment:c4' }, // said the other word, as well
      { takeId: 'v3' } // marked it with no word
    ];
    expect(passagesToMark(s, { termId: T, replacedWordId: 'rendering:c1', passages, uses, latest: (u) => latest[u] })).toEqual(['u1', 'u3', 'u4']);
  });

  it('read back as key marks until a passage records again, by passage and by key word', () => {
    const unitIds = passagesToMark(s, { termId: T, replacedWordId: 'rendering:c1', passages, uses: [], latest: (u) => latest[u] });
    const after = foldLanguage(commands(s).adjustKeyTermRendering({ commandId: 'c2', termId: T, rendering: 'shasan', note: 'rule', replacesWordId: 'rendering:c1', unitIds })
      .map((x) => stamp(x, 10)), s);
    const now = { ...latest, u2: { takeId: 'v2b', hlc: at(20) } };
    const marks = keyMarksByPassage(after, (u) => now[u]);
    expect([...marks.keys()]).toEqual(['u1', 'u3', 'u4']);
    expect(marks.get('u1')).toMatchObject([{ termId: T, takeId: 'v1', wordId: 'rendering:c2', replacedWordId: 'rendering:c1' }]);
    expect([...keyMarksByTerm(marks)]).toEqual([[T, 3]]);
    expect(keyMarksByPassage(null, (u) => now[u]).size).toBe(0);
    // A language with no word said instead of another has none (fold changes the state it is given, so a new one).
    expect(keyMarksByPassage(language(), (u) => now[u]).size).toBe(0);
  });
});

describe('a key mark', () => {
  it('shows the word said before and the word said now, with why', () => {
    const words = [{ id: 'rendering:c2', rendering: 'shasan' }, { id: 'rendering:c1', rendering: 'rajya', voice: 'a'.repeat(64) }];
    const w = markWords({ wordId: 'rendering:c2', replacedWordId: 'rendering:c1' }, words, (id) => (id === 'rendering:c2' ? 'rule, not a place' : undefined));
    expect(w.before).toEqual({ id: 'rendering:c1', rendering: 'rajya', voice: 'a'.repeat(64) });
    expect(w.now).toEqual({ id: 'rendering:c2', rendering: 'shasan', note: 'rule, not a place' });
    // A word only said is found by the command it was made by.
    expect(markWords({ wordId: 'adjustment:c9', replacedWordId: 'rendering:c7' }, [{ id: 'adjustment:c9', rendering: '' }], () => undefined))
      .toEqual({ before: null, now: { id: 'adjustment:c9', rendering: '' } });
  });

  it('puts a row under "Older word" on the key word\'s page, and asks only about passages nobody was asked to record', () => {
    const marks = new Map([['u1', [{ termId: T }]], ['u2', [{ termId: 'kt-other' }]]]) as unknown as Parameters<typeof olderWordRows>[1];
    expect(olderWordRows([{ unitId: 'u1' }, { unitId: 'u2' }, { unitId: 'u3' }], marks, T)).toEqual([{ unitId: 'u1' }]);
    expect(toAskAgain([{ unitId: 'u1' }, { unitId: 'u3' }], (u) => u === 'u1')).toEqual(['u3']);
  });
});
