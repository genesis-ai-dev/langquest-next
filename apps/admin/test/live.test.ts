import { describe, expect, it } from 'vitest';
import { ISSUE_LOGIC, ISSUE_SCRIPT } from '../src/pageIssues';
import { LIVE_LOGIC } from '../src/pageLive';
import { REPORT_LOGIC, REPORT_SCRIPT } from '../src/pageReports';
import { SEND_LOGIC, SEND_SCRIPT } from '../src/pageSends';
import { pickRun, runAsk, runStages, stageOf } from '../src/sources/claudeRun';

/** Claude's run live on a card (docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md). */
type Row = Record<string, unknown>;
interface Said { head: string; now: string; stages: { key: string; words: string; state: string }[]; ended: boolean; failed: boolean }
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
    expect(q('issue=LAN-12&since=' + now)).toEqual({ issue: 'LAN-12', since: Date.parse(now), run: null });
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
    expect(working.stages.map((s) => s.words)).toEqual(['Claude reads your words', 'Claude finds the cause and changes the code', 'The tests run on the change']);
    expect(logic.liveSaid(n(), true, run('queued', [{ key: 'watch', state: 'waiting' }]), '').now).toBe('Claude\'s run waits for a free machine on GitHub.');
    expect(logic.liveSaid(n(), true, run('completed', [{ key: 'watch', state: 'done' }]), '')).toMatchObject({ ended: true, now: 'The run ended. Claude\'s answer shows here in a moment.' });
    expect(logic.liveSaid(n(), true, run('in_progress', [{ key: 'fix', state: 'failed' }]), 'at about 5:30 AM').now)
      .toBe('A stage failed: claude finds the cause and changes the code. Claude tries again at the next run of the watch, at about 5:30 AM.');
  });
});

/** The User reports page drawn with the page's helpers as plain stand-ins (as in issues.test.ts). */
const draw = new Function(`
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const when = (iso) => iso ? 'then' : 'never', num = String, stat = () => '', NOW = '', LAST_WEEK = '', countOf = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const safeLink = (l) => String(l || '').startsWith('https://') ? l : '';
  const PR_URL = 'https://github.com/o/r/pull/', prLink = (p) => 'PR ' + p.number, cardHref = (g, id) => '#g/' + g + '/' + id;
  const pictureStrip = () => '', detailParts = (t) => String(t || '').split('|'), cardId = (a) => a.kind, languageName = (c) => c;
  const cardLink = () => '', vicon = () => '', FIX_STATE = {}, ADMIN_LEVEL = {}, SUGGESTION_KINDS = {};
  const document = { addEventListener() {}, getElementById() { return null; } };
  let VIDEOS = null, results = {}, udata = null, fixData = null;
  const userIssuesData = () => udata;
  const claimTag = () => '', claimButton = () => '', closeButton = () => '';
  const mineClaims = () => null;
  ${SEND_LOGIC}
  ${SEND_SCRIPT}
  ${ISSUE_LOGIC}
  ${ISSUE_SCRIPT}
  ${REPORT_LOGIC}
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
    expect(sent).toContain('<span class="ipill claude">Claude acts next</span>');
    draw.SENDS.clear();
    draw.data(null);
  });

  it('shows only what the person sent on a report with no issue', () => {
    const html = draw.userReportsHtml({ reports: [{ ...report, issue: null, verdict: 'noise', kind: 'bug' }], test: 0 });
    expect(html).toContain('<span class="cap">Sent</span>');
    expect(html).not.toContain('<span class="cap">After</span>');
    expect(html).not.toContain('class="tell"');
  });
});
