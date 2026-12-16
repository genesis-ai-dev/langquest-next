// What a reviewer's note on a part is on (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
import { describe, expect, it } from 'vitest';
import { firstVerse, noteOpen, partVerseChoices, pickedAnchor, pickedLabel, tapVerse, verseLabel, type PartChoices } from '../src/reviewing/noteOnModel';

const KEYS = ['15:11', '15:12', '15:20', '15:21', '16:1'];

function part(verses = partVerseChoices(KEYS, { s: 2, e: 3, kind: 'set' }), at?: string): PartChoices {
  return { takeId: 't', part: 'p3', partN: 3, verses, ...(at ? { at } : {}) };
}

describe('what a note on a part is on', () => {
  it('a hold on a part is on the whole part; its sheet offers only that part\'s verses', () => {
    const c = part();
    expect(c.verses).toEqual([{ key: '15:20', label: '20' }, { key: '15:21', label: '21' }]);
    expect(pickedAnchor(c, null)).toEqual({ kind: 'version', takeId: 't', part: 'p3' });
    expect(pickedLabel(c, null)).toBe('Part 3');
  });

  it('the player\'s Note keeps the moment in the part', () => {
    const c = part(undefined, '0:13');
    expect(pickedAnchor(c, null)).toEqual({ kind: 'version', takeId: 't', part: 'p3', at: '0:13' });
    expect(pickedAnchor(c, '15:21')).toEqual({ kind: 'version', takeId: 't', part: 'p3', at: '0:13', verse: '15:21' });
    expect(pickedLabel(c, '15:21')).toBe('Part 3 · 0:13 · Verse 21');
  });

  it('opens on the whole part, and on its verse when it holds only one', () => {
    expect(firstVerse(part())).toBeNull();
    const one = part(partVerseChoices(KEYS, { s: 2, e: 2, kind: 'set' }));
    expect(firstVerse(one)).toBe('15:20');
    expect(pickedAnchor(one, firstVerse(one))).toEqual({ kind: 'version', takeId: 't', part: 'p3', verse: '15:20' });
  });

  it('a verse narrows the part, a second tap or "Whole part" goes back to the whole part', () => {
    let picked = tapVerse(null, '15:21');
    expect(picked).toBe('15:21');
    expect(tapVerse(picked, '15:20')).toBe('15:20');
    picked = tapVerse(picked, '15:21');
    expect(picked).toBeNull();
    expect(tapVerse('15:20', null)).toBeNull();
  });

  it('a verse the part does not hold is the whole part', () => {
    expect(pickedAnchor(part(), '15:11')).toEqual({ kind: 'version', takeId: 't', part: 'p3' });
    expect(pickedLabel(part(), '15:11')).toBe('Part 3');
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
