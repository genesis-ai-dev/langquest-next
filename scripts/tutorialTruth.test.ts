import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STILLS, stillTimes, truthOf, truthPrompt } from './tutorial-truth.mjs';
import { RATINGS_MAX, WRONG } from '../server/tutorialTruth';

// docs/decisions/2026-12-28-the-upload-order-is-a-score.md
const PAIR = { tutorial: 'record-a-passage', language: 'sw', youtubeId: '73rTniugies', upSha256: 'a'.repeat(64), upMadeAt: '2026-10-30T00:00:00Z', sha256: 'b'.repeat(64) };

describe('how untrue a film on YouTube is', () => {
  it('takes stills through the whole film, inside it', () => {
    const times = stillTimes(60);
    expect(times).toHaveLength(STILLS);
    expect(times[0]).toBeGreaterThan(1);
    expect(times.at(-1)).toBeLessThan(59);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('gives Claude the same words for each number as the dashboard', () => {
    for (const n of [0, 1, 3] as const) expect(truthPrompt()).toContain(`- ${n}, ${WRONG[n].name}: ${WRONG[n].means}`);
  });

  it('counts a highlight on the wrong place as not true, also when the steps are the same', () => {
    // On 2026-12-28 the first run gave 1 to a film whose light was behind the open window and cut off the check boxes.
    for (const words of ['behind an open window', 'on an empty place', 'cuts through that thing', 'check boxes']) expect(truthPrompt()).toContain(words);
    expect(WRONG[3].means).toContain('a highlight on the wrong place');
  });

  it('keeps an answer only with a number of the scale and a reason', () => {
    expect(truthOf(PAIR, { wrong: 3, why: ' The light is\n on the wrong button. ' })).toEqual({ youtubeId: PAIR.youtubeId, sha256: PAIR.sha256, wrong: 3, why: 'The light is on the wrong button.' });
    for (const bad of [null, { wrong: 2, why: 'x' }, { wrong: 3, why: '' }, { why: 'x' }]) expect(truthOf(PAIR, bad)).toBeNull();
  });

  it('runs beside the changes, with the Claude token and nothing that writes', () => {
    const yml = readFileSync('.github/workflows/tutorial-review.yml', 'utf8');
    const job = yml.slice(yml.indexOf('\n  truth:\n'), yml.indexOf('\n  films:\n'));
    expect(job).toContain("if: ${{ github.event.schedule == '20,50 * * * *' || inputs.changes }}");
    expect(job).toContain('run: node scripts/tutorial-truth.mjs run');
    expect(job).not.toMatch(/: write(?<!id-token: write)|secrets\.(?!CLAUDE_CODE_OAUTH_TOKEN)/);
    expect(RATINGS_MAX).toBeLessThanOrEqual(50);
  });

  it('has one place for the order, which names its decision', () => {
    const sql = readFileSync('supabase/migrations/20261228193000_tutorial_upload_score.sql', 'utf8');
    expect(sql).toContain('docs/decisions/2026-12-28-the-upload-order-is-a-score.md');
    expect(sql).toMatch(/from ops\.tutorial_queue\(\) q\s+join ops\.tutorial_videos v/);
  });
});
