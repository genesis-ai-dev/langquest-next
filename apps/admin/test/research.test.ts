import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { ISSUE_LOGIC, ISSUE_SCRIPT } from '../src/pageIssues';
import { MERGE_CHECK_LOGIC, MERGE_CHECK_SCRIPT } from '../src/pageMergeChecks';
import { RESEARCH_LOGIC, RESEARCH_SCRIPT } from '../src/pageResearch';
import { RESEARCH_TEAM } from '../src/researchTeam';
import { researchAlerts, researchWaiting, type Research } from '../src/sources/ops';
import { SEND_LOGIC, SEND_SCRIPT } from '../src/pageSends';
import { ruled, ruledData, ruleFor, WAY_JS } from './ruled';
import type { IssueFacts, Ways } from '../../../server/issueWay';

/** The Research page (docs/research-team.md): the team's report of a day, its map and week, and one card for each thing found. */
type Row = Record<string, unknown>;
interface Way { why: string; tab: string; pill: [string, string] }
const logic = new Function(`${WAY_JS} ${RESEARCH_LOGIC}; return { researchWay, researchTabs, researchOrder, researchReport, researchDays, researchSays, choiceText, weekOf };`)() as {
  researchWay: (item: Row, notes: Row[] | null) => Way;
  researchTabs: (ways: Way[], chosen: string | null) => { count: Record<string, number>; tab: string };
  researchOrder: (items: Row[]) => Row[];
  researchReport: (reports: Row[], day: string | null) => Row | null;
  researchDays: (reports: Row[]) => string[];
  researchSays: (item: Row) => string;
  choiceText: (c: Row) => string;
  weekOf: (team: readonly object[]) => { day: string; beats: Row[] }[];
};

/** The drawing code with the page's helpers as plain stand-ins, as in issues.test.ts. */
const drawn = new Function(`
  ${WAY_JS}
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const when = (iso) => iso ? 'then' : 'never', num = String, stat = (v, l) => '<b>' + v + ' ' + l + '</b>', NOW = '', LAST_WEEK = '';
  const safeLink = (l) => String(l || '').startsWith('https://') ? l : '';
  const PR_URL = 'https://github.com/o/r/pull/', prLink = (p) => 'PR ' + p.number;
  const pictureStrip = (p) => p && p.length ? '<i>pictures</i>' : '';
  const detailParts = (t) => String(t || '').split('|'), cardId = (a) => a.kind, languageName = (c) => 'language ' + c;
  const cardLink = (x) => '<a href="' + x.link + '">Open</a>', vicon = (k) => '<i>' + k + '</i>';
  const FIX_STATE = { open: 'It merges itself.', working: 'Claude writes it.' }, ADMIN_LEVEL = { fails: 'bad' }, SUGGESTION_KINDS = { voice: 'Voice' };
  const document = { addEventListener() {}, getElementById() { return null; } };
  // The timeline (pageLineResearch.ts) is off here: the page shows its cards.
  const lnSwitch = () => '', lnOn = () => false, researchLine = () => '';
  // The page's state of taps (pageSends.ts), empty: nothing was sent from this page.
  let VIDEOS = null, results = {}, udata = null;
  const userIssuesData = () => udata;
  ${SEND_LOGIC}
  ${SEND_SCRIPT}
  const RESEARCH_TEAM = ${JSON.stringify(RESEARCH_TEAM)};
  ${MERGE_CHECK_LOGIC}
  ${MERGE_CHECK_SCRIPT}
  ${ISSUE_LOGIC}
  ${ISSUE_SCRIPT}
  ${RESEARCH_LOGIC}
  ${RESEARCH_SCRIPT}
  return { researchHtml, issues: (d) => { udata = d; } };
`)() as { researchHtml: (d: Row) => string; issues: (d: Row | null) => void };
/** Each item with the one rule's answer for its issue (ruled.ts). `asks`: the fact that the team wrote a choice for a person. */
const asks: Partial<IssueFacts> = { ask: true };
const draw = { ...drawn, researchHtml: (d: Row, prs: Row[] = [], more: Partial<IssueFacts> = asks) => drawn.researchHtml(ruledData(d, prs, { 'LAN-80': more })) };

