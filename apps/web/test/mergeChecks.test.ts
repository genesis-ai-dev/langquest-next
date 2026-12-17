import { describe, expect, it } from 'vitest';
import { handleMergeChecks, MERGE_CHECKS_RULE, type MergeChecksDeps } from '../worker/mergeChecks';
import { ITEM, MergeChecksError, parseDoneChecks, parseNewChecks, WORDS_MAX } from '../../../server/mergeChecks';

/**
 * The after-merge check's door (docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md): who gets
 * in, and what it may send. Nothing a person wrote, no link and no address goes on a card through it.
 */

const RUN = 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/123456';
const TUTORIAL = 'tutorial:0e000000-0000-4000-8000-000000000001';
const PROOF = 'Translators on the new update no longer lose a recording: 0 of 412 uploads failed since 15:10 UTC.';

function deps() {
  const sent: unknown[] = [];
  const d: MergeChecksDeps = {
    verify: async (token, rule) => (token === 'good' && rule === MERGE_CHECKS_RULE ? { runId: '123456', workflowRef: rule.workflowRef } as never : null),
    items: async () => ({ research: [], tutorial: [] }),
    due: async () => 4,
    add: async (c) => { sent.push(c); return c.checks.length; },
    take: async (max) => [{ id: 1, item: 'LAN-1', pr: 674, max }],
    done: async (c) => { sent.push(c); return c.checks.length; }
  };
  return { d, sent };
}
const req = (method: string, query: string, auth: string | null, body?: unknown) =>
  new Request(`https://next.langquest.org/api/merge-checks${query}`, { method, headers: auth ? { authorization: `Bearer ${auth}` } : {}, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

describe('an item', () => {
  it('is a Linear issue, a research item or a tutorial suggestion', () => {
    for (const i of ['LAN-12', 'research:sqlite-wal-size', TUTORIAL]) expect(ITEM.test(i), i).toBe(true);
    for (const i of ['lan-12', 'research:', 'research:A', 'tutorial:x', 'line:capacity', 'LAN-12\n']) expect(ITEM.test(i), i).toBe(false);
  });
});

describe('what the workflow sends', () => {
  it('takes new checks, with or without a pull request, once each', () => {
    expect(parseNewChecks({ runUrl: RUN, checks: [{ item: 'LAN-1', pr: 674, mergedAt: '2026-12-15T23:00:00Z', why: 'The change may stop the 500s.' }, { item: TUTORIAL, pr: null }] }).checks)
      .toEqual([{ item: 'LAN-1', pr: 674, mergedAt: '2026-12-15T23:00:00.000Z', why: 'The change may stop the 500s.' }, { item: TUTORIAL, pr: null, mergedAt: null, why: null }]);
    expect(() => parseNewChecks({ runUrl: RUN, checks: [{ item: 'LAN-1', pr: 674 }, { item: 'LAN-1', pr: 674 }] })).toThrow(MergeChecksError);
    expect(() => parseNewChecks({ runUrl: 'https://github.com/someone/else/actions/runs/1', checks: [] })).toThrow(MergeChecksError);
  });

  it('takes a finding only with the words it needs: a proof for fixed, gone and still; what is missing for a wait', () => {
    expect(parseDoneChecks({ runUrl: RUN, checks: [{ id: 1, finding: 'fixed', proof: PROOF }] }).checks[0]).toMatchObject({ id: 1, finding: 'fixed', proof: PROOF });
    expect(parseDoneChecks({ runUrl: RUN, checks: [{ id: 2, finding: 'closed' }] }).checks[0]).toMatchObject({ finding: 'closed' });
    const bad = (c: unknown) => () => parseDoneChecks({ runUrl: RUN, checks: [c] });
    expect(bad({ id: 1, finding: 'fixed' })).toThrow(MergeChecksError);
    expect(bad({ id: 1, finding: 'wait' })).toThrow(MergeChecksError);
    expect(bad({ id: 1, finding: 'unproven', missing: 'x' })).toThrow(MergeChecksError);
    expect(bad({ id: 1, finding: 'still', proof: `${PROOF} Ask someone@example.org.` })).toThrow(MergeChecksError);
    expect(bad({ id: 1, finding: 'still', proof: `${PROOF} https://example.com` })).toThrow(MergeChecksError);
    expect(bad({ id: 1, finding: 'still', proof: 'x'.repeat(WORDS_MAX.proof + 1) })).toThrow(MergeChecksError);
  });

  it('holds a wait while the item\'s fix waits for its merge, and only a wait', () => {
    const held = parseDoneChecks({ runUrl: RUN, checks: [{ id: 3, finding: 'wait', held: true, missing: 'The fix waits for its merge.' }] }).checks[0];
    expect(held).toMatchObject({ id: 3, finding: 'wait', held: true });
    expect(parseDoneChecks({ runUrl: RUN, checks: [{ id: 4, finding: 'wait', missing: 'A day of records.' }] }).checks[0]).not.toHaveProperty('held');
    expect(() => parseDoneChecks({ runUrl: RUN, checks: [{ id: 5, finding: 'fixed', proof: PROOF, held: true }] })).toThrow(MergeChecksError);
    expect(() => parseDoneChecks({ runUrl: RUN, checks: [{ id: 6, finding: 'wait', missing: 'x', held: 'yes' }] })).toThrow(MergeChecksError);
  });
});

describe('the door', () => {
  it('is for linear-sync.yml run from main, and nothing else', async () => {
    expect(MERGE_CHECKS_RULE).toEqual({
      audience: 'https://next.langquest.org/api/merge-checks',
      workflowRef: 'genesis-ai-dev/langquest-next/.github/workflows/linear-sync.yml@refs/heads/main'
    });
    const { d } = deps();
    expect((await handleMergeChecks(req('GET', '?items=1', null), d)).status).toBe(401);
    expect((await handleMergeChecks(req('GET', '?items=1', 'bad'), d)).status).toBe(401);
    expect((await handleMergeChecks(req('PUT', '', 'good'), d)).status).toBe(405);
  });

  it('gives the items, the count due and the checks it takes, and keeps what the run sent', async () => {
    const { d, sent } = deps();
    expect(await (await handleMergeChecks(req('GET', '?items=1', 'good'), d)).json()).toEqual({ research: [], tutorial: [] });
    expect(await (await handleMergeChecks(req('GET', '?due=1', 'good'), d)).json()).toEqual({ due: 4 });
    expect(await (await handleMergeChecks(req('POST', '?take=6', 'good'), d)).json()).toEqual([{ id: 1, item: 'LAN-1', pr: 674, max: 6 }]);
    expect((await handleMergeChecks(req('POST', '?take=0', 'good'), d)).status).toBe(400);
    expect(await (await handleMergeChecks(req('POST', '', 'good', { runUrl: RUN, checks: [{ item: 'LAN-1', pr: 674 }] }), d)).json()).toEqual({ kept: 1 });
    expect(await (await handleMergeChecks(req('POST', '?done=1', 'good', { runUrl: RUN, checks: [{ id: 1, finding: 'not' }] }), d)).json()).toEqual({ kept: 1 });
    expect(sent).toHaveLength(2);
  });

  it('refuses another run\'s address and words it may not keep', async () => {
    const { d, sent } = deps();
    expect((await handleMergeChecks(req('POST', '', 'good', { runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/999', checks: [] }), d)).status).toBe(400);
    expect((await handleMergeChecks(req('POST', '?done=1', 'good', { runUrl: RUN, checks: [{ id: 1, finding: 'fixed' }] }), d)).status).toBe(400);
    expect(sent).toEqual([]);
  });
});
