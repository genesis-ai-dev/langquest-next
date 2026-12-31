import { describe, expect, it } from 'vitest';
import { saysAskFirst, saysMerge } from '../../../scripts/agent-team.mjs';
import { CARD_LOGIC } from '../src/pageCards';
import { FACE_LOGIC } from '../src/pageFace';
import { page } from '../src/page';
import { CSS_PARTS, SCRIPT_PARTS } from '../src/pageParts';
import { OVERVIEW_HTML } from '../src/pageOverview';
import { QUESTIONS_CSS, QUESTIONS_LOGIC, QUESTIONS_SCRIPT } from '../src/pageQuestions';
import { WAY_WORDS } from '../src/wayWords';
import type { Why } from '../../../server/issueWay';
import { WAY_JS } from './ruled';

interface Pick { text?: string; then: string; close?: string; calls?: Record<string, unknown>[] }
interface Question {
  id: string; issue: string; title: string; ask: string; why: string; said: string; change?: string; rank: string; at: string; pr: number | null; merges?: boolean;
  yes: Pick | null; no: Pick | null; ways?: { label: string; small: string; pick: boolean; text: string }[];
}
interface Answer { said: string; now: string; note: string; words: string; calls: Record<string, unknown>[] }
// The functions of the user issues' cards that these use (pageIssues.ts).
const stubs = `${WAY_JS} const PLAN_TRIES = 3; const planStopped = (f) => !!(f && f.plan && !f.plan.nextAt);
  const overNext = (n) => ({ todo: 'Tap Try again.', ask: { label: 'Try again', text: 'Try again: pull request ' + n + ' is not open now, but this issue is open.' } });`;
const logic = new Function(`${stubs}${FACE_LOGIC}${QUESTIONS_LOGIC}; return { yqAsk, yqVideo, yqAnswer, yqSort, yqWhy, yqNames, yqLead, yqYesNo, yqMerges, yqVerdict, yqState, yqDetail };`)() as {
  yqAsk: (o: Record<string, unknown>) => Question | null;
  yqVideo: (a: Record<string, unknown>, parts: [string, string]) => Question;
  yqAnswer: (q: Question, how: string, words?: string) => Answer | null;
  yqSort: (rows: (Partial<Question> | null)[]) => Question[];
  yqWhy: (reason: string | null, why: string | null) => string;
  yqNames: (text: string) => { name: string; is: string }[];
  yqLead: (why: string) => { said: string; ask: string };
  yqYesNo: (ask: string) => boolean;
  yqMerges: (iso: string, now?: number) => string;
  yqVerdict: (n: number, later: number) => { tone: string; text: string };
  yqState: (q: Question) => string;
  yqDetail: (parts: [string, string], words: string) => string;
};
const pr = { number: 41, state: 'open', team: true };
const fix = { decision: 'waits', reason: 'paths', why: 'supabase/migrations/1_a.sql is outside the app\'s screens and logic', pr: 41, at: '2026-12-20T10:00:00Z', card: { solution: 'The recording stays on the phone. A test shows it.' } };
/** Where the issue is, as its card says it from the one rule (pageIssues.ts issueWay). */
const say = (why: Why, more: Record<string, unknown> = {}) => ({ why, tab: WAY_WORDS[why].tab, ...more });
const ask = (over: Record<string, unknown> = {}) => logic.yqAsk({ issue: 'LAN-1', title: 'A recording stops', href: '#g/userissues/LAN-1', at: '2026-12-01', way: say('read'), pr, fix, proven: true, canMerge: true, offer: '', choice: (c: { label: string }) => `I choose: ${c.label}.`, ...over });
const must = (q: Question | null): Question => { if (!q) throw new Error('no question'); return q; };

