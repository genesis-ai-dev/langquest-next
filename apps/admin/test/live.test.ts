import { describe, expect, it } from 'vitest';
import { ISSUE_LOGIC, ISSUE_SCRIPT } from '../src/pageIssues';
import { MERGE_CHECK_LOGIC, MERGE_CHECK_SCRIPT } from '../src/pageMergeChecks';
import { LIVE_LOGIC, LIVE_SCRIPT } from '../src/pageLive';
import { REPORT_LOGIC, REPORT_MARKS_SCRIPT, REPORT_SCRIPT } from '../src/pageReports';
import { SEND_LOGIC, SEND_SCRIPT } from '../src/pageSends';
import { readFileSync } from 'node:fs';
import { WAY_JS } from './ruled';
import { pickRun, planOf, runAsk, runStages, stageOf, WORK_STEPS } from '../src/sources/claudeRun';

/** Claude's run live on a card (docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md). */
type Row = Record<string, unknown>;
interface Said { head: string; kind: string; now: string; stages: { key: string; words: string; state: string }[]; ended: boolean; failed: boolean }
const logic = new Function(`${LIVE_LOGIC}; return { spanSaid, runIdOf, liveWanted, liveSaid };`)() as {
  spanSaid: (ms: number) => string;
  runIdOf: (url: unknown) => string | null;
  liveWanted: (n: Row | null, now?: number) => boolean;
  liveSaid: (n: Row, started: boolean, run: Row | null, nextWatch: string) => Said;
};

const job = (name: string, status: string, conclusion: string | null, steps: Row[] = []) =>
  ({ name, status, conclusion, started_at: status === 'queued' ? null : '2026-12-08T03:10:00Z', completed_at: status === 'completed' ? '2026-12-08T03:20:00Z' : null, steps }) as never;
const step = (name: string, status: string, conclusion: string | null = null) => ({ name, status, conclusion, started_at: null, completed_at: null });