const ask = { why: 'A package change waits for a developer.', choices: [{ label: 'Upgrade hono now', then: 'The fix team changes only hono.' }, { label: 'Wait', then: null }] };
const item = (over: Row = {}): Row => ({
  tag: 'hono-cookie-hole', title: 'A hole in hono lets a bad cookie stop the Worker', found: 'hono 4.6.1 reads cookies slowly.', why: 'One person can stop the Worker.',
  places: ['apps/web/worker/index.ts:88'], links: ['https://github.com/advisories/GHSA-aaaa'], steps: null, decision: 'recommend', action: 'ask',
  issue: 'LAN-80', issueUrl: 'https://linear.app/t/issue/LAN-80', handedAt: null, firstAt: '2026-11-20T13:40:00Z', at: '2026-11-21T13:40:00Z',
  beat: 'security', kind: 'vulnerability', severity: 'high', package: 'hono', from: '4.6.1', to: '4.6.5', deadline: null, ask, ...over
});
const report = (over: Row = {}): Row => ({
  day: '2026-11-21', at: '2026-11-21T14:10:00Z', runUrl: 'https://github.com/o/r/actions/runs/1', headline: 'One hole needs an upgrade.', summary: ['hono has a high hole.'],
  beats: [{ id: 'security', title: 'Security holes', model: 'sonnet', checked: '14 holes.', result: 'found', note: null }, { id: 'versions', title: 'New versions', model: 'haiku', checked: '22 packages.', result: 'clear', note: null }],
  lead: 'ok', minutes: 21.4, turns: 40, counts: { found: 1, recommended: 1, rejected: 0, watching: 0, toFix: 0, toAsk: 1 }, facts: { packages: 1200, advisories: 3, outdated: 22, actions: 14 }, ...over
});