describe('Your questions (docs/decisions/2026-12-31-one-list-with-all-the-questions.md)', () => {
  it('asks one question about a change that is ready, and its Yes is the message of the card\'s Merge button', () => {
    const q = must(ask());
    expect(q).toMatchObject({ ask: 'Do you want this change?', why: 'It changes the database.', change: 'The recording stays on the phone.', rank: 'ready', at: fix.at, pr: 41, merges: true });
    expect(logic.yqAnswer(q, 'yes')).toMatchObject({ said: 'You said Yes.', note: 'merge it', calls: [{ kind: 'user-issue-note', issue: 'LAN-1', text: 'merge it' }] });
    expect(logic.yqState(q)).toBe('Yes or No');
  });

  it('closes the change and its issue on No, and never reads as "merge it"', () => {
    const no = logic.yqAnswer(must(ask()), 'no', 'The old screen is approved.')!;
    expect(no.note).toBe('No. Do not merge this. Close the pull request and the issue.\nWhy: The old screen is approved.');
    expect(saysMerge([no.note]) && !saysAskFirst([no.note])).toBe(false);
    expect(must(ask()).no?.then).toBe('Claude closes it. The app stays as it is.');
  });

  it('makes a person\'s words to a Yes first, so nothing goes live before the next Yes', () => {
    const yes = logic.yqAnswer(must(ask()), 'yes', 'Make the button blue, then it is approved')!;
    expect(yes.note).toContain('Make the button blue');
    expect(yes.now).toBe('Claude makes your change first. Then it asks you again.');
    // The rule that scripts/agent-team.mjs mergeSaidAt keeps: ask first wins over merge.
    expect(saysAskFirst([yes.note])).toBe(true);
    expect(saysAskFirst(['merge it'])).toBe(false);
  });

  it('sends the words alone as they are, and nothing for an empty box', () => {
    expect(logic.yqAnswer(must(ask()), 'words', ' Why is it red? ')?.note).toBe('Why is it red?');
    expect(logic.yqAnswer(must(ask()), 'words', '  ')).toBeNull();
    expect(logic.yqAnswer(must(ask()), 'way0')).toBeNull();
  });

  it('says that Claude first writes a change again that no longer fits, and the Yes holds after it', () => {
    const q = must(ask({ pr: { ...pr, conflict: true } }));
    expect(q).toMatchObject({ said: 'The app changed since Claude wrote it.', yes: { then: 'Claude first writes it again on the newest code. Then it goes live.' } });
    expect(saysMerge([q.yes!.text!]) && !saysAskFirst([q.yes!.text!])).toBe(true);
    // Not proven: Claude writes it again, and asks again.
    const not = must(ask({ pr: { ...pr, conflict: true }, proven: false }));
    expect(not.ask).toBe('Must Claude write this change again?');
    expect(saysMerge([not.yes!.text!])).toBe(false);
  });

  it('never asks for a Yes to a change that nothing proves: Claude proves it first', () => {
    const q = must(ask({ proven: false }));
    expect(q).toMatchObject({ ask: 'Must Claude prove this change first?', why: 'Nothing shows yet that this change works.' });
    expect(saysMerge([q.yes!.text!])).toBe(false);
    // Claude proves it, or anything else, by itself: no question.
    for (const why of ['plan', 'writesAgain', 'repairs', 'merges', 'queued', 'told', 'working', 'deploys', 'developer', 'new'] as const) expect(ask({ proven: false, way: say(why) }), why).toBeNull();
    expect(must(ask({ fix: { ...fix, reason: 'checks' }, canMerge: false, proven: false })).yes?.text).toBe('Fix the failed checks of pull request 41.');
  });

  it('shows a button for each way, for each choice of a research item, and Yes and No only for a question that takes them', () => {
    const ways = must(ask({ pr: null, fix: { decision: 'none', reason: 'decision', why: 'Two people changed one verse. Which one stays? 1. Keep both. 2. Keep the newest.' } }));
    expect(ways).toMatchObject({ ask: 'Which one stays?', said: 'Two people changed one verse.', yes: null, no: null });
    expect(ways.ways!.map((w) => w.text)).toEqual(['Do way 1: Keep both.', 'Do way 2: Keep the newest.']);
    expect(logic.yqAnswer(ways, 'way1', 'Tell the person')).toMatchObject({ said: 'You chose: Keep the newest.', note: 'Do way 2: Keep the newest.\nAnd this: Tell the person' });
    const item = { severity: 'high', ask: { why: 'The team must pick one.', choices: [{ label: 'Move now', then: 'It takes a day.' }, { label: 'Wait', then: null }] } };
    const research = must(ask({ pr: null, fix: null, item }));
    expect(research).toMatchObject({ rank: 'high', why: 'The team must pick one.', at: '2026-12-01' });
    expect(research.ways![0]).toEqual({ label: 'Move now', small: 'It takes a day.', pick: true, text: 'I choose: Move now.' });
    // The team acts on the choice: no second question.
    expect(ask({ pr: null, fix: null, item, way: say('queued'), note: { state: 'answered', answer: 'Done.' } })).toBeNull();
    expect(must(ask({ pr: null, fix: { decision: 'none', reason: 'decision', why: 'The old picture is gone. Must the app show the new one?' } })).yes?.text).toBe('Yes. You asked: Must the app show the new one?');
    expect(must(ask({ pr: null, fix: { decision: 'none', reason: 'decision', why: 'Which picture is right?' } })).yes).toBeNull();
    expect(logic.yqYesNo('Is it the old or the new one?')).toBe(false);
  });

  it('closes an issue that is no bug, or that does not show now, with one tap and no message', () => {
    const q = must(ask({ pr: null, fix: { decision: 'none', reason: 'not_a_bug', why: 'The phone was off.' } }));
    expect(logic.yqAnswer(q, 'yes')?.calls).toEqual([{ kind: 'issue-close', issue: 'LAN-1', as: 'canceled' }]);
    expect(logic.yqAnswer(q, 'yes', 'Tell the person')?.calls[0]).toMatchObject({ kind: 'user-issue-note' });
    expect(q.no?.text).toBe('No. This is a real problem. Look at it again.');
    expect(must(ask({ pr: null, gone: true, fix: { decision: 'none', reason: 'unconfirmed', why: '' } })).yes?.close).toBe('completed');
  });

  it('asks to try again where Claude stopped, and shows what Claude offers or answered', () => {
    expect(must(ask({ pr: null, fix: { decision: 'none', reason: 'unconfirmed', why: 'x', plan: { tries: 3 } } }))).toMatchObject({ ask: 'Must Claude try again?', said: 'Claude stopped after 3 tries.' });
    expect(must(ask({ pr: null, offer: 'Hide the old verses.', fix: { decision: 'none', reason: 'cause' } })).yes?.text).toBe('Make this change: Hide the old verses.');
    expect(must(ask({ note: { state: 'answered', answer: 'It is red because it failed. More.' } })).said).toBe('Claude answered you: It is red because it failed.');
    expect(must(ask({ note: { state: 'stopped', text: 'x' } })).said).toBe('Claude did not act on your last message. Answer again.');
    expect(must(ask({ pr: null, fix: null, way: say('noAnswer') }))).toMatchObject({ ask: 'Must Claude try again?', said: 'Claude stopped before it had an answer.' });
    expect(must(ask({ pr: null, way: say('over', { over: 41 }) }))).toMatchObject({ ask: 'Must Claude try again?', said: 'Pull request 41 is not open now, but the issue is open.' });
  });

  it('asks to repair a fix that did not go live, and leaves a video\'s question to its own card', () => {
    const q = must(ask({ way: say('outage') }));
    expect(q).toMatchObject({ ask: 'Must Claude repair this?', said: 'The fix merged and did not go live.', pr: null });
    expect(saysMerge([q.yes!.text!])).toBe(false);
    expect(ask({ pr: null, fix: null, way: say('video') })).toBeNull();
  });

  it('has only the box for a pull request that Claude did not write, and it comes last', () => {
    const q = must(ask({ pr: { number: 9, state: 'open', title: 'A new menu' }, fix: null, proven: undefined, canMerge: false }));
    expect(q).toMatchObject({ yes: null, no: null, rank: 'other', change: 'A new menu' });
    expect(logic.yqState(q)).toBe('Your words');
    expect(ask({ way: say('merges') })).toBeNull();
  });

  it('turns a change that a person stopped into a question at once', () => {
    expect(must(ask({ way: say('told'), stopped: true, note: { at: '2026-12-30', text: 'Stop it. Wait for my yes.' } }))).toMatchObject({ said: 'Stopped. It waits for your Yes.', at: '2026-12-30', yes: { text: 'merge it' } });
  });

  it('answers a video suggestion with the taps of its own card, with the words in them', () => {
    const a = { title: 'Verses: the button is hidden', at: '2026-12-10', sid: 's1', suggestion: { id: 's1', kind: 'script', waits: { why: 'Two steps can be right.' } } };
    const q = logic.yqVideo(a, ['Show the button first. Then tap it.', 'step 4']);
    expect(q).toMatchObject({ id: 'video:s1', said: 'Show the button first.', why: 'Two steps can be right.', rank: 'video' });
    expect(logic.yqAnswer(q, 'yes')?.calls).toEqual([{ kind: 'tutorial-suggestion', id: 's1', decision: 'accept', detail: null, reason: null }]);
    expect(logic.yqAnswer(q, 'yes', 'Slower')?.calls[0]).toMatchObject({ decision: 'accept', detail: 'Show the button first. Then tap it.\n\nThe admin adds: Slower\n\nFor the fix: step 4' });
    expect(logic.yqAnswer(q, 'no', 'It is fine')?.calls[0]).toMatchObject({ decision: 'reject', reason: 'It is fine' });
    expect(logic.yqAnswer(q, 'words', 'Slower')).toBeNull();
    const app = logic.yqVideo({ ...a, fixApp: 's1' }, ['x', '']);
    expect(logic.yqAnswer(app, 'yes')?.calls).toEqual([{ kind: 'tutorial-fix', id: 's1', askFirst: false }]);
    expect(logic.yqAnswer(app, 'yes', 'Slower')?.calls.map((c) => c.kind)).toEqual(['tutorial-suggestion', 'tutorial-fix']);
    expect(logic.yqDetail(['a'.repeat(5000), 'b'.repeat(200)], 'Slower')).toHaveLength(4000);
  });

  it('has each thing once: what can hurt a team first, then the one that waits longest', () => {
    const r = (issue: string, rank: string, at: string) => ({ id: issue, issue, rank, at });
    const got = logic.yqSort([r('LAN-5', 'video', '2026-11-01'), r('LAN-2', 'ready', '2026-12-05'), r('LAN-3', 'ready', '2026-12-02'), null, r('LAN-4', 'high', '2026-12-20'), r('LAN-2', 'ask', '2026-12-01'), r('LAN-6', 'other', '2026-10-01')]);
    expect(got.map((x) => x.issue)).toEqual(['LAN-4', 'LAN-3', 'LAN-2', 'LAN-5', 'LAN-6']);
  });

  it('says why a question is a person\'s in one plain sentence, with no code', () => {
    const paths = (file: string) => logic.yqWhy('paths', `${file} holds server calls, sync, sign-in, permissions, event shapes, privacy or diagnostics`);
    expect(paths('packages/sync/src/outbox.ts')).toBe('It changes how phones send and get work.');
    expect(paths('server/invite.ts')).toBe('It changes the server.');
    expect(paths('packages/core/src/x.ts')).toBe('It changes a part of LangQuest that always waits for a person.');
    expect(logic.yqWhy('review', 'It changes how the screen works. More.')).toBe('It changes how the screen works.');
    expect(logic.yqWhy('review', 'The change in apps/mobile/x.ts is large.')).toBe('Claude wants a person to look at this change.');
    expect(logic.yqWhy('mode', null)).toBe('Claude asks a person before each change goes live.');
  });

  it('explains the names that a person does not see in the app, at most four', () => {
    expect(logic.yqNames('It changes the database. The server is slow.').map((n) => n.name)).toEqual(['Database', 'Server']);
    expect(logic.yqNames('A recording stops')).toEqual([]);
    expect(logic.yqNames('pull request merge database migration server sync')).toHaveLength(4);
  });

  it('says when a change merges by itself, and how many questions wait', () => {
    const now = new Date(2026, 11, 31, 12).getTime();
    expect(logic.yqMerges(new Date(2027, 0, 1, 21).toISOString(), now)).toBe('Merges tomorrow, 9:00 PM');
    expect(logic.yqMerges(new Date(2026, 11, 31, 11).toISOString(), now)).toBe('Merges at the next run of the watch');
    expect(logic.yqVerdict(2, 1)).toEqual({ tone: 'watch', text: '2 questions wait for you. 1 change merges without you.' });
    expect(logic.yqVerdict(0, 0)).toEqual({ tone: 'ok', text: 'No question waits for you.' });
  });

  it('is a page of its own, and the Overview has only its first lines', async () => {
    const viewOf = new Function(`${CARD_LOGIC}; return viewOf;`)() as (hash: string, sections: { id: string }[]) => unknown;
    expect(viewOf('#g/questions', [])).toEqual({ name: 'questions' });
    expect(viewOf('#g/questions/' + encodeURIComponent('video:s1'), [])).toEqual({ name: 'questions', at: 'video:s1' });
    expect(OVERVIEW_HTML.indexOf('id="start-questions"')).toBeGreaterThan(OVERVIEW_HTML.indexOf('id="start-own"'));
    expect(OVERVIEW_HTML.indexOf('id="start-questions"')).toBeLessThan(OVERVIEW_HTML.indexOf('id="start-you"'));
    const html = await page({ supabaseUrl: 'https://example.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain('<div id="questionsv" hidden>');
    expect(html).not.toContain('Your list for today');
    for (const part of [QUESTIONS_LOGIC, QUESTIONS_SCRIPT]) expect(SCRIPT_PARTS).toContain(part);
    expect(CSS_PARTS).toContain(QUESTIONS_CSS);
  });
});
