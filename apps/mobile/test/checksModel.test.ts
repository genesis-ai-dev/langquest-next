import type { KindDef } from '@langquest-next/core';
import { addRow, checkedBy, groupOf, moveRow, newMaker, nextChecker, removeRow, rowNumbers, rowsOf, sameTimeOf, setCheckpoint, setSameTime, setTogether, stepsOf } from '../src/checks/model';

/** A language's checks as one list, and back to flow steps (decisions.md 91). */
const STANDARD = [
  { id: 'f/s1', kindIds: ['peer', 'bt'], checkpoint: false },
  { id: 'f/s2', kindIds: ['community'], checkpoint: false },
  { id: 'f/s3', kindIds: ['consultant'], checkpoint: true },
  { id: 'f/s4', kindIds: ['final'], checkpoint: false }
];
const kinds = (steps: { kindIds: string[] }[]) => steps.map((s) => s.kindIds);

describe('the checks list', () => {
  it('is a row per check, the second of a step marked together, and goes back to the same steps', () => {
    const rows = rowsOf(STANDARD);
    expect(rows.map((r) => [r.kindId, r.together, r.checkpoint])).toEqual([
      ['peer', false, false], ['bt', true, false], ['community', false, false], ['consultant', false, true], ['final', false, false]
    ]);
    expect(rowNumbers(rows)).toEqual([1, 1, 2, 3, 4]);
    expect(stepsOf(rows)).toEqual(STANDARD.map((s) => ({ stepId: s.id, kindIds: s.kindIds, checkpoint: s.checkpoint })));
    expect(groupOf(rows, 1)).toEqual([0, 1]);
  });

  it('moving a check makes it a step of its own, and the one left behind keeps the step', () => {
    const rows = moveRow(rowsOf(STANDARD), 0, 2);
    expect(kinds(stepsOf(rows))).toEqual([['bt'], ['community'], ['peer'], ['consultant'], ['final']]);
    expect(stepsOf(rows)[0]!.stepId).toBe('f/s1');
    expect(stepsOf(rows)[2]!.stepId).toBeUndefined();
    // A check alone in its step keeps its id wherever it goes.
    const moved = moveRow(rowsOf(STANDARD), 2, 0);
    expect(stepsOf(moved).map((s) => [s.kindIds, s.stepId])).toEqual([[['community'], 'f/s2'], [['peer', 'bt'], 'f/s1'], [['consultant'], 'f/s3'], [['final'], 'f/s4']]);
  });

  it('dropping a check inside a step splits that step', () => {
    const rows = rowsOf(STANDARD);
    const out = moveRow(rows, 2, 1);
    expect(kinds(stepsOf(out))).toEqual([['peer'], ['community'], ['bt'], ['consultant'], ['final']]);
  });

  it('a check can join the one above, or stand alone again, and must-pass is the whole step', () => {
    let rows = rowsOf(STANDARD);
    rows = setTogether(rows, 2, true);
    expect(kinds(stepsOf(rows))).toEqual([['peer', 'bt', 'community'], ['consultant'], ['final']]);
    rows = setTogether(rows, 1, false);
    expect(kinds(stepsOf(rows))).toEqual([['peer'], ['bt', 'community'], ['consultant'], ['final']]);
    rows = setCheckpoint(rows, 2, true);
    expect(stepsOf(rows).map((s) => s.checkpoint)).toEqual([false, true, true, false]);
    // Joining a must-pass step takes its lock.
    rows = setTogether(rowsOf(STANDARD), 4, true);
    expect(stepsOf(rows).at(-1)).toMatchObject({ kindIds: ['consultant', 'final'], checkpoint: true });
    expect(setTogether(rowsOf(STANDARD), 0, true)).toEqual(rowsOf(STANDARD));
  });

  it('removing the first check of a step leaves the other leading it, and a new check goes last', () => {
    const rows = removeRow(rowsOf(STANDARD), 0);
    expect(stepsOf(rows)[0]).toEqual({ stepId: 'f/s1', kindIds: ['bt'], checkpoint: false });
    expect(kinds(stepsOf(addRow(rows, 'retell'))).at(-1)).toEqual(['retell']);
  });
});

describe('checks at the same time', () => {
  const rows = rowsOf(STANDARD);
  const ids = (steps: { kindIds: string[] }[]) => steps.map((s) => s.kindIds);

  it('names the checks a check happens with', () => {
    expect(sameTimeOf(rows, 0)).toEqual(['bt']);
    expect(sameTimeOf(rows, 2)).toEqual([]);
  });

  it('brings any chosen checks into its step, wherever they were', () => {
    const next = setSameTime(rows, 2, ['final']);
    expect(ids(stepsOf(next))).toEqual([['peer', 'bt'], ['community', 'final'], ['consultant']]);
    expect(stepsOf(next)[1]!.stepId).toBe('f/s2');
  });

  it('lets go of checks no longer chosen, which follow on their own', () => {
    expect(ids(stepsOf(setSameTime(rows, 0, [])))).toEqual([['peer'], ['bt'], ['community'], ['consultant'], ['final']]);
    expect(ids(stepsOf(setSameTime(rows, 1, ['community'])))).toEqual([['peer'], ['bt', 'community'], ['consultant'], ['final']]);
  });

  it('takes a check out of the step it was in', () => {
    expect(ids(stepsOf(setSameTime(rows, 3, ['bt'])))).toEqual([['peer'], ['community'], ['bt', 'consultant'], ['final']]);
  });
});


