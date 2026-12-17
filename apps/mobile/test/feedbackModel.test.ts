// Feedback at the bottom of Listen and Decide (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
import type { NoteAnchor } from '@langquest-next/core';
import { describe, expect, it } from 'vitest';
import { feedbackGroupOf, feedbackGroups, itemLabel, rowCounts, rowKeyOf } from '../src/reviewing/feedbackModel';
import type { AnchorLook } from '../src/reviewing/capture';

const look: AnchorLook = {
  term: (id) => (id === 'k1' ? 'compassion' : undefined),
  versionN: () => 2,
  partN: (_t, hash) => (hash === 'p3' ? 3 : undefined),
  help: (key) => (key === 'material:m' ? 'What to listen for' : undefined),
  author: () => 'Tom',
  verse: (key) => key.split(':')[1],
  step: (_g, s) => (s === 's1' ? 'Hear and Heart' : undefined)
};
const note = (id: string, anchor: NoteAnchor) => ({ id, anchor });
const PART: NoteAnchor = { kind: 'version', takeId: 't', part: 'p3', verse: '15:20' };
const TERM: NoteAnchor = { kind: 'term', termId: 'k1' };
const STEP: NoteAnchor = { kind: 'study', guideId: 'g', stepId: 's1' };
const CHANGE: NoteAnchor = { kind: 'version', takeId: 't', role: 'change' };
const HELP: NoteAnchor = { kind: 'passage', help: 'material:m' };

describe('Feedback', () => {
  it('groups notes by what they are on, in the order of Listen, leaving out empty groups', () => {
    const notes = [note('a', TERM), note('b', PART), note('c', { kind: 'passage' }), note('d', STEP), note('e', CHANGE), note('f', HELP),
      note('g', { ...TERM, replyTo: 'n1' }), note('h', { kind: 'version', takeId: 't', part: 'p4' }), note('i', { kind: 'verse', verse: '15:11' })];
    expect(feedbackGroups(notes).map((g) => [g.group, g.notes.map((n) => n.id).join('')])).toEqual([
      ['recording', 'bh'], ['terms', 'a'], ['study', 'd'], ['change', 'e'], ['helps', 'f'], ['passage', 'ci'], ['replies', 'g']
    ]);
    expect(feedbackGroups([])).toEqual([]);
    expect(feedbackGroupOf({ kind: 'version', takeId: 't' })).toBe('recording');
  });

  it('says what each note is on without saying its group again', () => {
    expect(itemLabel(PART, look)).toBe('Part 3 · Verse 20');
    expect(itemLabel(TERM, look)).toBe('compassion');
    expect(itemLabel(STEP, look)).toBe('Hear and Heart');
    expect(itemLabel(HELP, look)).toBe('What to listen for');
    expect(itemLabel(CHANGE, look)).toBe('Version 2');
    expect(itemLabel({ kind: 'passage' }, look)).toBe('Whole passage');
    expect(itemLabel({ ...TERM, replyTo: 'n1' }, look)).toBe('Reply to Tom');
    expect(itemLabel({ kind: 'term', termId: 'gone' }, look)).toBe('term');
  });

  it('counts the notes on each row of Listen, for the version under review only', () => {
    const counts = rowCounts([note('a', PART), note('b', { kind: 'version', takeId: 't', part: 'p3', at: '0:04' }), note('c', TERM), note('d', STEP),
      note('e', CHANGE), note('f', HELP), note('g', { kind: 'version', takeId: 'older', part: 'p3' }), note('h', { ...TERM, replyTo: 'n1' })], 't');
    expect(Object.fromEntries(counts)).toEqual({ 'part:p3': 2, 'term:k1': 1, 'study:g:s1': 1, change: 1, 'help:material:m': 1 });
    expect(rowKeyOf({ kind: 'verse', verse: '15:11' }, 't')).toBeNull();
    expect(rowKeyOf({ kind: 'version', takeId: 'older', role: 'change' }, 't')).toBeNull();
  });
});
