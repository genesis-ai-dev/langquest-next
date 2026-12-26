import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { givePlans, planChanges, planPrompt } from './chosen-steps.mjs';
import { questionSteps, sendIfChanged } from './card-questions-steps.mjs';
import { parseChosenSteps } from './watch-model.mjs';

/** The page lists only the steps Claude chose (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md). */
const ID = '0d000000-0000-4000-8000-000000000001', OTHER = '0d000000-0000-4000-8000-000000000002';

describe('the steps for an instruction on a video (planChanges)', () => {
  const keep = { id: ID, kind: 'instruction', tutorial: 'share', language: 'en', title: 'The new film was held back', detail: 'Keep it as is for now. Close the issue.' };

  it('asks Claude about each instruction only, and gives what the Worker takes', async () => {
    const asked: string[] = [];
    const plans = await planChanges([keep, { ...keep, id: OTHER, kind: 'screen' }], async (prompt: string) => {
      asked.push(prompt);
      return { kind: 'a request to keep the video as it is', steps: ['Leave the video as it is', ' ', 'Close the problem'] };
    });
    expect(asked).toEqual([planPrompt(keep)]);
    expect(asked[0]).toContain('Keep it as is for now. Close the issue.');
    expect(plans).toEqual([{ id: ID, kind: 'a request to keep the video as it is', steps: [{ words: 'Leave the video as it is', state: 'waiting' }, { words: 'Close the problem', state: 'waiting' }] }]);
    expect(parseChosenSteps(plans[0]!, (m) => new Error(m)).steps).toHaveLength(2);
  });

  it('stops no change when Claude gives none', async () => {
    const answers = [null, { kind: 'x', steps: [] }, { steps: 'no' }];
    for (const a of answers) expect(await planChanges([keep], async () => a)).toEqual([]);
    expect(await planChanges([keep], async () => { throw new Error('the plan is full'); })).toEqual([]);
  });

  it('go to the card, and into the change for the run that makes it, also when the card did not get them', async () => {
    const ask = async () => ({ kind: 'a request', steps: ['Leave the video as it is'] });
    for (const answer of [async () => ({ plans: ['ok'] }), async () => { throw new Error('HTTP 502'); }]) {
      const sent: unknown[] = [];
      const change: { also: object[]; plan?: unknown } & typeof keep = { ...keep, kind: 'screen', also: [{ ...keep, id: OTHER }] };
      await givePlans([change], ask, async (...args: unknown[]) => { sent.push(args); return answer(); }, 'https://run');
      expect(sent).toEqual([['POST', { runUrl: 'https://run', updates: [], plans: [{ id: OTHER, kind: 'a request', steps: [{ words: 'Leave the video as it is', state: 'waiting' }] }] }, '/fixes']]);
      expect(change.plan).toBeUndefined();
      expect(change.also[0]).toMatchObject({ plan: { kind: 'a request', steps: ['Leave the video as it is'] } });
    }
  });
});

describe('the steps for a question on a card (card-questions-steps.mjs)', () => {
  const dirs: string[] = [];
  const dir = () => { const d = mkdtempSync(join(tmpdir(), 'ask-steps-')); dirs.push(d); return d; };
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const one = { id: ID, kind: 'a question', steps: [{ words: 'Count the uploads', state: 'running' }] };

  it('takes only the questions of the run, each once', () => {
    expect(questionSteps([one, one, { ...one, id: OTHER }, { id: ID }, null], [ID])).toEqual([one]);
    expect(questionSteps({ steps: [] }, [ID])).toEqual([]);
  });

  it('sends the file when it changed, tries again after a failure, and never follows a link', async () => {
    const d = dir(), sent: unknown[] = [];
    const send = async (body: unknown) => { sent.push(body); return { kept: 1 }; };
    expect(await sendIfChanged(d, [ID], null, send)).toBeNull();
    writeFileSync(join(d, 'steps.json'), JSON.stringify([one]));
    expect(await sendIfChanged(d, [ID], null, async () => { throw new Error('HTTP 502'); })).toBeNull();
    const last = await sendIfChanged(d, [ID], null, send);
    expect(await sendIfChanged(d, [ID], last, send)).toBe(last);
    expect(sent).toEqual([expect.objectContaining({ steps: [one] })]);
    const linked = dir();
    symlinkSync(join(d, 'steps.json'), join(linked, 'steps.json'));
    expect(await sendIfChanged(linked, [ID], null, send)).toBeNull();
  });
});