describe('where a research item is', () => {
  it('waits on you for a choice, goes to the fix team once you chose, and shows a fix', () => {
    const way = (more: Partial<IssueFacts>, notes: Row[] = [], prs: Row[] = []) => logic.researchWay(ruled(item(), prs, notes, null, more), notes);
    expect(way(asks)).toEqual({ why: 'choice', tab: 'you', pill: ['Your choice', 'you'] });
    expect(way(asks, [{ state: 'waiting' }])).toEqual({ why: 'told', tab: 'team', pill: ['Claude acts next', 'claude'] });
    // Your message, sent a moment ago: the rule has not read it yet.
    expect(logic.researchWay(ruled(item(), [], [], null, asks), [{ state: 'waiting' }])).toMatchObject({ why: 'told', tab: 'team' });
    expect(way({ queue: 'research' })).toEqual({ why: 'queued', tab: 'team', pill: ['Waits on the fix team', ''] });
    expect(way({ tried: Date.now() / 1000 - 600 })).toMatchObject({ pill: ['The fix team has it', 'claude'] });
    expect(way({}, [], [{ number: 9, state: 'open', issues: ['LAN-80'], autoMerge: true }])).toMatchObject({ tab: 'team', pill: ['Merges when checks pass', 'claude'], pr: { number: 9 } });
    expect(way({}, [], [{ number: 9, state: 'open', issues: ['LAN-80'] }])).toMatchObject({ tab: 'you', pill: ['Fix waits on you', 'you'] });
    expect(way({ state: 'Deploying', type: 'started' })).toMatchObject({ tab: 'fixed', pill: ['Merged', 'done'] });
    expect(logic.researchWay(item({ decision: 'watch' }), null).tab).toBe('watch');
    expect(logic.researchWay(item({ decision: 'reject' }), null).tab).toBe('reject');
  });

  it('is fixed or closed with its issue, open with no guess when the rule could not be read, and the team\'s before it has an issue', () => {
    expect(logic.researchWay(item({ stands: 'fixed' }), [])).toMatchObject({ tab: 'fixed', pill: ['Fixed', 'done'] });
    expect(logic.researchWay(item({ stands: 'dropped' }), [])).toMatchObject({ tab: 'reject', pill: ['Closed with no fix', ''] });
    expect(logic.researchWay(item(), [])).toEqual({ why: '', tab: 'team', pill: ['Open', ''] });
    expect(logic.researchWay(item({ issue: null }), [])).toMatchObject({ tab: 'team', pill: ['Waits on the fix team', ''] });
  });

  it('opens the tab chosen while it holds an item, else the first that does', () => {
    const ways = [logic.researchWay(item({ decision: 'watch' }), null), logic.researchWay(item({ decision: 'reject' }), null)];
    expect(logic.researchTabs(ways, null)).toMatchObject({ tab: 'watch', count: { you: 0, watch: 1, reject: 1, all: 2 } });
    expect(logic.researchTabs(ways, 'reject').tab).toBe('reject');
    expect(logic.researchTabs(ways, 'you').tab).toBe('watch');
    expect(logic.researchTabs([], 'you').tab).toBe('all');
  });

  it('lists the worst first, then the newest', () => {
    const out = logic.researchOrder([item({ tag: 'a', severity: 'low' }), item({ tag: 'b', severity: 'critical' }), item({ tag: 'c', severity: 'low', firstAt: '2026-11-21T00:00:00Z' }), item({ tag: 'd', severity: null })]);
    expect(out.map((i) => i.tag)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('says the upgrade first, and nothing to do for a watched or rejected item', () => {
    expect(logic.researchSays(item())).toBe('Upgrade hono from 4.6.1 to 4.6.5.');
    expect(logic.researchSays(item({ package: null }))).toBe('');
    expect(logic.researchSays(item({ decision: 'watch' }))).toMatch(/^Nothing now/);
    expect(logic.choiceText(ask.choices[0]!)).toBe('I choose: Upgrade hono now. The fix team changes only hono.');
    expect(logic.choiceText(ask.choices[1]!)).toBe('I choose: Wait.');
  });
});

describe('the report of a day and the week', () => {
  it('takes the day picked, else the newest, and of two runs on a day the one with more subjects', () => {
    const reports = [report({ at: '2026-11-21T20:00:00Z', beats: [{ id: 'platform' }] }), report(), report({ day: '2026-11-20', headline: 'Clear.' })];
    expect(logic.researchReport(reports, null)?.headline).toBe('One hole needs an upgrade.');
    expect(logic.researchReport(reports, '2026-11-20')?.headline).toBe('Clear.');
    expect(logic.researchReport(reports, '2026-01-01')?.day).toBe('2026-11-21');
    expect(logic.researchReport([], null)).toBeNull();
    expect(logic.researchDays(reports)).toEqual(['2026-11-21', '2026-11-20']);
  });

  it('puts each weekly topic on its day, and the every-two-weeks ones on theirs', () => {
    const week = logic.weekOf(RESEARCH_TEAM);
    expect(week.map((d) => d.day)).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
    expect(week.filter((d) => d.beats.length).map((d) => d.day)).toEqual(['sun']);
    expect(week.at(-1)?.beats.map((b) => b.id)).toEqual(['security', 'offline', 'twins', 'code-security', 'pen-auth', 'pen-server', 'pen-web', 'data-safety', 'privacy']);
  });
});

describe('the Research page', () => {
  it('draws the headline, the map, the week, each scout and a card with choice buttons', () => {
    const html = draw.researchHtml({ items: [item()], reports: [report()], notes: {}, fixes: {} });
    expect(html).toContain('<h3>One hole needs an upgrade.</h3>');
    expect(html).toContain('1200 packages · 3 known holes · 22 with a new version');
    expect(html).toContain('<b>Only when a person starts them:</b> New versions, Package health');
    expect(html).toContain('What each topic team looked at');
    expect(html).toContain('3 · Topic teams, side by side');
    expect(html).toContain('even weeks');
    expect(html).toContain('Upgrade hono from 4.6.1 to 4.6.5.');
    expect(html).toContain('data-rchoice="LAN-80" data-text="I choose: Upgrade hono now. The fix team changes only hono."');
    expect(html).toContain('github.com/advisories');
    expect(html).toContain('The team took 21 minutes and 40 turns.');
  });

  it('shows no choice once an instruction was sent, and no buttons before the item has an issue', () => {
    expect(draw.researchHtml({ items: [item()], reports: [], notes: { 'LAN-80': [{ state: 'waiting', text: 'x' }] }, fixes: {} })).not.toContain('data-rchoice');
    expect(draw.researchHtml({ items: [item({ issue: null, issueUrl: null })], reports: [], notes: {}, fixes: {} })).not.toContain('data-rchoice');
  });

  it('says there is no report yet and still draws the week', () => {
    const html = draw.researchHtml({ items: [], reports: [], notes: {}, fixes: {} });
    expect(html).toContain('No report yet.');
    expect(html).toContain('Nothing found yet.');
    expect(html).toContain('Store and platform rules');
  });

  it('escapes what Claude wrote', () => {
    const html = draw.researchHtml({ items: [item({ title: '<img src=x onerror=alert(1)>' })], reports: [report({ headline: '<script>x</script>' })], notes: {}, fixes: {} });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>x');
  });

  it('shows the picture of the item\'s issue, which came with the user issues', () => {
    const picture = { say: 'Let’s say a stranger sends a bad cookie.', now: { scene: [], caption: 'The app stops.' }, fix: { scene: [], caption: 'The app goes on.' } };
    const html = (fixes: Row) => draw.researchHtml({ items: [item()], reports: [], notes: {}, fixes });
    expect(html({})).not.toContain('dw-pair');
    draw.issues({ pictures: { 'LAN-80': { picture, open: true } } });
    expect(html({})).toMatch(/<b>Today<.*The app stops\..*<b>What should happen<.*The app goes on\./);
    expect(html({ 'LAN-80': { decision: 'waits', reason: 'review', pr: 9 } })).toContain('<b>With the fix</b>');
    draw.issues(null);
  });

  it('is in the page', async () => {
    const html = await page({ supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain('function researchHtml(raw)');
    expect(html).toContain('const RESEARCH_TEAM = [');
  });
});

describe('the lines the research team adds', () => {
  const r = (over: Partial<Research> = {}): Research => ({ items: [], lastAt: null, reports: [], notes: {}, fixes: {}, ...over });
  const it0 = item() as unknown as Research['items'][number];
  const fresh = report({ at: new Date().toISOString() }) as unknown as NonNullable<Research['reports']>[number];

  it('says a serious hole and a choice that waits, and nothing once it is fixed or told', () => {
    const ways = (prs: Row[], notes: Row[] = []): Ways => ({ 'LAN-80': ruleFor(item(), prs, notes, null, asks)! });
    expect(researchAlerts(r({ items: [it0], reports: [fresh] }), ways([])).map((a) => [a.key, a.level])).toEqual([['research-security-hole', 'problem'], ['research-waits', 'watch']]);
    expect(researchAlerts(r({ items: [it0], reports: [fresh] }), ways([{ number: 9, state: 'open', issues: ['LAN-80'], autoMerge: true }]))).toEqual([]);
    expect(researchWaiting(r({ items: [it0] }), ways([]))).toHaveLength(1);
    expect(researchWaiting(r({ items: [it0] }), ways([], [{ state: 'waiting' }]))).toEqual([]);
    // A hole that nobody could say anything about is still a hole.
    expect(researchAlerts(r({ items: [it0], reports: [fresh] })).map((a) => a.key)).toEqual(['research-security-hole']);
  });

  it('says the team stopped when its newest report is older than 8 days, and nothing before its first', () => {
    const old = { ...fresh, at: new Date(Date.now() - 8.1 * 86_400_000).toISOString() };
    expect(researchAlerts(r({ reports: [old] })).map((a) => a.key)).toEqual(['research-stopped']);
    expect(researchAlerts(r({ reports: [] }))).toEqual([]);
    expect(researchAlerts(r({ reports: [fresh] }))).toEqual([]);
  });
});