/**
 * A step either checks or makes something (docs/decisions/2026-12-04-back-translation-in-stages.md): Kabwa to
 * Swahili, then Swahili to English, each with a check of its own. Why: a new step that makes something must be
 * made from the last one that does, never from itself, its ids must not take an id a kind already has, and a
 * step that makes something always keeps a check.
 */
describe('a step that makes something', () => {
  const kind = (id: string, produces?: KindDef['produces']): KindDef => ({ id, name: id, description: '', usualReviewer: '', ...(produces ? { produces } : {}) });
  const names = (name: string) => ({ check: (from: string | undefined) => `${name} check, from ${from ?? 'the version'}`, action: 'Record it' });
  const known = [kind('peer'), kind('bt', { what: 'back translation', into: 'Swahili', action: 'Back-translate it', checkedBy: 'consultant' }), kind('community'), kind('consultant'), kind('final')];

  it('is made from the last step that makes something, and goes right after its step with a check of its own', () => {
    const rows = rowsOf(STANDARD);
    const out = newMaker({ name: 'English back translation', into: 'English', kinds: known, rows, names: names('English back translation') });
    expect(out.id).toBe('english_back_translation');
    expect(out.kinds.map((k) => k.id)).toEqual(['english_back_translation', 'english_back_translation_check']);
    expect(out.kinds[0]!.produces).toEqual({ what: 'English back translation', into: 'English', action: 'Record it', checkedBy: 'english_back_translation_check', from: 'bt' });
    expect(out.kinds[1]!.produces).toBeUndefined();
    // Its check is named from what it is made from.
    expect(out.kinds[1]!.name).toBe('English back translation check, from bt');
    // Before the consultant check, which must pass, so nothing waits behind it.
    expect(out.rows.map((r) => [r.kindId, r.together, r.checkpoint])).toEqual([
      ['peer', false, false], ['bt', true, false], ['english_back_translation', false, false], ['english_back_translation_check', false, false],
      ['community', false, false], ['consultant', false, true], ['final', false, false]
    ]);
    expect(kinds(stepsOf(out.rows))).toEqual([['peer', 'bt'], ['english_back_translation'], ['english_back_translation_check'], ['community'], ['consultant'], ['final']]);
  });

  it('a third one is made from the second, after the check of the second', () => {
    const first = newMaker({ name: 'English', into: 'English', kinds: known, rows: rowsOf(STANDARD), names: names('English') });
    const out = newMaker({ name: 'French', into: 'French', kinds: [...known, ...first.kinds], rows: first.rows, names: names('French') });
    expect(out.kinds[0]!.produces?.from).toBe('english');
    expect(out.rows.map((r) => r.kindId).slice(2, 7)).toEqual(['english', 'english_check', 'french', 'french_check', 'community']);
  });

  it('is made from the version, at the end, when nothing in the list makes something', () => {
    const out = newMaker({ name: 'Swahili', into: 'Swahili', kinds: [kind('peer')], rows: [{ kindId: 'peer', together: false, checkpoint: false }], names: names('Swahili') });
    expect(out.kinds[0]!.produces?.from).toBeUndefined();
    expect(out.kinds[1]!.name).toBe('Swahili check, from the version');
    expect(out.rows.map((r) => r.kindId)).toEqual(['peer', 'swahili', 'swahili_check']);
  });

  it('takes new ids beside every kind there is', () => {
    const out = newMaker({ name: 'English', into: 'English', kinds: [...known, kind('english'), kind('english_2_check')], rows: rowsOf(STANDARD), names: names('English') });
    expect(out.kinds.map((k) => k.id)).toEqual(['english_2', 'english_2_check_2']);
  });

  it('is heard by its check: what that check checks beside the version', () => {
    expect(checkedBy(known, 'consultant').map((k) => k.id)).toEqual(['bt']);
    expect(checkedBy(known, 'community')).toEqual([]);
  });

  it('a check that stops hearing it gives it to the next check after it that hears nothing else', () => {
    const rows = rowsOf(STANDARD);
    // bt is in step 1; community comes next and hears nothing else.
    expect(nextChecker(known, rows, 'bt', 'consultant')).toBe('community');
    const busy = known.map((k) => (k.id === 'community' ? kind('community') : k));
    const withOther = [...busy, kind('other', { what: 'x', into: 'French', action: 'Record it', checkedBy: 'community' })];
    expect(nextChecker(withOther, rows, 'bt', 'consultant')).toBe('final');
    // None after it: the caller adds a check of its own.
    expect(nextChecker(known, [{ kindId: 'peer', together: false, checkpoint: false }, { kindId: 'bt', together: false, checkpoint: false }], 'bt', 'consultant')).toBeUndefined();
  });
});