describe('the run of an instruction, read from GitHub (sources/claudeRun.ts)', () => {
  it('knows which jobs work on the issue', () => {
    expect(stageOf({ name: 'watch' }, 'LAN-1')).toBe('watch');
    expect(stageOf({ name: 'fix (LAN-1)' }, 'LAN-1')).toBe('fix');
    expect(stageOf({ name: 'open (LAN-1)' }, 'LAN-1')).toBe('open');
    expect(stageOf({ name: 'fix (LAN-2)' }, 'LAN-1')).toBeNull();
    expect(stageOf({ name: 'follow' }, 'LAN-1')).toBeNull();
    expect(stageOf({ name: 'research' }, 'LAN-1')).toBeNull();
  });

  it('tells each stage, and the step a running job is at, past the steps every job has', () => {
    const stages = runStages([
      job('watch', 'completed', 'success'),
      job('fix (LAN-2)', 'completed', 'success'),
      job('fix (LAN-1)', 'in_progress', null, [step('Set up job', 'completed', 'success'), step('The issue, and what came with it', 'completed', 'success'),
        step('The issue manager writes a fix', 'in_progress'), step('Post Run actions/checkout@x', 'queued')])
    ], 'LAN-1', false);
    expect(stages.map((s) => [s.key, s.state, s.now])).toEqual([
      ['watch', 'done', null], ['fix', 'running', 'The issue manager writes a fix'], ['check', 'waiting', null],
      ['picture', 'waiting', null], ['vet', 'waiting', null], ['open', 'waiting', null]
    ]);
    expect(stages[1]!.endedAt).toBeNull();
    // Once the run ended, a stage that never got a job was not needed; a job that failed says so.
    const ended = runStages([job('watch', 'completed', 'success'), job('fix (LAN-1)', 'completed', 'failure'), job('check (LAN-1)', 'completed', 'skipped')], 'LAN-1', true);
    expect(ended.map((s) => s.state)).toEqual(['done', 'failed', 'skipped', 'skipped', 'skipped', 'skipped']);
  });

  it('calls a stage not needed when its work step did not run: a message that changed no code', () => {
    const skipped = (name: string) => step(name, 'completed', 'skipped');
    const did = (name: string) => step(name, 'completed', 'success');
    const question = runStages([
      job('watch', 'completed', 'success'), job('fix (LAN-1)', 'completed', 'success'),
      job('check (LAN-1)', 'completed', 'success', [did('Is there a patch, or a probe'), skipped('Typecheck'), skipped("The manager's probe")]),
      job('picture (LAN-1)', 'completed', 'success', [did('Are there steps to a screen'), skipped('The screen without the change')]),
      job('vet (LAN-1)', 'completed', 'success', [did('Is a review needed'), skipped('The reviewer reads the change')]),
      job('open (LAN-1)', 'completed', 'success', [did('The gate, then the pull request, linked on the issue')])
    ], 'LAN-1', true);
    expect(question.map((s) => s.state)).toEqual(['done', 'done', 'skipped', 'skipped', 'skipped', 'skipped']);
    const change = runStages([
      job('check (LAN-1)', 'completed', 'success', [did('Typecheck')]), job('vet (LAN-1)', 'completed', 'success', [did('The reviewer reads the change')]),
      job('open (LAN-1)', 'completed', 'success', [did('The gate, then the pull request, linked on the issue')])
    ], 'LAN-1', true);
    expect(change.map((s) => s.state)).toEqual(['skipped', 'skipped', 'done', 'skipped', 'done', 'done']);
  });

  it('names work steps the workflow has', () => {
    const workflow = String(readFileSync('.github/workflows/user-issues.yml', 'utf8'));
    const names = [...workflow.matchAll(/^\s+- name: (.+)$/gm)].map((m) => m[1]!.trim());
    for (const re of Object.values(WORK_STEPS)) expect(names.some((x) => re!.test(x)), String(re)).toBe(true);
    expect(names).toContain('Typecheck');
  });

  it('takes Claude\'s steps from the database only in their shape', () => {
    expect(planOf(null)).toBeNull();
    expect(planOf({ kind: 'a question', steps: [] })).toBeNull();
    expect(planOf({ kind: 'a question', steps: [{ words: 'Answer', state: 'done' }, { words: 'x', state: 'maybe' }, 'no'], at: '2026-12-14T17:00:00Z' }))
      .toEqual({ kind: 'a question', steps: [{ words: 'Answer', state: 'done' }], at: '2026-12-14T17:00:00Z' });
  });

  it('finds the run the Worker started for the send, not a scheduled one that began just before it', () => {
    const since = Date.parse('2026-12-08T03:09:03Z');
    const run = (id: number, at: string, event: string) => ({ id, html_url: 'u' + id, status: 'in_progress', conclusion: null, created_at: at, event });
    expect(pickRun([run(1, '2026-12-08T03:08:40Z', 'schedule'), run(2, '2026-12-08T03:09:05Z', 'workflow_dispatch')], since)!.id).toBe(2);
    expect(pickRun([run(1, '2026-12-08T03:08:40Z', 'schedule')], since)).toBeNull();
    // Without a run started at once (no token on the Worker), the next scheduled run takes it.
    expect(pickRun([run(3, '2026-12-08T03:15:02Z', 'schedule')], since)!.id).toBe(3);
    expect(pickRun([run(4, '2026-12-08T03:07:00Z', 'workflow_dispatch')], since)).toBeNull();
  });

  it('takes only an issue, a time in the last 6 hours, and a run number', () => {
    const q = (s: string) => runAsk(new URLSearchParams(s));
    const now = new Date().toISOString();
    expect(q('issue=LAN-12&since=' + now)).toEqual({ issue: 'LAN-12', card: null, since: Date.parse(now), run: null });
    expect(q('issue=LAN-12&since=' + now + '&run=47976516050')).toMatchObject({ run: 47976516050 });
    expect(q('issue=lan-12&since=' + now)).toHaveProperty('error');
    expect(q('issue=LAN-12&since=2020-01-01T00:00:00Z')).toHaveProperty('error');
    expect(q('issue=LAN-12&since=' + now + '&run=1;2')).toHaveProperty('error');
  });
});

