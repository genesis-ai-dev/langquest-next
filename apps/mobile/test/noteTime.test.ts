// A note's time is stored with the digits 0 to 9 and shown in the digits of the language showing (LAN-705).
import type { LanguageState, NoteAnchor, PassageNote, PassageState } from '@langquest-next/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../src/shell/ctx';
import { addCatalog, showLanguage } from '../src/i18n';
import { formatStoredClock } from '../src/i18n/format';
import { noteLabel } from '../src/helps/referenceText';
import { anchorLabel } from '../src/passage/recordTextModel';
import { noteAnchorText } from '../src/reviewing/capture';
import { pickedAnchor, pickedLabel } from '../src/reviewing/noteOnModel';
import type { StudyGuide } from '../src/study/guides';

const look = { term: () => undefined, versionN: () => undefined, partN: () => 2 };
const onPart: NoteAnchor = { kind: 'version', takeId: 't', part: 'c2', at: '0:04' };
const onVerse: NoteAnchor = { kind: 'verse', verse: '3:16', at: '1:05' };
const onStudy: NoteAnchor = { kind: 'study', guideId: 'g', stepId: 's', at: '12:30' };

describe('a note\'s time in Bangla', () => {
  beforeEach(() => {
    addCatalog('bn', JSON.parse(readFileSync(join(import.meta.dirname, '../src/i18n/bn.json'), 'utf8')) as Parameters<typeof addCatalog>[1]);
    showLanguage('bn');
  });
  afterEach(() => { showLanguage('en'); });

  it('reads in Bangla digits where a check shows the note', () => {
    expect(noteAnchorText(onPart, look)).toContain(' · ০:০৪');
    expect(noteAnchorText(onVerse, look)).toContain(' · ১:০৫');
  });

  it('reads in Bangla digits on the sheet that writes the note, which keeps the stored time', () => {
    const c = { takeId: 't', part: 'c2', partN: 2, at: '0:13', verses: [] };
    expect(pickedLabel(c, null)).toContain(' · ০:১৩');
    expect(pickedAnchor(c, null)).toEqual({ kind: 'version', takeId: 't', part: 'c2', at: '0:13' });
  });

  it('reads in Bangla digits on the passage\'s record and in its notes', () => {
    const guide = { id: 'g', steps: [{ id: 's', title: 'Step' }] } as unknown as StudyGuide;
    const o = { state: {} as LanguageState, p: { versions: [] } as unknown as PassageState, guide };
    expect(anchorLabel({ anchor: onVerse }, o)).toContain(' · ১:০৫');
    expect(anchorLabel({ anchor: onStudy }, o)).toContain('১২:৩০');
    const ctx = { name: () => 'N', language: { state: { notes: {}, takes: { t: { cardHashes: ['c1', 'c2'] } } } } } as unknown as Ctx;
    expect(noteLabel(ctx, { anchor: onPart, by: 'p', text: 'x' } as PassageNote)).toContain(' · ০:০৪');
  });

  it('shows what is not a time as stored', () => {
    expect(formatStoredClock('soon')).toBe('soon');
  });
});
