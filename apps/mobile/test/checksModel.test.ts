import type { KindDef } from '@langquest-next/core';
import { addRow, groupOf, moveRow, newBackTranslation, removeRow, rowNumbers, rowsOf, sameTimeOf, setCheckpoint, setSameTime, setTogether, stepsOf } from '../src/checks/model';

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
 * Another back translation (docs/decisions/2026-12-04-back-translation-in-stages.md): Kabwa to Swahili,
 * then Swahili to English, each with a check of its own. Why: the new step must be made from the last
 * back translation, never from itself, and its ids must not take an id a kind already has.
 */
describe('another back translation', () => {
  const kind = (id: string, produces?: KindDef['produces']): KindDef => ({ id, name: id, description: '', usualReviewer: '', ...(produces ? { produces } : {}) });
  const names = (into: string) => ({ step: `Back translation into ${into}`, check: `${into} check`, what: 'back translation', action: 'Back-translate it' });
  const known = [kind('peer'), kind('bt', { what: 'back translation', into: 'Swahili', action: 'Back-translate it', checkedBy: 'consultant' }), kind('consultant')];

  it('is made from the last back translation in the list, and goes right after its step with a check of its own', () => {
    const rows = rowsOf(STANDARD);
    const out = newBackTranslation({ into: 'English', kinds: known, rows, names: names('English') });
    expect(out.kinds.map((k) => k.id)).toEqual(['bt_english', 'bt_english_check']);
    expect(out.kinds[0]!.produces).toEqual({ what: 'back translation', into: 'English', action: 'Back-translate it', checkedBy: 'bt_english_check', from: 'bt' });
    expect(out.kinds[1]!.produces).toBeUndefined();
    // Before the consultant check, which must pass, so nothing waits behind it.
    expect(out.rows.map((r) => [r.kindId, r.together, r.checkpoint])).toEqual([
      ['peer', false, false], ['bt', true, false], ['bt_english', false, false], ['bt_english_check', false, false],
      ['community', false, false], ['consultant', false, true], ['final', false, false]
    ]);
    expect(kinds(stepsOf(out.rows))).toEqual([['peer', 'bt'], ['bt_english'], ['bt_english_check'], ['community'], ['consultant'], ['final']]);
  });

  it('a third one is made from the second, after the check of the second', () => {
    const first = newBackTranslation({ into: 'English', kinds: known, rows: rowsOf(STANDARD), names: names('English') });
    const out = newBackTranslation({ into: 'French', kinds: [...known, ...first.kinds], rows: first.rows, names: names('French') });
    expect(out.kinds[0]!.produces?.from).toBe('bt_english');
    expect(out.rows.map((r) => r.kindId).slice(2, 7)).toEqual(['bt_english', 'bt_english_check', 'bt_french', 'bt_french_check', 'community']);
  });

  it('is made from the version, at the end, when nothing in the list makes content', () => {
    const out = newBackTranslation({ into: 'Swahili', kinds: [kind('peer')], rows: [{ kindId: 'peer', together: false, checkpoint: false }], names: names('Swahili') });
    expect(out.kinds[0]!.produces?.from).toBeUndefined();
    expect(out.rows.map((r) => r.kindId)).toEqual(['peer', 'bt_swahili', 'bt_swahili_check']);
  });

  it('takes new ids beside every kind there is', () => {
    const out = newBackTranslation({ into: 'English', kinds: [...known, kind('bt_english'), kind('bt_english_2_check')], rows: rowsOf(STANDARD), names: names('English') });
    expect(out.kinds.map((k) => k.id)).toEqual(['bt_english_2', 'bt_english_2_check_2']);
  });
});