describe('what the card says while Claude works (pageLive.ts)', () => {
  const n = (over: Row = {}): Row => ({ at: new Date().toISOString(), state: 'waiting', ...over });
  const run = (status: string, stages: Row[]) => ({ run: { id: 1, url: 'https://github.com/o/r/actions/runs/1', status, conclusion: null, createdAt: new Date().toISOString() }, stages });

  it('counts time in minutes and seconds', () => {
    expect(logic.spanSaid(4000)).toBe('4 s');
    expect(logic.spanSaid(185000)).toBe('3 min 05 s');
    expect(logic.spanSaid(3720000)).toBe('1 h 02 min');
    expect(logic.runIdOf('https://github.com/o/r/actions/runs/47976516050')).toBe('47976516050');
    expect(logic.runIdOf(null)).toBeNull();
  });

  it('follows an instruction only while Claude owes its answer, for 2 hours', () => {
    expect(logic.liveWanted(n())).toBe(true);
    expect(logic.liveWanted(n({ state: 'working' }))).toBe(true);
    expect(logic.liveWanted(n({ state: 'answered' }))).toBe(false);
    expect(logic.liveWanted(n({ at: new Date(Date.now() - 3 * 3600000).toISOString() }))).toBe(false);
  });

  it('says that Claude got the words at once, then what its run does', () => {
    expect(logic.liveSaid(n(), true, null, 'at about 5:15 AM')).toMatchObject({ head: 'Claude got your words', now: 'Claude\'s run starts. This takes about a minute.', stages: [] });
    expect(logic.liveSaid(n(), false, null, 'at about 5:15 AM').now).toBe('Claude reads them at the next run of the watch, at about 5:15 AM.');
    const working = logic.liveSaid(n(), true, run('in_progress', [{ key: 'watch', state: 'done' }, { key: 'fix', state: 'running', now: 'The issue manager writes a fix' }, { key: 'check', state: 'waiting' }]), '');
    expect(working.now).toBe('Claude works on it now.');
    // Before Claude chose its steps: only that it reads the words; the stages after it wait out of view.
    expect(working.stages.map((s) => s.words)).toEqual(['Claude gets your words', 'Claude reads your words and chooses the steps']);
    expect(logic.liveSaid(n(), true, run('queued', [{ key: 'watch', state: 'waiting' }]), '').now).toBe('Claude\'s run waits for a free machine on GitHub.');
    expect(logic.liveSaid(n(), true, run('completed', [{ key: 'watch', state: 'done' }]), '')).toMatchObject({ ended: true, now: 'The run ended. Claude\'s answer shows here in a moment.' });
    expect(logic.liveSaid(n(), true, run('in_progress', [{ key: 'fix', state: 'failed' }]), 'at about 5:30 AM').now)
      .toBe('A step failed: claude reads your words and chooses the steps. Claude tries again at the next run of the watch, at about 5:30 AM.');
  });

  it('shows the steps Claude chose for a question, and no code steps (LAN-385, 2026-12-14)', () => {
    const plan = { kind: 'a question.', steps: [{ words: 'Read the code that deletes the old rows', state: 'done' }, { words: 'Answer the question', state: 'running' }] };
    const asked = logic.liveSaid(n(), true, { ...run('in_progress', [{ key: 'watch', state: 'done' }, { key: 'fix', state: 'running' }, { key: 'check', state: 'waiting' },
      { key: 'picture', state: 'waiting' }, { key: 'vet', state: 'waiting' }, { key: 'open', state: 'waiting' }]), plan }, '');
    expect(asked.kind).toBe('Claude reads this as a question.');
    expect(asked.stages.map((s) => [s.words, s.state])).toEqual([['Claude gets your words', 'done'], ['Read the code that deletes the old rows', 'done'], ['Answer the question', 'running']]);
    // The run ended with no change: the stages after Claude's were not needed, and do not show.
    const done = logic.liveSaid(n(), true, { ...run('completed', [{ key: 'watch', state: 'done' }, { key: 'fix', state: 'done' }, { key: 'check', state: 'skipped' }, { key: 'open', state: 'skipped' }]),
      plan: { ...plan, steps: [plan.steps[0], { words: 'Answer the question', state: 'done' }] } }, '');
    expect(done.stages.map((s) => s.words)).toEqual(['Claude gets your words', 'Read the code that deletes the old rows', 'Answer the question']);
    // A change: the tests, the second Claude and the pull request show as they run.
    const change = logic.liveSaid(n(), true, { ...run('in_progress', [{ key: 'watch', state: 'done' }, { key: 'fix', state: 'done' }, { key: 'check', state: 'done' }, { key: 'vet', state: 'running' }, { key: 'open', state: 'waiting' }]),
      plan: { kind: 'a change to the draft fix', steps: [{ words: 'Change the wait in the model', state: 'done' }] } }, '');
    expect(change.stages.map((s) => s.words)).toEqual(['Claude gets your words', 'Change the wait in the model', 'The tests run on the change', 'A second Claude reads the change']);
    // A step Claude left open when its job ended is not shown as done; the one that ran when the job failed failed.
    const left = logic.liveSaid(n(), true, { ...run('in_progress', [{ key: 'fix', state: 'done' }]), plan: { kind: null, steps: [{ words: 'Answer', state: 'running' }] } }, '');
    expect(left.stages[0]).toMatchObject({ state: 'left' });
    expect(left.kind).toBe('');
    const broke = logic.liveSaid(n(), true, { ...run('in_progress', [{ key: 'fix', state: 'failed' }]), plan: { kind: null, steps: [{ words: 'Answer', state: 'running' }] } }, 'at 5');
    expect(broke.now).toBe('A step failed: answer. Claude tries again at the next run of the watch, at 5.');
  });
});

