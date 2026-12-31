import type { NoteAnchor, PassageNote } from '@langquest-next/core';
import { placeNotes, sectionAnchor, sectionDraftAt } from '../src/study/sectionNotesModel';
import { studySections } from '../src/study/text';

const on = (md: string, id: string): NoteAnchor => ({ kind: 'study', guideId: 'g', stepId: 's1', ...sectionAnchor(studySections(md), id) });
const note = (id: string, anchor: NoteAnchor) => ({ id, anchor }) as PassageNote;
/** The words each note stands under once the step reads `md`. */
function under(md: string, ...notes: PassageNote[]): Record<string, string | null> {
  const sections = studySections(md);
  const placed = placeNotes(sections, notes);
  const out: Record<string, string | null> = {};
  for (const s of sections) for (const n of placed.bySection[s.id] ?? []) out[n.id] = s.text;
  for (const g of placed.gone) out[g.note.id] = null;
  return out;
}

const BEFORE = 'A man had two sons.\n\n1. What did the son ask for?\n2. What did the father do?';

describe('a note on a part of a study step', () => {
  const ask = note('ask', on(BEFORE, 's1'));
  const did = note('did', on(BEFORE, 's2'));

  it('stays with its question when a paragraph is added, moved or taken out', () => {
    const kept = { ask: 'What did the son ask for?', did: 'What did the father do?' };
    expect(under(BEFORE, ask, did)).toEqual(kept);
    expect(under(`Listen again.\n\n${BEFORE}`, ask, did)).toEqual(kept);
    expect(under('1. What did the father do?\n2. What did the son ask for?', ask, did)).toEqual(kept);
  });

  it('is not put under another question when its own is gone, and says what it was on', () => {
    const now = 'A man had two sons.\n\n1. Who is in the story?\n2. What did the father do?';
    expect(under(now, ask, did)).toEqual({ ask: null, did: 'What did the father do?' });
    expect(placeNotes(studySections(now), [ask]).gone).toEqual([{ note: ask, was: 'What did the son ask for?' }]);
  });

  it('knows its part when only marks, capitals, bold or a link changed, but not when a number did', () => {
    expect(under('What did the **father** do', did)).toEqual({ did: 'What did the **father** do' });
    expect(under('Who is in scene 2?', note('n', on('Who is in scene 1?', 's0')))).toEqual({ n: null });
  });

  it('tells apart two parts with the same words by the part before each', () => {
    const md = 'The son left.\n\n> Stop here.\n\nThe son came home.\n\n> Stop here.';
    const first = note('first', on(md, 's1'));
    const second = note('second', on(md, 's3'));
    const now = studySections(`One.\n\nTwo.\n\n${md}`);
    const placed = placeNotes(now, [first, second]);
    expect(placed.bySection).toEqual({ s3: [first], s5: [second] });
  });

  it('keeps the place too, for an app from before the words', () => {
    expect(on(BEFORE, 's1')).toEqual({ kind: 'study', guideId: 'g', stepId: 's1', sectionId: 's1', sectionText: 'What did the son ask for?' });
  });

  it('reads a note from before the words by its place, and loses none', () => {
    const old = (sectionId: string) => note(sectionId, { kind: 'study', guideId: 'g', stepId: 's1', sectionId });
    expect(under(BEFORE, old('s1'), old('s9'))).toEqual({ s1: 'What did the son ask for?', s9: null });
  });

  it('leaves out notes on the whole step and on a moment', () => {
    const placed = placeNotes(studySections(BEFORE), [note('a', { kind: 'study', guideId: 'g', stepId: 's1' }), note('b', { kind: 'study', guideId: 'g', stepId: 's1', at: '0:12' })]);
    expect(placed).toEqual({ bySection: {}, gone: [] });
  });

  it('keeps at most 300 characters and never half of one', () => {
    const { sectionText } = sectionAnchor(studySections('😀'.repeat(400)), 's0');
    expect([...sectionText!]).toHaveLength(300);
    expect(sectionText!.isWellFormed()).toBe(true);
  });

  it('keeps a draft with its question', () => {
    const at = (md: string, id: string) => sectionDraftAt(sectionAnchor(studySections(md), id));
    expect(at(`Listen again.\n\n${BEFORE}`, 's2')).toBe(at(BEFORE, 's1'));
    expect(at(BEFORE, 's1')).not.toBe(at(BEFORE, 's2'));
  });
});
