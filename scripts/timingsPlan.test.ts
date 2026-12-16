import { describe, expect, it } from 'vitest';
import { NT_BOOKS, OT_GROUPS, planJobs } from './timingsPlan';

const fs = (id: string, type: string, size: string) => ({ id, type, size });
const bible = (abbr: string, ...filesets: ReturnType<typeof fs>[]) => ({ abbr, iso: 'aaa', name: `${abbr} Bible`, filesets: { 'dbp-prod': filesets } });

describe('the plan of the batch run of verse timings', () => {
  it('groups the Old Testament in four parts that cover it once, and the New Testament in one', () => {
    const ot = OT_GROUPS.flat();
    expect(ot).toHaveLength(39);
    expect(new Set(ot).size).toBe(39);
    expect(NT_BOOKS).toHaveLength(27);
  });

  it('asks for each recording the app plays that FCBH did not time and /download allows, the New Testaments first', () => {
    const bibles = [
      bible('AAAWBT', fs('AAAWBTN_ET', 'text_plain', 'NT'), fs('AAAWBTN1DA', 'audio', 'NT'), fs('AAAWBTO_ET', 'text_plain', 'OT'), fs('AAAWBTO1DA', 'audio', 'OT')),
      // FCBH timed this one.
      bible('BBBWBT', fs('BBBWBTN_ET', 'text_plain', 'NT'), fs('BBBWBTN1DA', 'audio', 'NT')),
      // No text: nothing to align with.
      bible('CCCWBT', fs('CCCWBTN1DA', 'audio', 'NT')),
      // /download refuses it.
      bible('DDDWBT', fs('DDDWBTN_ET', 'text_plain', 'NT'), fs('DDDWBTN1DA', 'audio', 'NT')),
      bible('ENGBER', fs('ENGBERN_ET', 'text_plain', 'NT'), fs('ENGBERN1DA', 'audio', 'NT'))
    ];
    const plan = planJobs(bibles, new Set(['BBBWBTN1DA']), new Set(['AAAWBTN1DA', 'AAAWBTO1DA', 'BBBWBTN1DA', 'ENGBERN1DA']), [{ bibleId: 'ENGBER', slug: 'bsb' }]);
    expect(plan.testaments).toEqual({ NT: 2, OT: 1 });
    expect(plan.refused).toEqual(['DDDWBTN1DA']);
    expect(plan.jobs.map((j) => `${j.audioFileset} ${j.books[0]}`)).toEqual(['AAAWBTN1DA MAT', 'ENGBERN1DA MAT', 'AAAWBTO1DA GEN', 'AAAWBTO1DA JOS', 'AAAWBTO1DA JOB', 'AAAWBTO1DA ISA']);
    expect(plan.jobs[0]).toEqual({ bibleId: 'AAAWBT', audioFileset: 'AAAWBTN1DA', textFileset: 'AAAWBTN_ET', books: NT_BOOKS, language: 'aaa', bibleName: 'AAAWBT Bible' });
    // One of LangQuest's own editions also gets the timings in its library item.
    expect(plan.jobs[1]!.publishItem).toBe('langquest.source.bsb');
  });

  it('leaves none out when it cannot know what /download allows', () => {
    const plan = planJobs([bible('DDDWBT', fs('DDDWBTN_ET', 'text_plain', 'NT'), fs('DDDWBTN1DA', 'audio', 'NT'))], new Set(), null);
    expect(plan.jobs).toHaveLength(1);
  });
});
