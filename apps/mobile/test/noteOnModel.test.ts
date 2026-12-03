// What a reviewer's note at a moment can be on (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
import { describe, expect, it } from 'vitest';
import { firstPick, noteOnChoices, noteOpen, partVerseChoices, pickedAnchor, pickedLabel, tapChoice, verseLabel } from '../src/reviewing/noteOnModel';

const KEYS = ['15:11', '15:12', '15:20', '15:21', '16:1'];

function choices(verses = partVerseChoices(KEYS, { s: 2, e: 3, kind: 'set' })) {
  return noteOnChoices({
    moment: { takeId: 't', part: 'p3', at: '0:13', partN: 3 },
    verses,
    terms: [{ termId: 'k1', term: 'compassion' }],
    study: [{ guideId: 'g', stepId: 's1', title: 'Step 1' }],
    helps: [{ help: 'material:m', name: 'What to listen for' }]
  });
}

describe('what a note at a moment is on', () => {
  it('offers the part that played with its verses, then the key words, study steps, helps and the whole passage', () => {
    const c = choices();
    expect(c.part.label).toBe('Part 3 · 0:13');
    expect(c.part.anchor).toEqual({ kind: 'version', takeId: 't', part: 'p3', at: '0:13' });
    expect(c.part.verses).toEqual([{ key: '15:20', label: '20' }, { key: '15:21', label: '21' }]);
    expect(c.others.map((o) => [o.kind, o.label])).toEqual([
      ['term', 'compassion'], ['study', 'Step 1'], ['help', 'What to listen for'], ['passage', 'Whole passage']
    ]);
  });

  it('opens on the part, and on its verse when it holds only one', () => {
    expect(firstPick(choices())).toEqual({ key: 'part', verse: null });
    const one = choices(partVerseChoices(KEYS, { s: 2, e: 2, kind: 'set' }));
    expect(firstPick(one)).toEqual({ key: 'part', verse: '15:20' });
    expect(pickedAnchor(one, firstPick(one))).toEqual({ kind: 'version', takeId: 't', part: 'p3', at: '0:13', verse: '15:20' });
  });

  it('a verse narrows the part, a second tap leaves the whole part, and another chip moves the note there', () => {
    const c = choices();
    let pick = tapChoice(firstPick(c), 'part', '15:21');
    expect(pickedAnchor(c, pick)).toEqual({ kind: 'version', takeId: 't', part: 'p3', at: '0:13', verse: '15:21' });
    expect(pickedLabel(c, pick)).toBe('Part 3 · 0:13 · Verse 21');
    pick = tapChoice(pick, 'part', '15:21');
    expect(pick).toEqual({ key: 'part', verse: null });
    expect(pickedLabel(c, pick)).toBe('Part 3 · 0:13');
    pick = tapChoice(pick, 'term:k1');
    expect(pickedAnchor(c, pick)).toEqual({ kind: 'term', termId: 'k1' });
    expect(pickedLabel(c, pick)).toBe('Key word · compassion');
    expect(pickedAnchor(c, tapChoice(pick, 'study:g:s1'))).toEqual({ kind: 'study', guideId: 'g', stepId: 's1' });
    expect(pickedLabel(c, tapChoice(pick, 'study:g:s1'))).toBe('Study · Step 1');
    expect(pickedAnchor(c, tapChoice(pick, 'help:material:m'))).toEqual({ kind: 'passage', help: 'material:m' });
    expect(pickedLabel(c, tapChoice(pick, 'help:material:m'))).toBe('“What to listen for”');
    expect(pickedAnchor(c, tapChoice(pick, 'passage'))).toEqual({ kind: 'passage' });
    // A verse tapped while a key word is picked picks the part and that verse.
    expect(tapChoice(pick, 'part', '15:20')).toEqual({ key: 'part', verse: '15:20' });
  });

  it('a pick no longer offered falls back to the part', () => {
    const c = choices();
    expect(pickedAnchor(c, { key: 'term:gone', verse: null })).toEqual(c.part.anchor);
    expect(pickedAnchor(c, { key: 'part', verse: '15:11' })).toEqual(c.part.anchor);
    expect(pickedLabel(c, { key: 'term:gone', verse: null })).toBe('Part 3 · 0:13');
  });

  it('names verses as the passage counts them, and a part with no verses has none', () => {
    expect(partVerseChoices(KEYS, { s: 3, e: 4, kind: 'set' })).toEqual([{ key: '15:21', label: '21' }, { key: '16:1', label: '16:1' }]);
    expect(partVerseChoices(KEYS, null)).toEqual([]);
    expect(partVerseChoices(KEYS, { s: 4, e: 9, kind: 'set' })).toEqual([]);
    expect(verseLabel(KEYS, '15:12')).toBe('12');
    expect(verseLabel(KEYS, '17:1')).toBeUndefined();
  });

  it('a sent note opens the part, the key word or the study step it is on', () => {
    expect(noteOpen({ kind: 'version', takeId: 't', part: 'p3', at: '0:13', verse: '15:20' })).toEqual({ kind: 'part', takeId: 't', part: 'p3' });
    expect(noteOpen({ kind: 'term', termId: 'k1' })).toEqual({ kind: 'term', termId: 'k1' });
    expect(noteOpen({ kind: 'study', guideId: 'g', stepId: 's1' })).toEqual({ kind: 'study', guideId: 'g', stepId: 's1' });
    expect(noteOpen({ kind: 'passage' })).toBeNull();
    expect(noteOpen({ kind: 'version', takeId: 't' })).toBeNull();
    // A reply opens nothing: it answers a note.
    expect(noteOpen({ kind: 'term', termId: 'k1', replyTo: 'n1' })).toBeNull();
  });
});
