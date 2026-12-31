import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WORK_LOGIC, WORK_SCRIPT } from '../src/pageWork';
import { LIVE_LOGIC } from '../src/pageLive';
import { QUESTION_STEPS, questionStages, runAsk } from '../src/sources/claudeRun';

/** The status of a message to Claude, the same in every chat of the dashboard (pageWork.ts). */
interface Step { words: string; state: string; now?: string | null; startedAt?: string | null; endedAt?: string | null }
const work = new Function(`
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const sendClock = () => '10:05 AM';
  ${WORK_LOGIC}
  ${WORK_SCRIPT}
  return { aboutSaid, usualMs, waitSaid, workSteps, workWait };
`)() as {
  aboutSaid: (ms: number) => string;
  usualMs: (items: { at?: string; answeredAt?: string | null; claude?: boolean }[]) => number | null;
  waitSaid: (passed: number, usual: number | null) => { text: string; done: number | null; late: boolean };
  workSteps: (steps: Step[]) => string;
  workWait: (at: string, usual: number | null) => string;
};
const { askLiveSaid } = new Function(`${LIVE_LOGIC}; return { askLiveSaid };`)() as {
  askLiveSaid: (started: boolean, run: object | null, next: string) => { kind: string; now: string; stages: { words: string; state: string }[] };
};
const MIN = 60_000;

describe('how long an answer takes', () => {
  it('says the usual time in round words', () => {
    expect([2000, 41_000, 84_000, 3 * MIN + 5000, 27 * MIN, 130 * MIN].map(work.aboutSaid)).toEqual(['5 s', '40 s', '85 s', '3 min', '27 min', '2 h']);
  });

  it('takes the middle of the last answers, and says nothing from fewer than three', () => {
    const took = (min: number, day: number) => ({ at: new Date(Date.UTC(2026, 11, day)).toISOString(), answeredAt: new Date(Date.UTC(2026, 11, day) + min * MIN).toISOString() });
    expect(work.usualMs([took(3, 1), took(5, 2)])).toBeNull();
    expect(work.usualMs([took(3, 1), took(90, 2), took(5, 3), { at: '2026-12-04T00:00:00Z', answeredAt: null }])).toBe(5 * MIN);
    // Ten old slow ones do not count once there are ten newer ones.
    expect(work.usualMs([...Array.from({ length: 10 }, (_, i) => took(500, 1 + i)), ...Array.from({ length: 10 }, (_, i) => took(4, 11 + i))])).toBe(4 * MIN);
  });

  it('counts only what people sent: Claude\'s own ten of a night wait in a line', () => {
    const took = (min: number, day: number, claude: boolean) => ({ at: new Date(Date.UTC(2026, 11, day)).toISOString(), answeredAt: new Date(Date.UTC(2026, 11, day) + min * MIN).toISOString(), claude });
    expect(work.usualMs([took(12, 1, false), took(23, 2, false), took(35, 3, false), ...Array.from({ length: 10 }, () => took(370, 4, true))])).toBe(23 * MIN);
    expect(work.usualMs(Array.from({ length: 10 }, () => took(370, 4, true)))).toBeNull();
  });

  it('fills the bar to the usual time, and says when it takes longer', () => {
    expect(work.waitSaid(30_000, null)).toEqual({ text: '30 s so far.', done: null, late: false });
    expect(work.waitSaid(30_000, MIN)).toEqual({ text: '30 s so far. Usually ready in about 60 s.', done: 50, late: false });
    const late = work.waitSaid(5 * MIN, 3 * MIN);
    expect(late).toMatchObject({ done: 96, late: true });
    expect(late.text).toContain('This is longer than usual (about 3 min). Claude still works on it.');
  });
});

describe('the status as it draws', () => {
  it('gives each step its state, its clock, and what happens in it now', () => {
    const html = work.workSteps([{ words: 'Sent', state: 'done', startedAt: '2026-12-23T10:00:00Z', endedAt: '2026-12-23T10:00:07Z' },
      { words: 'Claude <answers>', state: 'running', startedAt: '2026-12-23T10:00:07Z', now: 'Claude thinks' }, { words: 'Later', state: 'waiting' }]);
    expect(html).toContain('<li class="done"><i aria-hidden="true"></i><span>Sent</span><time data-tick="2026-12-23T10:00:00Z" data-tock="2026-12-23T10:00:07Z">7 s</time></li>');
    expect(html).toContain('Claude &#60;answers&#62;');
    expect(html).toContain('<small>Now: Claude thinks</small>');
    expect(html).toContain('<li class="waiting"><i aria-hidden="true"></i><span>Later</span><time></time></li>');
  });

  it('has no div inside, where the cards cut the talk (pageFace.ts talkParts), and no style in HTML', () => {
    const html = work.workSteps([{ words: 'x', state: 'running' }]) + work.workWait(new Date().toISOString(), MIN);
    expect(html).not.toMatch(/<div|style=/);
    expect(html).toContain('<progress max="100" value="0" aria-hidden="true">');
  });
});

