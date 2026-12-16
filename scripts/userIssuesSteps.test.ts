import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hasMessage, readSteps, sendIfChanged, STEP_STATES, STEPS_FILE_MAX, STEPS_MAX, stepsOf } from './user-issues-steps.mjs';
import { checkFix, offerOf } from './user-issues-fix.mjs';
import { NOTE_STEPS_MAX, STEP_STATES as SERVER_STATES, OFFER_MAX } from '../server/userIssues';

/** Claude's steps for an admin's message, live on the card (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md). */
describe('user-issues-steps.mjs', () => {
  const dirs: string[] = [];
  const dir = () => { const d = mkdtempSync(join(tmpdir(), 'steps-')); dirs.push(d); return d; };
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  it('holds the limits the Worker holds', () => {
    expect(STEPS_MAX).toEqual(NOTE_STEPS_MAX);
    expect(STEP_STATES).toEqual([...SERVER_STATES]);
  });

  it('sends only words and states, one line each, cut, with no address', () => {
    expect(stepsOf(null)).toBeNull();
    expect(stepsOf({ kind: 'a question', steps: [] })).toBeNull();
    const got = stepsOf({ kind: 'a  question\nabout the delete', steps: [
      { words: 'Read the code', state: 'done', extra: 'x' }, { words: '', state: 'done' }, { words: 'Ask a@b.org', state: 'later' }, { words: 'x'.repeat(200), state: 'running' }
    ] });
    expect(got!.kind).toBe('a question about the delete');
    expect(got!.steps.map((s: { state: string }) => s.state)).toEqual(['done', 'waiting', 'running']);
    expect(got!.steps[1].words).not.toContain('@');
    expect(got!.steps[2].words.length).toBe(STEPS_MAX.words);
    expect(stepsOf({ steps: Array.from({ length: 20 }, () => ({ words: 'Read', state: 'done' })) })!.steps.length).toBe(STEPS_MAX.steps);
  });

  it('sends the file when it changed, and not again when it did not', async () => {
    const path = join(dir(), 'steps.json');
    const sent: unknown[] = [];
    const send = async (body: unknown) => { sent.push(body); return { kept: 1 }; };
    // Not there yet, or half written: nothing to send.
    expect(await sendIfChanged(path, 'LAN-385', null, send)).toBeNull();
    writeFileSync(path, '{"kind": "a quest');
    expect(await sendIfChanged(path, 'LAN-385', null, send)).toBeNull();
    writeFileSync(path, JSON.stringify({ kind: 'a question', steps: [{ words: 'Answer the question', state: 'running' }] }));
    const last = await sendIfChanged(path, 'LAN-385', null, send);
    expect(sent).toEqual([expect.objectContaining({ issue: 'LAN-385', kind: 'a question', steps: [{ words: 'Answer the question', state: 'running' }] })]);
    expect(await sendIfChanged(path, 'LAN-385', last, send)).toBe(last);
    expect(sent.length).toBe(1);
    // The Worker did not take it: the next look sends it again.
    const failing = async () => { throw new Error('HTTP 502'); };
    writeFileSync(path, JSON.stringify({ kind: 'a question', steps: [{ words: 'Answer the question', state: 'done' }] }));
    expect(await sendIfChanged(path, 'LAN-385', last, failing)).toBe(last);
  });

  it('never follows a link Claude made, and refuses a file too large', () => {
    const d = dir();
    const secret = join(d, 'token.json');
    writeFileSync(secret, JSON.stringify({ kind: 'secret', steps: [{ words: 'the runner token', state: 'done' }] }));
    symlinkSync(secret, join(d, 'steps.json'));
    expect(readSteps(join(d, 'steps.json'))).toBeNull();
    expect(readSteps(secret)).not.toBeNull();
    writeFileSync(join(d, 'big.json'), JSON.stringify({ kind: 'x', steps: [{ words: 'y'.repeat(STEPS_FILE_MAX), state: 'done' }] }));
    expect(readSteps(join(d, 'big.json'))).toBeNull();
  });

  it('starts only in a run with an admin\'s message', () => {
    const d = dir();
    expect(hasMessage(join(d, 'none.json'))).toBe(false);
    writeFileSync(join(d, 'n.json'), JSON.stringify({ ids: [] }));
    expect(hasMessage(join(d, 'n.json'))).toBe(false);
    writeFileSync(join(d, 'n.json'), JSON.stringify({ ids: ['0d000000-0000-4000-8000-000000000001'] }));
    expect(hasMessage(join(d, 'n.json'))).toBe(true);
  });

  it('keeps the change an answer offers to make, on one line and in the Worker\'s limit', () => {
    expect(offerOf('')).toBeNull();
    expect(offerOf('Hide the old rows\nat once.')).toBe('Hide the old rows at once.');
    expect(offerOf('x'.repeat(500))!.length).toBe(OFFER_MAX);
    expect(offerOf('Mail a@b.org')).not.toContain('@');
    expect(checkFix({ noFix: 'A question.', answer: 'No.', offer: 'Hide the old rows at once.' }).offer).toBe('Hide the old rows at once.');
    expect(checkFix({ noFix: 'A question.', answer: 'No.' }).offer).toBeNull();
  });
});