/**
 * The page's own reads of the runs (LIVE_SCRIPT liveRead), on a page whose cards wait for Claude, with the
 * page's helpers as stand-ins: `api` answers /ops/api/run as the Worker does and counts the calls.
 */
const livePage = (cards: Row[], runStatus: () => string) => new Function('cards', 'runStatus', `
  const esc = (s) => String(s ?? '');
  const userIssuesData = () => ({ notes: {} });
  const sendClock = () => '', watchSaid = () => 'soon', holdFree = () => {}, outLink = (u, t) => t;
  const calls = [];
  const api = async (path) => {
    calls.push(path);
    return { run: { id: 1, url: 'https://github.com/o/r/actions/runs/1', status: runStatus(), conclusion: null, createdAt: '2026-12-21T14:30:00Z' }, stages: [], plan: null, readAt: '' };
  };
  const reread = async () => {};
  const els = cards.map((d) => ({ dataset: d, innerHTML: '' }));
  const document = { visibilityState: 'visible', getElementById: () => null, querySelectorAll: () => els, addEventListener() {} };
  ${LIVE_LOGIC}
  ${LIVE_SCRIPT}
  return { liveRead, calls };
`)(cards, runStatus) as { liveRead: () => Promise<void>; calls: string[] };

describe('the page reads a run from GitHub only while it runs (LAN-327)', () => {
  // 13 instructions sent in 15 minutes, as an admin did on 2026-12-21, each with the run the Worker started.
  const cards = Array.from({ length: 13 }, (_, i) => ({ live: 'LAN-' + (500 + i), since: new Date(Date.parse('2026-12-21T14:28:00Z') + i * 70_000).toISOString(), run: String(50823824500 + i), started: '1' }));
  const twoHours = 2 * 3600 / 10;

  it('stops reading a run once the run ended, though the card still waits for Claude\'s answer', async () => {
    const page = livePage(cards, () => 'completed');
    for (let tick = 0; tick < twoHours; tick++) await page.liveRead();
    // Each read is two calls to GitHub: on 2026-12-21 the page read each ended run each 10 seconds until the card's 2 hours ran out.
    expect(page.calls).toHaveLength(13);
  });

  it('reads a run each 10 seconds while it runs, and stops when it ends', async () => {
    let status = 'in_progress';
    const page = livePage(cards.slice(0, 1), () => status);
    for (let tick = 0; tick < 30; tick++) await page.liveRead();
    expect(page.calls).toHaveLength(30);
    status = 'completed';
    for (let tick = 0; tick < 30; tick++) await page.liveRead();
    expect(page.calls).toHaveLength(31);
    expect(page.calls[0]).toBe('/ops/api/run?issue=LAN-500&since=2026-12-21T14%3A28%3A00.000Z&run=50823824500');
  });
});

/** The User reports page drawn with the page's helpers as plain stand-ins (as in issues.test.ts). */
const draw = new Function(`
  ${WAY_JS}
  const ruleOf = (id) => (udata && udata.ways && udata.ways[id]) || null;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const when = (iso) => iso ? 'then' : 'never', num = String, stat = () => '', NOW = '', LAST_WEEK = '', countOf = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const safeLink = (l) => String(l || '').startsWith('https://') ? l : '';
  const PR_URL = 'https://github.com/o/r/pull/', prLink = (p) => 'PR ' + p.number, cardHref = (g, id) => '#g/' + g + '/' + id;
  const pictureStrip = () => '', detailParts = (t) => String(t || '').split('|'), cardId = (a) => a.kind, languageName = (c) => c;
  const cardLink = () => '', vicon = () => '', FIX_STATE = {}, ADMIN_LEVEL = {}, SUGGESTION_KINDS = {};
  const document = { addEventListener() {}, getElementById() { return null; } };
  let VIDEOS = null, results = {}, udata = null, fixData = null;
  const userIssuesData = () => udata;
  // As pageFixes.ts: an issue's row with the one rule's answer.
  const ruled = (r) => (r && udata && udata.ways && udata.ways[r.issue] ? { ...r, way: udata.ways[r.issue] } : r);
  const claimTag = () => '', claimButton = () => '', closeButton = () => '';
  const mineClaims = () => null;
  // The timeline (pageIssueLine.ts) has tests of its own (issueLine.test.ts): the page shows the cards.
  const ilMode = 'cards', ilSwitch = () => '', ilFrame = () => '';
  let ilIssues = [], ilMarked = 0, ilTab = 'all';
  ${SEND_LOGIC}
  ${SEND_SCRIPT}
  ${MERGE_CHECK_LOGIC}
  ${MERGE_CHECK_SCRIPT}
  ${ISSUE_LOGIC}
  ${ISSUE_SCRIPT}
  ${REPORT_LOGIC}
  ${REPORT_MARKS_SCRIPT}
  ${REPORT_SCRIPT}
  return { userReportsHtml, data: (d) => { udata = d; }, SENDS };
`)() as { userReportsHtml: (d: Row) => string; data: (d: Row | null) => void; SENDS: Map<string, Row> };