describe('a question on a card or a page, while Claude answers', () => {
  const step = (name: string, status: string, conclusion: string | null = null) => ({ name, status, conclusion, started_at: '2026-12-23T10:00:10Z', completed_at: status === 'completed' ? '2026-12-23T10:00:20Z' : null });
  const run = (status: string) => ({ id: 1, html_url: 'u', status, conclusion: null, created_at: '2026-12-23T10:00:00Z', event: 'workflow_dispatch' });
  const job = (steps: ReturnType<typeof step>[]) => ({ name: 'answer', status: 'in_progress', conclusion: null, started_at: null, completed_at: null, steps });

  it('is told from the steps of its job, which the workflow has', () => {
    const names = [...readFileSync('.github/workflows/card-questions.yml', 'utf8').matchAll(/^\s+- name: (.+)$/gm)].map((m) => m[1]!.trim());
    for (const re of Object.values(QUESTION_STEPS)) expect(names.filter((n) => re.test(n)), String(re)).toHaveLength(1);
    const states = (status: string, ...steps: ReturnType<typeof step>[]) => questionStages(run(status), job(steps)).map((s) => s.state);
    expect(states('queued')).toEqual(['running', 'waiting', 'waiting', 'waiting', 'waiting']);
    const machine = step('The questions that wait', 'completed', 'success');
    expect(states('in_progress', machine, step('Claude answers from the code, production and the logs', 'in_progress'))).toEqual(['done', 'running', 'waiting', 'waiting', 'waiting']);
    expect(states('completed', machine, step('Claude answers from the code, production and the logs', 'completed', 'failure'), step('Claude looks them up on the web', 'completed', 'skipped')))
      .toEqual(['done', 'failed', 'skipped', 'skipped', 'skipped']);
  });

  it('shows the web and the words only when Claude does them, and says when nothing started yet', () => {
    const asked = askLiveSaid(true, { run: run('in_progress'), stages: questionStages(run('in_progress'), job([step('The questions that wait', 'completed', 'success')])) }, '');
    expect(asked.stages.map((s) => s.words)).toEqual(['A GitHub machine gets ready', 'Claude reads your question and chooses the steps']);
    expect(askLiveSaid(false, null, '10:10 AM')).toMatchObject({ now: 'Claude starts on it at about 10:10 AM.', stages: [{ state: 'waiting' }, { state: 'waiting' }] });
    expect(askLiveSaid(true, null, '').now).toBe('');
    expect(askLiveSaid(true, { run: run('queued'), stages: [] }, '').now).toContain('another question first');
  });

  it('shows the steps Claude chose for the question, in place of the one that answers', () => {
    const answers = (state: string, conclusion: string | null = null) => job([step('The questions that wait', 'completed', 'success'), step('Claude answers from the code, production and the logs', state, conclusion)]);
    const plan = { kind: 'a question about cost.', steps: [{ words: 'Count the uploads', state: 'done' }, { words: 'Write the answer', state: 'running' }], at: null };
    const said = askLiveSaid(true, { run: run('in_progress'), stages: questionStages(run('in_progress'), answers('in_progress')), plan }, '');
    expect(said.kind).toBe('Claude reads this as a question about cost.');
    expect(said.stages.map((s) => s.words + ':' + s.state)).toEqual(['A GitHub machine gets ready:done', 'Count the uploads:done', 'Write the answer:running']);
    // Claude stopped with a step open: never shown as done.
    const failed = askLiveSaid(true, { run: run('completed'), stages: questionStages(run('completed'), answers('completed', 'failure')), plan }, '');
    expect(failed.stages.map((s) => s.state)).toEqual(['done', 'done', 'failed']);
  });

  it('is asked for by its time, with no issue', () => {
    const now = new Date().toISOString();
    expect(runAsk(new URLSearchParams({ question: '1', since: now }))).toEqual({ issue: null, card: null, since: Date.parse(now), run: null });
    expect(runAsk(new URLSearchParams({ question: '1', since: now, card: 'page:storage' }))).toMatchObject({ issue: null, card: 'page:storage' });
    expect(runAsk(new URLSearchParams({ question: '1', since: now, card: 'x' }))).toHaveProperty('error');
  });
});
