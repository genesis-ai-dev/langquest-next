import { describe, expect, it } from 'vitest';
import { MERGE_CHECK_LOGIC } from '../src/pageMergeChecks';

/**
 * The line "After the merge" on a card (docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md):
 * "proven" only beside its proof, "maybe" with when Claude looks again, and the check that found something before
 * a "not fixed by this merge".
 */
const logic = new Function(`${MERGE_CHECK_LOGIC}; return { mergeCheckOf, mergeCheckSaid };`)() as {
  mergeCheckOf: (checks: unknown) => Record<string, unknown> | null;
  mergeCheckSaid: (c: unknown, now: number) => { label: string; lead: string; rest: string; tone: string } | null;
};
const NOW = Date.parse('2026-12-16T00:00:00Z');
const check = (finding: string | null, over: Record<string, unknown> = {}) => ({ pr: 674, finding, proof: 'Proof words.', missing: 'Missing words.', foundPr: null, checkAt: '2026-12-17T16:00:00Z', ...over });

describe('the check a card shows', () => {
  it('is the newest that found something; a "not" only when nothing else is there; never a closed one', () => {
    expect(logic.mergeCheckOf([check('not', { pr: 700 }), check('wait')])).toMatchObject({ finding: 'wait' });
    expect(logic.mergeCheckOf([check('not', { pr: 700 }), check(null)])).toMatchObject({ finding: null });
    expect(logic.mergeCheckOf([check('not')])).toMatchObject({ finding: 'not' });
    expect(logic.mergeCheckOf([check('closed')])).toBeNull();
    expect(logic.mergeCheckOf(undefined)).toBeNull();
  });
});

describe('the words', () => {
  it('say proven only beside the proof, and name the pull request', () => {
    expect(logic.mergeCheckSaid(check('fixed'), NOW)).toEqual({ label: 'After the merge', tone: 'good', lead: 'Fixed by pull request 674. Proven:', rest: 'Proof words.' });
    expect(logic.mergeCheckSaid(check('fixed', { pr: null, foundPr: 900 }), NOW)!.lead).toBe('Fixed by pull request 900. Proven:');
    for (const f of [null, 'wait', 'not', 'unproven']) expect(logic.mergeCheckSaid(check(f), NOW)!.lead, String(f)).not.toMatch(/Proven/);
  });

  it('say when Claude looks again, and what is missing', () => {
    const w = logic.mergeCheckSaid(check('wait'), NOW)!;
    expect(w.lead).toMatch(/^Maybe fixed by pull request 674\. Not proven yet: Claude checks again at about /);
    expect(w.rest).toBe('Missing: Missing words.');
    expect(logic.mergeCheckSaid(check('unproven'), NOW)!.lead).toBe('Maybe fixed by pull request 674, not proven after 3 checks. A developer must look.');
  });

  it('answer "is it still a problem?" with no merge', () => {
    expect(logic.mergeCheckSaid(check(null, { pr: null }), NOW)!.lead).toBe('Claude checks whether this is still a problem.');
    expect(logic.mergeCheckSaid(check('still', { pr: null }), NOW)).toMatchObject({ label: 'Checked again', lead: 'Still a problem. Proven:' });
    expect(logic.mergeCheckSaid(check('gone', { pr: null }), NOW)!.rest).toMatch(/close it if you agree/);
    expect(logic.mergeCheckSaid(check('still'), NOW)!.lead).toBe('Pull request 674 did not fix this. Still a problem:');
  });
});