describe('a report card talks with Claude in place', () => {
  const report: Row = { id: 'f1', at: '2026-12-05T00:57:00Z', kind: 'bug', says: 'No Study step.', verdict: 'filed', issue: 'LAN-383', issueUrl: 'https://linear.app/t/issue/LAN-383',
    title: 'Exodus shows no Study step', closedAt: null, priority: null, screenshot: true, picture: false };
  const issues = { issues: [{ issue: 'LAN-383', keys: ['feedback:f1'], title: 'Exodus shows no Study step', firstAt: '2026-12-05T00:57:00Z', closedAt: null }] };

  it('has the box, the words sent and the screenshot on the report itself', () => {
    draw.data({ ...issues, notes: { 'LAN-383': [] } });
    const html = draw.userReportsHtml({ reports: [report], test: 0 });
    expect(html).toContain('<textarea id="uin-rp-LAN-383"');
    expect(html).toContain('data-uinote="LAN-383">Send to Claude</button>');
    expect(html).not.toContain('>Tell Claude what to do</a>');
    expect(html).toContain('<a class="ilink" href="#g/userissues/LAN-383">Its card on User issues</a>');
    expect(html).toContain('<img alt="" loading="lazy" data-feedpic="f1" data-what="screenshot"><span class="cap">Before</span>');
    expect(html).not.toContain('Show screenshot');
    // A message sent from the page shows on the report at once, before the server holds it.
    draw.SENDS.set('issue:LAN-383', { key: 'issue:LAN-383', text: 'Say it on the screen.', at: Date.now(), state: 'sent' });
    const sent = draw.userReportsHtml({ reports: [report], test: 0 });
    expect(sent).toContain('<p class="said you wait">Say it on the screen.</p>');
    expect(sent).toContain('Claude got your words');
    expect(sent).toContain('<span class="ipill claude"><i class="tdot" aria-hidden="true"></i>Claude reads your message</span>');
    draw.SENDS.clear();
    // With nothing sent, the card says what the one rule says of its issue (server/issueWay.ts), as its card on User issues.
    draw.data({ ...issues, notes: {}, ways: { 'LAN-383': { stage: 'answer', who: 'person', why: 'choice' } } });
    expect(draw.userReportsHtml({ reports: [report], test: 0 })).toContain('<span class="ipill you">You</span>');
    draw.data(null);
  });

  it('draws what the person sent, and the watch wrote of it, as text (LAN-503)', () => {
    const tag = (field: string) => `'"><x-${field}>`;
    const sent: Row = { ...report, title: null, says: tag('says'), screen: tag('screen'), os: tag('os'), problem: tag('problem'), known: tag('known'), solution: tag('solution'), note: tag('note') };
    const html = draw.userReportsHtml({ reports: [
      { ...sent, id: 'r1' },
      { ...sent, id: 'r2', issue: null, verdict: 'noise' },
      { ...sent, id: 'r3', closedAt: '2026-12-06T00:00:00Z', state: 'Canceled' },
      { ...sent, id: 'r4', title: tag('title'), says: `${tag('says.first')}\n${tag('says.rest')}` }
    ], test: 0 });
    expect(html.match(/<x-[^>]*>/g) ?? []).toEqual([]);
    for (const f of ['says', 'screen', 'os', 'problem', 'known', 'solution', 'note', 'title', 'says.rest']) expect(html).toContain(`&#60;x-${f}&#62;`);
  });

  it('shows only what the person sent on a report with no issue', () => {
    const html = draw.userReportsHtml({ reports: [{ ...report, issue: null, verdict: 'noise', kind: 'bug' }], test: 0 });
    expect(html).toContain('<span class="cap">Sent</span>');
    expect(html).not.toContain('<span class="cap">After</span>');
    expect(html).not.toContain('class="tell"');
  });
});
