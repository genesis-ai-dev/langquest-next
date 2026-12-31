import { describe, expect, it, vi } from 'vitest';
import { page } from '../src/page';
import { ISSUE_LOGIC, ISSUE_SCRIPT } from '../src/pageIssues';
import { MERGE_CHECK_LOGIC, MERGE_CHECK_SCRIPT } from '../src/pageMergeChecks';
import { SEND_LOGIC, SEND_SCRIPT } from '../src/pageSends';
import { ruled, ruledData, WAY_JS } from './ruled';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

interface Way { tab: string; pill: string; level: string; at: number; pr: { number: number } | null; claude?: boolean }
type Row = Record<string, unknown>;
const pure = new Function(`${WAY_JS} ${ISSUE_LOGIC}; return { saidHtml, issueSource, issueWay, issueTabs, claimedWay, videoWay, noteSaid, fixFor, fixSaid, planSaid, FIX_REASON, ISSUE_STEPS, VIDEO_STEPS };`)() as {
  saidHtml: (text: string) => string;
  issueSource: (keys: string[]) => string;
  issueWay: (r: Row, prs: Row[] | null, notes?: Row[] | null, fix?: Row | null) => Way;
  fixFor: (fix: Row | null, pr: Row | null) => Row | null;
  fixSaid: (fix: Row, merged: boolean) => { decision: [string, string]; reasons: [string, string][]; manager: string };
  planSaid: (plan: Row, now?: number) => { next: string; when: string; steps: string } | null;
  FIX_REASON: Record<string, string>;
  noteSaid: (n: Row) => string;
  issueTabs: (ways: { tab: string; claude?: boolean; mine?: boolean }[], chosen: string | null) => { count: Record<string, number>; tab: string };
  claimedWay: (way: { tab: string }, issue: string | null, claims: Record<string, { mine: boolean }> | null) => { tab: string; mine?: boolean };
  videoWay: (a: Row) => { at: number; steps?: [string, string][] };
  ISSUE_STEPS: [string, string][]; VIDEO_STEPS: [string, string][];
};
/** The page's words for the one rule's answer (ruled.ts). */
const logic = { ...pure, issueWay: (r: Row, prs: Row[] | null, notes?: Row[] | null, fix?: Row | null) => pure.issueWay(ruled(r, prs, notes, fix), prs, notes, fix) };

/** The drawing code with the page's helpers as plain stand-ins, so a card's words can be read without a browser. */
const drawn = new Function(`
  ${WAY_JS}
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const when = (iso) => iso ? 'then' : 'never', num = String, stat = () => '', NOW = '', LAST_WEEK = '';
  const safeLink = (l) => String(l || '').startsWith('https://') ? l : '';
  const PR_URL = 'https://github.com/o/r/pull/', prLink = (p) => 'PR ' + p.number;
  const FACE_PICS = 2, pictureStrip = (p) => p && p.length ? '<i>pictures</i>' : '', cardPics = (a) => pictureStrip(a.pictures);
  const detailParts = (t) => String(t || '').split('|'), cardId = (a) => a.kind, languageName = (c) => 'language ' + c;
  const cardLink = (x) => '<a href="' + x.link + '">Open</a>', vicon = (k) => '<i>' + k + '</i>';
  // The link to a video on YouTube (pageVideos.ts) has tests of its own (videoPage.test.ts): no video is on YouTube here.
  const youtubeOf = () => null, ytLink = (href, html) => html, filmTags = () => '';
  const FIX_STATE = { open: 'It merges itself.', working: 'Claude writes it.' }, ADMIN_LEVEL = { fails: 'bad' }, SUGGESTION_KINDS = { voice: 'Voice' };
  const document = { addEventListener() {}, getElementById() { return null; } };
  // The page's state of taps (pageSends.ts), empty: nothing was sent from this page.
  let VIDEOS = null, results = {}, udata = null;
  const userIssuesData = () => udata;
  // A claim on the issue (pageMine.ts) has tests of its own (mine.test.ts): only the claims the tab Claimed by you reads.
  const claimTag = () => "", claimButton = () => "", closeButton = () => "";
  let claims = null;
  const mineClaims = () => claims;
  // The timeline (pageIssueLine.ts) has tests of its own (issueLine.test.ts): the page shows the cards.
  const ilMode = 'cards', ilSwitch = () => '', ilFrame = () => '';
  let ilIssues = [], ilMarked = 0, ilTab = 'all';
  ${SEND_LOGIC}
  ${SEND_SCRIPT}
  let fixData = null;
  ${MERGE_CHECK_LOGIC}
  ${MERGE_CHECK_SCRIPT}
  ${ISSUE_LOGIC}
  ${ISSUE_SCRIPT}
  return { adminCard, userIssuesHtml, fixes: (f) => { fixData = f; }, claims: (c) => { claims = c; }, markStart, issueWaits, data: (d) => { udata = d; }, issueOpen };
`)() as { adminCard: (a: Row) => string; userIssuesHtml: (d: Row) => string; fixes: (f: unknown) => void; claims: (c: Record<string, { mine: boolean }> | null) => void; markStart: (key: string, run: string) => void; issueWaits: () => boolean; data: (d: Row | null) => void; issueOpen: Set<string> };
let listed: Row[] | null = null;
const draw = {
  ...drawn,
  fixes: (f: unknown) => { listed = (f as { data?: { prs?: Row[] } } | null)?.data?.prs ?? null; drawn.fixes(f); },
  userIssuesHtml: (d: Row) => drawn.userIssuesHtml(ruledData(d, listed))
};

const issue = (over: Row = {}): Row => ({
  issue: 'LAN-9', issueUrl: 'https://linear.app/t/issue/LAN-9', title: 'A thing fails', verdict: 'filed', state: 'Todo', closedAt: null,
  fixedBy: null, fixedAt: null, keys: ['error:TypeError:library'], people: 2, firstAt: '2026-11-10T00:00:00Z', lookedAt: '2026-11-17T00:00:00Z', ...over
});
const pr = (number: number, state: 'open' | 'merged', issues: string[], mergedAt: string | null = null): Row => ({ number, title: 'A fix', url: 'https://github.com/o/r/pull/' + number, state, mergedAt, issues });

describe('where a user issue is', () => {
  it('names where the watch found it from its first key', () => {
    expect(logic.issueSource(['error:TypeError:x'])).toBe('Phones and browsers');
    expect(logic.issueSource(['transfer:down:http_500'])).toBe('Phones and browsers');
    expect(logic.issueSource(['job:projection:stopped'])).toBe('Server jobs');
    expect(logic.issueSource(['worker:/api/agent:5xx'])).toBe('Web traffic');
    expect(logic.issueSource(['feedback:abc'])).toBe('A person sent it');
    expect(logic.issueSource(['ops:backup-late'])).toBe('The ops dashboard');
    expect(logic.issueSource([])).toBe('');
    expect(logic.issueSource(['other:x'])).toBe('');
  });

  it('keeps "A person sent it" when the report is not the first key', () => {
    // Keys come sorted: a report added to an issue filed for a phone's records sorts after "expected:".
    expect(logic.issueSource(['expected:sources offline: download:TypeError:other', 'feedback:3f23', 'transfer:down:source:failOther'])).toBe('A person sent it');
    expect(logic.issueSource(['audio:play:fail', 'feedback:abc'])).toBe('A person sent it');
  });

  it('waits on a person only when a pull request that names it is open', () => {
    expect(logic.issueWay(issue(), [])).toMatchObject({ tab: 'nofix', pill: 'No fix yet', at: 3, pr: null });
    expect(logic.issueWay(issue(), [pr(7, 'open', ['LAN-8'])])).toMatchObject({ tab: 'nofix' });
    expect(logic.issueWay(issue(), [pr(7, 'open', ['LAN-9'])])).toMatchObject({ tab: 'you', pill: 'Waits on you', level: 'you', at: 4, pr: { number: 7 } });
  });

  // Caleb Koster, 2026-12-27: five issues had the pill "Gone from the page" on Waits on you. Two waited on his answer,
  // three on Claude, and nothing said which.
  it('says who acts next when the page does not show its problem now, and keeps that as a fact beside it', () => {
    // docs/decisions/2026-12-14-an-issue-card-says-when-its-problem-is-gone.md
    const gone = issue({ keys: ['ops:worker-build-failed:langquest-next'], gone: true });
    expect(logic.issueWay(gone, [])).toMatchObject({ tab: 'nofix', pill: 'No fix yet', at: 3, pr: null, gone: true });
    expect(logic.issueWay(gone, [], [], { decision: 'none', reason: 'decision', why: 'Choose.' })).toMatchObject({ tab: 'you', pill: 'Waits on you', gone: true });
    const plan = { next: 'Claude writes the fix again.', tries: 1 };
    expect(logic.issueWay(gone, [], [], { decision: 'none', reason: 'unconfirmed', plan })).toMatchObject({ tab: 'nofix', pill: 'Claude proves the cause', gone: true });
    // The reviewer refused the fix: Claude writes it again, and no longer proves the cause (LAN-300).
    expect(logic.issueWay(gone, [], [], { decision: 'none', reason: 'reviewer', plan })).toMatchObject({ tab: 'nofix', pill: 'Claude acts next', level: 'claude' });
    // A fix that waits keeps its way: the card says the problem is gone above it.
    expect(logic.issueWay(gone, [pr(7, 'open', ['LAN-9'])])).toMatchObject({ tab: 'you', pill: 'Waits on you', pr: { number: 7 } });
    expect(logic.issueWay({ ...gone, state: 'Deploying' }, [])).toMatchObject({ tab: 'merged' });
    // Closed issues are never gone: their line is not looked for.
    expect(logic.issueWay({ ...gone, closedAt: '2026-12-12T00:00:00Z', state: 'Live' }, [])).toMatchObject({ tab: 'closed' });
  });

  it('says only Open when the page could not read the one rule\'s answer', () => {
    expect(pure.issueWay(issue(), [])).toMatchObject({ why: '', tab: 'open', pill: 'Open', at: 0 });
  });

  it('is merged with its newest merged pull request when Linear says so, and a newer open one waits on a person again', () => {
    const merged = [pr(5, 'merged', ['LAN-9'], '2026-11-12T00:00:00Z'), pr(6, 'merged', ['LAN-9'], '2026-11-14T00:00:00Z')];
    expect(logic.issueWay(issue({ state: 'Deploying' }), merged)).toMatchObject({ tab: 'merged', pill: 'Merged', at: 5, pr: { number: 6 } });
    expect(logic.issueWay(issue({ state: 'Deploying' }), [...merged, pr(7, 'open', ['LAN-9'])])).toMatchObject({ tab: 'you', pr: { number: 7 } });
  });

  // LAN-552, 2026-12-27: its fix 1362 merged, and the page said "Waits on you" for 1360, the draft fix of LAN-551.
  it('is merged when its own fix merged, also while another issue\'s open pull request names it', () => {
    const prs = [pr(5, 'merged', ['LAN-9'], '2026-11-12T00:00:00Z'), pr(7, 'open', ['LAN-8', 'LAN-9'])];
    expect(logic.issueWay(issue({ state: 'Deploying' }), prs, [], { decision: 'merge', pr: 5 })).toMatchObject({ tab: 'merged', pr: { number: 5 } });
    expect(logic.issueWay(issue({ state: 'Deploying' }), prs, [], { decision: 'waits', pr: 7 })).toMatchObject({ tab: 'you', pr: { number: 7 } });
    expect(logic.issueWay(issue({ state: 'Todo' }), prs, [], { decision: 'merge', pr: 5 })).toMatchObject({ tab: 'you', pr: { number: 7 } });
  });

  it('waits on you when its fix merged and the issue is open for longer than a deploy: Claude does not start again by itself', () => {
    const merged = [pr(6, 'merged', ['LAN-9'], '2026-11-14T00:00:00Z')];
    expect(logic.issueWay(issue({ state: 'Backlog' }), merged)).toMatchObject({ why: 'over', tab: 'you', pill: 'Waits on you', pr: null, over: 6, part: { number: 6 } });
    // Merged so lately that its state did not follow yet: merged.
    const lately = [pr(6, 'merged', ['LAN-9'], new Date(Date.now() - 5 * 60000).toISOString())];
    expect(logic.issueWay(issue({ state: 'Backlog' }), lately)).toMatchObject({ tab: 'merged', pr: { number: 6 } });
    // It is in Deploying with no pull request that names it (the check after a merge linked it): merged.
    expect(logic.issueWay(issue({ state: 'Deploying' }), [])).toMatchObject({ tab: 'merged', pill: 'Merged', pr: null });
  });

  it('is closed with every step done when Linear closed it, and has no steps when Linear dropped it or the watch found it already fixed', () => {
    const closed = issue({ closedAt: '2026-11-15T00:00:00Z', state: 'Live', fixedBy: 5, fixedAt: '2026-11-14T00:00:00Z', verdict: 'fixed' });
    expect(logic.issueWay(closed, [])).toMatchObject({ tab: 'closed', pill: 'Closed', level: 'done', at: logic.ISSUE_STEPS.length + 1, pr: { number: 5 } });
    expect(logic.issueWay({ ...closed, state: 'Duplicate', fixedBy: null }, [])).toMatchObject({ tab: 'closed', pill: 'Duplicate', at: 0, pr: null });
    expect(logic.issueWay({ ...closed, state: 'Canceled' }, [])).toMatchObject({ pill: 'Canceled', at: 0 });
    // Closed in Linear, but its line shows on the page past its check (pageFixes.ts withLiveLines): no fix yet, and Claude looks again
    // (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
    expect(logic.issueWay({ ...closed, fixedBy: null, back: true }, [])).toEqual({ why: 'back', tab: 'nofix', pill: 'Claude looks again', level: 'claude', at: 3, pr: null, back: true });
    expect(logic.issueWay(issue({ issue: null, issueUrl: null, verdict: 'fixed', fixedBy: 4, fixedAt: '2026-11-09T00:00:00Z' }), [])).toMatchObject({ tab: 'closed', pill: 'Already fixed', at: 0, pr: { number: 4 } });
  });

  it('opens the first tab that holds an issue, and keeps a chosen tab while it holds one', () => {
    const ways = [{ tab: 'nofix' }, { tab: 'nofix' }, { tab: 'closed' }];
    expect(logic.issueTabs(ways, null)).toEqual({ count: { you: 0, mine: 0, nofix: 2, open: 0, claude: 0, merged: 0, closed: 1, all: 3 }, tab: 'nofix' });
    expect(logic.issueTabs(ways, 'closed').tab).toBe('closed');
    expect(logic.issueTabs(ways, 'all').tab).toBe('all');
    expect(logic.issueTabs(ways, 'you').tab).toBe('nofix');
    expect(logic.issueTabs([], null).tab).toBe('all');
  });

  it('holds each open issue the admin claimed on Claimed by you, and never opens on it by itself', () => {
    const claims = { 'LAN-9': { mine: true }, 'LAN-10': { mine: false } };
    expect(logic.claimedWay({ tab: 'nofix' }, 'LAN-9', claims)).toEqual({ tab: 'nofix', mine: true });
    expect(logic.claimedWay({ tab: 'merged' }, 'LAN-9', claims)).toEqual({ tab: 'merged', mine: true });
    // Closed, another admin's claim, no claim, no Linear issue, or the claims not read yet: not on the tab.
    expect(logic.claimedWay({ tab: 'closed' }, 'LAN-9', claims)).toEqual({ tab: 'closed' });
    expect(logic.claimedWay({ tab: 'nofix' }, 'LAN-10', claims)).toEqual({ tab: 'nofix' });
    expect(logic.claimedWay({ tab: 'nofix' }, 'LAN-11', claims)).toEqual({ tab: 'nofix' });
    expect(logic.claimedWay({ tab: 'closed' }, null, claims)).toEqual({ tab: 'closed' });
    expect(logic.claimedWay({ tab: 'nofix' }, 'LAN-9', null)).toEqual({ tab: 'nofix' });

    const ways = [{ tab: 'nofix', mine: true }, { tab: 'you', mine: true }, { tab: 'nofix' }];
    expect(logic.issueTabs(ways, null)).toEqual({ count: { you: 1, mine: 2, nofix: 2, open: 0, claude: 0, merged: 0, closed: 0, all: 3 }, tab: 'you' });
    expect(logic.issueTabs(ways, 'mine').tab).toBe('mine');
    // With nothing waiting on the admin, the page opens on No fix yet, not on the admin's claims.
    expect(logic.issueTabs([{ tab: 'nofix', mine: true }], null).tab).toBe('nofix');
    expect(logic.issueTabs([{ tab: 'nofix' }], 'mine').tab).toBe('nofix');
  });
});

describe('where a question about a tutorial video is', () => {
  const card = (over: Row = {}): Row => ({ kind: 'held', title: 'T', detail: 'D', at: null, who: 'claude', next: 'N', instruct: 'The film was held.', ...over });
  const told = (fix: Row | null): Row => ({ at: '2026-11-17T00:00:00Z', text: 'Do this.', looked: true, fix });

  it('waits on Claude, then on a person, then on the change and its merge', () => {
    expect(logic.videoWay(card())).toEqual({ at: 2 });
    expect(logic.videoWay(card({ who: 'you' }))).toEqual({ at: 3 });
    expect(logic.videoWay(card({ instructed: told(null) }))).toEqual({ at: 4 });
    expect(logic.videoWay(card({ instructed: told({ state: 'working' }) }))).toEqual({ at: 4 });
    expect(logic.videoWay(card({ instructed: told({ state: 'open' }) }))).toEqual({ at: 5 });
    expect(logic.videoWay(card({ instructed: told({ state: 'merged' }) }))).toEqual({ at: logic.VIDEO_STEPS.length + 1 });
    expect(logic.videoWay(card({ instructed: told({ state: 'closed' }) }))).toEqual({ at: 3 });
  });

  it('ends with no merge when Claude found that nothing had to change', () => {
    const way = logic.videoWay(card({ instructed: told({ state: 'unneeded' }) }));
    expect(way.at).toBe(5);
    expect(way.steps!.map((s) => s[0])).toEqual(['Found', 'Claude looks', 'You answer', 'Claude does what you say']);
  });

  it('has no steps where there is nothing to tell Claude', () => {
    expect(logic.videoWay({ kind: 'publish', who: 'you' })).toEqual({ at: 0 });
    expect(logic.videoWay({ kind: 'approve', who: 'you', suggestion: { id: 's' } })).toEqual({ at: 3 });
  });
});

describe('the cards', () => {
  it('draws a user issue with its lines, its step, and the pull request to review', () => {
    draw.fixes({ state: 'ok', data: { prs: [pr(7, 'open', ['LAN-9'])] } });
    const html = draw.userIssuesHtml({ issues: [issue(), issue({ issue: 'LAN-10', issueUrl: 'https://linear.app/t/issue/LAN-10', keys: ['job:x:stopped'] })], open: 2, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(html).toContain('<button type="button" data-itab="you" aria-pressed="true">Waits on you<span class="count">1</span></button>');
    expect(html).toContain('<button type="button" data-itab="nofix" aria-pressed="false">No fix yet<span class="count">1</span></button>');
    expect(html).not.toContain('data-itab="open"');
    // Short: Wrong, the Cause with its state, and Next (Caleb Koster, 2026-12-14, LAN-380: a card says whether the cause is proven).
    for (const label of ['Wrong', 'Cause · not proven yet', 'Next']) expect(html).toContain('<h5 class="imh">' + label + '</h5>');
    expect(html).not.toContain('<h5 class=\"imh\">Known</h5>');
    expect(html).toContain('<span class="imeta">2 people · First seen then · Cause not proven yet · The fix waits on its merge</span>');
    // The steps are behind Details.
    expect(html).toContain('<details class="imore"><summary>Details</summary><div>');
    expect(html).toContain('Step 4 of 5: the fix waits on its merge');
    expect(html).toContain('>Review pull request 7</a>');
    expect(html).toContain('>Open LAN-9</a>');
    // The issue on another tab is drawn, hidden.
    expect(html).toContain('<article class="icard short fold" data-card="LAN-10" data-tab="nofix" hidden>');
    // No fix, so nothing says that one will merge (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md).
    expect(html).toContain('<li class="now" title="Fix written">Fix written</li></ol><p class="istep">Step 3: no fix yet</p>');
  });

  it('starts each issue folded to its line: its number, title, the line under the title, its product area and who acts next', () => {
    draw.fixes({ state: 'ok', data: { prs: [pr(7, 'open', ['LAN-9'])] } });
    const fixedBefore = issue({ issue: null, issueUrl: null, title: null, verdict: 'fixed', fixedBy: 3, keys: ['sync:push:http_500'] });
    const html = draw.userIssuesHtml({ issues: [issue(), fixedBefore], open: 1, closed: 0, fixed: 1, noiseWeek: 0, last: null });
    // The line is one button that names the card's body; the body is hidden until the admin opens it.
    expect(html).toContain('<h4 class="ifoldh"><button type="button" class="ifold" data-fold="LAN-9" aria-expanded="false" aria-controls="ifold-LAN-9">' +
      '<span class="ichev" aria-hidden="true"></span><span class="inum">LAN-9</span><span class="ititle">A thing fails</span>' +
      '<span class="imeta">2 people · First seen then · Cause not proven yet · The fix waits on its merge</span><span class="tag iarea">Phones and browsers</span><span class="ipill you">Waits on you</span></button></h4>' +
      '<div class="ifoldbody" id="ifold-LAN-9" hidden><div class="itrack" data-track="LAN-9" data-who="you"');
    // Opened, where the issue is now leads, as a row of dots, then the face (pageTrack.ts).
    expect(html).toMatch(/<p class="tchip tyou" role="status" aria-live="polite">Your turn<\/p><\/div><dl class="three face">/);
    // The number, the line under the title and the product area are on the folded line, so the card does not repeat them; Open in Linear is a button in the card.
    expect(html.split('<article')[1]!.match(/Phones and browsers/g)).toHaveLength(1);
    expect(html.match(/First seen then/g)).toHaveLength(2);
    expect(html).not.toContain('class="lin"');
    // A kind fixed before the watch saw it has no Linear number; its id keeps only safe characters.
    expect(html).toContain('data-fold="keys:sync:push:http_500" aria-expanded="false" aria-controls="ifold-keys_sync_push_http_500"><span class="ichev" aria-hidden="true"></span><span class="inum">–</span><span class="ititle">sync:push:http_500</span>');
    expect(html).toContain('<span class="tag iarea">Phones and browsers</span><span class="ipill done">Already fixed</span>');

    // A card the admin opened stays open through the next drawing.
    draw.issueOpen.add('LAN-9');
    const opened = draw.userIssuesHtml({ issues: [issue(), fixedBefore], open: 1, closed: 0, fixed: 1, noiseWeek: 0, last: null });
    draw.issueOpen.clear();
    expect(opened).toContain('<article class="icard short fold open" data-card="LAN-9" data-tab="you">');
    expect(opened).toContain('aria-expanded="true" aria-controls="ifold-LAN-9">');
    expect(opened).toContain('<div class="ifoldbody" id="ifold-LAN-9">');
    expect(opened).toContain('<div class="ifoldbody" id="ifold-keys_sync_push_http_500" hidden>');
  });

  it('leads with Wrong, the Cause and Next in the words the watch kept, and keeps the rest behind Details', () => {
    draw.fixes({ state: 'ok', data: { prs: [] } });
    const words = { context: 'A person saves a recording.', problem: 'The recording is <gone>.', known: 'The phone saw the save start, not its end.', solution: 'Keep the file until the save ends.' };
    const html = draw.userIssuesHtml({ issues: [issue(words)], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    // The face: one short sentence each, from the first sentence of each line (pageFace.ts).
    expect(html).toContain('<dl class="three face"><dt>What you see</dt><dd>The recording is &#60;gone&#62;.</dd><dt>Why</dt><dd><b class="fst bad">Not proven yet. </b>The phone saw the save start, not its end.</dd>' +
      '<dt>Fix</dt><dd>No fix yet.</dd><dt>So far</dt><dd>Found Nov 10, 2 people hit it.</dd><dt>What to do</dt><dd class="todo"><span class="tsaid">No agent takes LAN-9 by itself. To start it, tap Start Claude.</span><button type="button" class="primary faceask" data-faceask="LAN-9" data-text="Work on this issue: find the cause, prove it, and write the fix.">Start Claude</button></dd></dl>');
    // The whole lines are under Details, closed.
    expect(html).toContain('<details class="imore"><summary>Details</summary><div><div><h5 class="imh">Wrong</h5><p>The recording is &#60;gone&#62;.</p></div><div><h5 class="imh">Cause · not proven yet</h5><p><small class="muted">What the records show:</small> The phone saw the save start, not its end.</p></div>' +
      '<div><h5 class="imh">Next</h5>Keep the file until the save ends.</div>');
    // Each fact once: what happened and the records' keys are behind Details, not on the card's face.
    const face = html.slice(0, html.indexOf('<details class="imore">'));
    expect(face).not.toContain('A person saves a recording.');
    expect(face).not.toContain('error:TypeError:library');
    expect(html).toContain('<h5 class="imh">What happened</h5><p>A person saves a recording.</p>');
    // An issue filed before the watch kept words shows the records' keys as Wrong.
    expect(draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null })).toContain('<h5 class=\"imh\">Wrong</h5><code>error:TypeError:library</code></div>');
  });

  it('says first that the problem is not on the page now, and what still waits, never that it is fixed', () => {
    const words = { problem: 'The build failed.', solution: 'Run the build again.', keys: ['ops:worker-build-failed:langquest-next'], gone: true };
    draw.fixes({ state: 'ok', data: { prs: [] } });
    const html = draw.userIssuesHtml({ issues: [issue(words)], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(html).toContain('<h5 class=\"imh\">Next</h5><p class="inext"><b>The problem is not on this page now, and no pull request fixed it, so it can come back.</b></p>Run the build again.</div>');
    expect(html).toContain('<dt>What you see</dt><dd><b class="fst">Does not show now.</b>The build failed.</dd>');
    expect(html).toContain('No agent takes LAN-9 by itself. To start it, tap Start Claude.');
    // The agents' own order has it: Claude takes it, and nobody has to start it.
    expect(draw.userIssuesHtml({ issues: [{ ...issue(words), way: { stage: 'fix', who: 'claude', why: 'queued', queue: 'new' } }], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null }))
      .toContain('Nothing. The problem does not show now. Claude looks for its cause when its turn comes.');
    draw.fixes({ state: 'ok', data: { prs: [pr(7, 'open', ['LAN-9'])] } });
    expect(draw.userIssuesHtml({ issues: [issue(words)], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null }))
      .toContain('<h5 class=\"imh\">Next</h5><p class="inext"><b>The problem is not on this page now. Pull request 7 still waits, to stop it coming back.</b></p>PR 7 waits on a developer\'s merge.');
  });

  it('says so when it could not read the pull requests or who acts next, and never says No fix yet then', () => {
    draw.fixes({ state: 'error', error: 'GitHub said no' });
    const html = drawn.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(html).toContain('The page could not read who acts next on this issue.');
    expect(html).toContain('data-itab="open" aria-pressed="true">Open<span class="count">1</span>');
    expect(html).not.toContain('No pull request names');
    expect(html).not.toContain('· No fix yet');
    expect(html).not.toContain('Step 3');
    expect(html).not.toContain('<span class="ipill ">No fix yet');
  });

  it('shows Claimed by you once the claims are read, with each open issue the admin claimed marked for it', () => {
    draw.fixes({ state: 'ok', data: { prs: [] } });
    const d = { issues: [issue(), issue({ issue: 'LAN-10', issueUrl: 'https://linear.app/t/issue/LAN-10' })], open: 2, closed: 0, fixed: 0, noiseWeek: 0, last: null };
    // Before the claims are read the tab would say 0, so it is not there.
    draw.claims(null);
    expect(draw.userIssuesHtml(d)).not.toContain('data-itab="mine"');
    expect(draw.userIssuesHtml(d)).not.toContain('data-inone');
    draw.claims({ 'LAN-9': { mine: true }, 'LAN-10': { mine: false } });
    const html = draw.userIssuesHtml(d);
    draw.claims(null);
    expect(html).toContain('<button type="button" data-itab="mine" aria-pressed="false">Claimed by you<span class="count">1</span></button>');
    expect(html).toContain('data-card="LAN-9" data-tab="nofix" data-mine="1">');
    expect(html).toContain('data-card="LAN-10" data-tab="nofix">');
    // The words for the tab with no claim, hidden until the admin taps it.
    expect(html).toContain('<p class="muted" data-inone hidden>You have claimed no open issue.');
  });

  it('folds a video\'s card to its line in a list, and draws it whole alone', () => {
    const card = { kind: 'held', title: 'Share (en): the new film was held back', detail: 'A dialog covers the screen.|step 3', at: '2026-11-17T00:00:00Z', who: 'claude', next: 'Claude looks.', tutorial: 'share', language: 'en', instruct: 'The film was held.' };
    const fold = (draw.adminCard as unknown as (a: Row, o?: unknown) => string)(card, { fold: true });
    // No Linear numbers in this list, so the line has no number column; its tag is the language.
    expect(fold).toContain('<article class="icard short fold">');
    expect(fold).toContain('<button type="button" class="ifold nonum" data-fold="video:held" aria-expanded="false"');
    expect(fold).not.toContain('class="inum"');
    expect(fold).toContain('<span class="tag iarea">language en</span>');
    expect(fold).toContain('<div class="ifoldbody" id="ifold-video_held" hidden>');
    // A list's index is not a fold: cards.map(adminCard) hands the index as the second argument.
    expect((draw.adminCard as unknown as (a: Row, o?: unknown) => string)(card, 3)).toContain('<article class="icard short">');
    expect(draw.adminCard(card)).toContain('<article class="icard short">');
  });

  it('draws a video question with what an admin said, where Claude is with it, and the box to say more', () => {
    const html = draw.adminCard({
      kind: 'held', title: 'Share (en): the new film was held back', detail: 'A dialog covers the screen.|step 3', at: '2026-11-17T00:00:00Z', who: 'claude', next: 'Claude looks.',
      tutorial: 'share', language: 'en', instruct: 'The film was held.', pictures: [{ picture: 'a' }],
      instructed: { at: '2026-11-17T01:00:00Z', text: 'Dismiss <the> dialog.', looked: true, fix: { state: 'open', pr: 507, at: '2026-11-17T02:00:00Z', run: null, note: 'A new step taps Allow.' } }
    });
    expect(html).toContain('<article class="icard short">');
    expect(html).toContain('<span class="ipill claude">Claude acts next</span>');
    expect(html).toContain('<p class="said you wait">Dismiss &#60;the&#62; dialog.</p>');
    expect(html).toContain('<p class="lkind">A new step taps Allow.</p>');
    expect(html).toMatch(/<ol aria-label="What happens with your message"><li class="running">.*The tests and a test film check the change/);
    expect(html).toContain('>PR 507</a>');
    expect(html).toContain('Step 5 of 5: the change waits on its merge');
    expect(html).toContain('<h5 class=\"imh\">What happened</h5>');
    expect(html).toContain('<h5 class=\"imh\">What goes wrong</h5>');
    // What happens next is Claude's answer now, not the line written before the admin said anything.
    expect(html).not.toContain('<h5 class=\"imh\">The fix</h5>');
    expect(html).toContain('data-instruct="held"');
    expect(html).toContain('placeholder="Send another instruction…"');
  });

  // Caleb Koster, 2026-12-26: "Keep it as is for now. Close the issue." had the same three steps as a change.
  it('lists only the steps Claude chose for an instruction, and none before it chose them', () => {
    const at = new Date().toISOString();
    const html = (fix: Row | null) => draw.adminCard({ kind: 'held', title: 'T', detail: 'D', at: null, who: 'claude', next: 'N', tutorial: 'share', language: 'en', instruct: 'x', instructed: { at, text: 'Keep it as is.', looked: true, fix } });
    const listed = (h: string) => [...h.slice(h.indexOf('<div class="ilive"')).matchAll(/<li class="(\w+)"><i aria-hidden="true"><\/i><span>([^<]+)</g)].map((m) => m[2] + ':' + m[1]);
    const fix = { state: 'working', pr: null, at, run: null, note: null };
    expect(listed(html(null))).toEqual(['Claude reads your words and chooses the steps:waiting']);
    expect(listed(html(fix))).toEqual(['Claude reads your words and chooses the steps:running']);
    // Claude began long ago and no steps came: the page says only what it knows.
    expect(listed(html({ ...fix, at: new Date(Date.now() - 600000).toISOString() }))).toEqual(['Claude works on your message:running']);
    const plan = { kind: 'a request to keep the video as it is', steps: [{ words: 'Leave the video as it is', state: 'waiting' }, { words: 'Close the <problem>', state: 'waiting' }] };
    const chosen = html({ ...fix, ...plan });
    expect(listed(chosen)).toEqual(['Leave the video as it is:waiting', 'Close the &#60;problem&#62;:waiting']);
    expect(chosen).toContain('<p class="lkind">Claude reads this as a request to keep the video as it is.</p><p class="lnow">Claude does these steps now.</p>');
    // A change that became a pull request: Claude's steps are done, and only now the tests and the film show.
    expect(listed(html({ ...fix, state: 'open', pr: 7, kind: 'a change', steps: [{ words: 'Shorten the line of step 4', state: 'waiting' }] })))
      .toEqual(['Shorten the line of step 4:done', 'The tests and a test film check the change, then it merges:running']);
  });

  // Caleb Koster, 2026-12-31, on a page of 24 fixes with a picture each: "employed in the issue cards on the dashboard".
  it('shows the issue\'s picture on a user issue\'s card and on a video\'s card, with what is true now in its names', () => {
    const picture = { say: 'Let’s say a reviewer listens.', now: { scene: [{ kind: 'box', text: 'A' }], caption: 'No sound.' }, fix: { scene: [{ kind: 'box', text: 'B' }], caption: 'The sound plays.' } };
    const names = (html: string) => [...html.matchAll(/<figure class="dw-\w+"><b>([^<]+)</g)].map((m) => m[1]);
    const pictures = { 'LAN-9': { picture, open: true } };
    draw.data({ pictures });
    draw.fixes({ state: 'ok', data: { prs: [] } });
    const list = (rows: Row[]) => draw.userIssuesHtml({ issues: rows, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null, pictures });
    expect(names(list([issue()]))).toEqual(['Today', 'What should happen']);
    expect(names(list([issue({ issue: 'LAN-10' })]))).toEqual([]);
    draw.fixes({ state: 'ok', data: { prs: [pr(7, 'open', ['LAN-9'])] } });
    expect(names(list([issue()]))).toEqual(['Today', 'With the fix']);
    draw.fixes(null);
    const video = (more: Row) => draw.adminCard({ kind: 'problem', title: 'T', detail: 'D', at: null, who: 'claude', next: 'N', tutorial: 'share', language: 'en', ...more });
    const problem = { issue: 'LAN-9', issueUrl: null, languages: ['en'], said: 'A viewer hears nothing.', asked: null, also: [], newFilm: null, fix: null };
    expect(names(video({ problem }))).toEqual(['Today', 'What should happen']);
    expect(names(video({ problem: { ...problem, fix: { pr: 7, proven: true, how: 'x' }, newFilm: { language: 'en', at: '2026-12-30T00:00:00Z', state: 'gone', why: 'The sound plays.', decides: false } } }))).toEqual(['Before', 'With the fix']);
    expect(names(video({}))).toEqual([]);
    draw.data(null);
  });

  it('links the video a card is about at the problem\'s times, and only to LangQuest\'s films and YouTube', () => {
    const html = draw.adminCard({
      kind: 'held', title: 'Share (fr): the new film was held back', detail: 'Wrong.', at: '2026-11-17T00:00:00Z', who: 'you', next: 'Tell Claude.', tutorial: 'share', language: 'fr',
      watch: [
        { film: 'held', label: 'The held film (not on YouTube)', links: [{ text: 'At 0:09', href: '/api/tutorials/fr/share/abc.mp4#t=9' }, { text: 'At 0:21', href: '/api/tutorials/fr/share/abc.mp4#t=21' }] },
        { film: 'youtube', label: 'On YouTube now (the film before it)', links: [{ text: 'At 0:09', href: 'https://youtu.be/xyz?t=9' }, { text: 'Bad', href: 'javascript:alert(1)' }] },
        { film: 'langquest', label: 'Nowhere', links: [{ text: 'Bad', href: 'https://evil.example/x' }] }
      ]
    });
    expect(html).toContain('<h5 class=\"imh\">Watch the video</h5>');
    expect(html).toContain('<li><span class="vwname"><i>film</i>The held film (not on YouTube)</span><span class="vwlinks"><a class="vwat" href="/api/tutorials/fr/share/abc.mp4#t=9" target="_blank" rel="noopener noreferrer">At 0:09</a>');
    expect(html).toContain('<a class="vwat" href="https://youtu.be/xyz?t=9" target="_blank" rel="noopener noreferrer">At 0:09</a></span></li>');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('Nowhere');
    // No films to link: no line.
    expect(draw.adminCard({ kind: 'paused', title: 'Paused', detail: 'x', at: null, who: 'you', next: 'y' })).not.toContain('Watch the video');
  });

  it('draws a suggestion with Accept and Reject, what came in, and the box before anything was said', () => {
    const html = draw.adminCard({
      kind: 'approve', title: 'Record: say Done in step 9', detail: 'The voice says Save.', at: '2026-11-17T00:00:00Z', who: 'you', next: 'Accept: Claude makes the change.',
      tutorial: 'record', language: 'en', instruct: 'About the suggestion.',
      suggestion: { id: 'abc', kind: 'voice', detail: 'The voice says Save.', inputs: [{ kind: 'comment', at: '2026-11-16T00:00:00Z', text: 'x', english: 'The button is Done.' }] }
    });
    expect(html).toContain('<span class="ipill you">Waits on you</span>');
    expect(html).toContain('data-sg="abc" data-decision="accept" data-kind="voice">Accept</button>');
    expect(html).toContain('data-sg="abc" data-decision="reject">Reject</button>');
    expect(html).toContain('The button is Done.');
    expect(html).toContain('<h5 class=\"imh\">The fix</h5>Accept: Claude makes the change.</div>');
    expect(html).toContain('<li class="now" title="You answer">You answer</li></ol><p class="istep">Step 3: waits on your answer</p>');
    expect(html).toContain('placeholder="Tell Claude what to do…"');
    expect(html).not.toContain('class="talk"');
  });

  it('draws a reply to post with the comment, the reply to change, and its two steps', () => {
    const html = draw.adminCard({
      kind: 'reply', title: 'Record (fr): a reply to post', detail: 'Comment: x', at: '2026-11-17T00:00:00Z', who: 'you', next: 'Copy the reply.', tutorial: 'record', language: 'fr',
      link: 'https://www.youtube.com/watch?v=v1&lc=c1',
      reply: { id: 'r1', comment: 'Can I record <offline>?', original: 'Puis-je ?', text: 'Oui.', english: 'Yes.', link: 'https://www.youtube.com/watch?v=v1&lc=c1' }
    });
    expect(html).toContain('<article class="icard short reply">');
    // The face says what the viewer wrote, not the reply that Claude suggests.
    expect(html).toMatch(/<dt>What they wrote<\/dt><dd[^>]*>Can I record &#60;offline&#62;\?<\/dd>/);
    expect(html).toContain('<h5 class=\"imh\">Comment</h5>');
    expect(html).toContain('Can I record &#60;offline&#62;?');
    expect(html).toContain('<details><summary>As written</summary>Puis-je ?</details>');
    expect(html).toContain('<textarea id="rp-r1" maxlength="2000" rows="4">Oui.</textarea>');
    expect(html).toContain('In English: Yes.');
    expect(html).toContain('data-reply-copy="r1" data-href="https://www.youtube.com/watch?v=v1&#38;lc=c1"');
    expect(html).toContain('data-reply-done="r1" data-done="posted"');
    expect(html).toContain('data-reply-done="r1" data-done="none"');
    // The steps are the card's own; the line written for a card without them is not shown too.
    expect(html).not.toContain('<h5 class=\"imh\">The fix</h5>');
    expect(html).not.toContain('class="steps"');
  });

  it('gives a change Claude could not make Try again, with the box behind "instead"', () => {
    const card = { kind: 'fixFailed', title: 'Record: Claude could not make the change', detail: 'Its checks failed.', at: '2026-11-17T00:00:00Z', who: 'you', next: 'Try again.',
      tutorial: 'record', language: 'en', instruct: 'Claude could not make a change.', retry: 'Try this change again: say Done.' };
    const html = draw.adminCard(card);
    expect(html).toContain('<button type="button" class="vretry primary" data-retry="fixFailed">');
    expect(html).toContain('<details><summary>Tell Claude what to do instead</summary><div class="tell">');
    expect(html).toContain('<button type="button" data-instruct="fixFailed">Send to Claude</button>');
    // Once an instruction is sent, Claude has it: no second Try again.
    expect(draw.adminCard({ ...card, instructed: { at: '2026-11-17T01:00:00Z', text: 'Try this change again: say Done.', looked: false, fix: null } })).not.toContain('data-retry');
  });

  it('draws a card with nothing to tell Claude without steps or a box', () => {
    const html = draw.adminCard({ kind: 'publish', title: '12 films wait for Publish', detail: 'D', at: null, who: 'you', next: 'Choose them.', link: '#tutorials' });
    expect(html).not.toContain('class="steps"');
    expect(html).not.toContain('class="tell"');
    expect(html).toContain('<a class="button" href="#tutorials">Open</a>');
  });

  it('draws the talk and the box on an open user issue, and on a closed one, which sending opens again', () => {
    const note = (over: Row = {}): Row => ({ at: '2026-11-18T01:00:00Z', text: 'Wait for the passage <first>.', state: 'waiting', answeredAt: null, result: null, answer: null, pr: null, runUrl: null, ...over });
    const closed = issue({ issue: 'LAN-5', issueUrl: 'https://linear.app/t/issue/LAN-5', state: 'Live', closedAt: '2026-11-12T00:00:00Z', verdict: 'fixed' });
    draw.fixes({ state: 'ok', data: { prs: [pr(7, 'open', ['LAN-9'])] } });
    const html = draw.userIssuesHtml({ issues: [issue(), closed], open: 1, closed: 1, fixed: 0, noiseWeek: 0, last: null, notes: {
      'LAN-9': [note({ state: 'answered', answeredAt: '2026-11-18T01:20:00Z', result: 'changed', answer: 'I moved the wait.', pr: 7 }), note({ text: 'Why 30 seconds?' })],
      'LAN-5': [note({ state: 'answered', answeredAt: '2026-11-11T00:00:00Z', result: 'answered', answer: 'The cause is the cache.' })]
    } });
    const [open, done] = html.split('<article').slice(1);
    // The admin's words are escaped, with Claude's answer under them and the pull request it changed.
    expect(open).toContain('<p class="said you">Wait for the passage &#60;first&#62;.</p>');
    expect(open).toContain('<div class="said claude"><p><strong>I moved the wait.</strong></p></div>');
    expect(open).toContain('>PR 7</a>');
    expect(open).toMatch(/<div class="said claude"><p><strong>Claude reads it at the next run of the watch, at about \d{1,2}:[0-5]\d\b[^<]*<\/strong><\/p><\/div>/);
    expect(open).toContain('<textarea id="uin-LAN-9"');
    expect(open).toContain('data-uinote="LAN-9">Send to Claude</button>');
    expect(open).toContain('placeholder="Send another message…"');
    expect(open).not.toContain('Make this change');
    // An instruction that waits: Claude acts next, so it no longer waits on you.
    expect(open).toContain('data-tab="nofix"');
    expect(open).toContain('is open, and Claude works on it now.');
    expect(open).toContain('<span class="ipill claude"><i class="tdot" aria-hidden="true"></i>Claude acts next</span>');
    // A closed issue keeps what was said, and takes more: sending opens it again in Linear
    // (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
    expect(done).toContain('The cause is the cache.');
    expect(done).toContain('data-uinote="LAN-5"');
    expect(done).toContain('Sending it opens LAN-5 again.');
    // Before the database keeps instructions, a card has no box.
    expect(draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null })).not.toContain('class="tell"');
    draw.fixes(null);
  });


  it('offers the change Claude\'s answer found under the newest answer only (2026-12-14)', () => {
    const note = (over: Row = {}): Row => ({ at: '2026-12-14T17:05:00Z', text: 'Is the delete on another thread?', state: 'answered', answeredAt: '2026-12-14T17:10:00Z', result: 'answered', answer: 'No. It already runs off the screen\'s thread.', pr: null, runUrl: null, ...over });
    const offer = 'Hide the old rows at once when the <language> opens.';
    const html = draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null, notes: { 'LAN-9': [note({ offer })] } });
    expect(html).toContain('<div class="ioffer"><p>Hide the old rows at once when the &#60;language&#62; opens.</p><button type="button" class="primary" data-uioffer="LAN-9">Make this change</button></div>');
    expect(html).toContain('placeholder="Send another message…"');
    // A message after the answer: the offer is not the newest word any more.
    const later = draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null, notes: { 'LAN-9': [note({ offer }), note({ text: 'Thanks.', state: 'waiting', answeredAt: null, result: null, answer: null, at: '2026-12-14T17:20:00Z' })] } });
    expect(later).not.toContain('Make this change');
  });

  it('takes the offer away once the draft fix it was about closed without a merge (LAN-539, 2026-12-22)', () => {
    const note = { at: '2026-12-22T18:27:00Z', text: 'See if you can reproduce this.', state: 'answered', answeredAt: '2026-12-22T20:18:00Z', result: 'answered', answer: 'No. The cause is still unknown.', pr: null, runUrl: null, offer: 'Close the draft fix. Nothing changes for translators.' };
    const data = { issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null, notes: { 'LAN-9': [note] }, fixes: { 'LAN-9': { decision: 'waits', reason: 'review', pr: 7, at: '2026-12-19T07:43:00Z' } } };
    const page = (prs: Row[] | null) => { draw.data(data); draw.fixes(prs ? { state: 'ok', data: { prs } } : null); return draw.userIssuesHtml(data); };
    expect(page([pr(7, 'open', ['LAN-9'])])).toContain('Make this change');
    expect(page([pr(8, 'open', ['LAN-9'])])).not.toContain('Make this change');
    // Before the page read the pull requests, the offer stays.
    expect(page(null)).toContain('Make this change');
    draw.data(null);
  });
  it('says Claude starts now when the Worker started the watch at once, and the watch time when it did not', () => {
    const at = new Date().toISOString();
    const notes = { 'LAN-9': [{ at, text: 'Close it.', state: 'waiting', answeredAt: null, result: null, answer: null, pr: null, runUrl: null }] };
    const page = () => draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null, notes }).split('<article')[1]!;
    draw.markStart('issue:LAN-9', 'started');
    // At the top of the opened card, under its dots, not under Details: Claude got the words, and its run starts (pageLive.ts).
    // Caleb Koster, 2026-12-22: "this view that shows up only in the details expanded view should really be in the summary card view".
    const card = page(), live = card.indexOf('<div class="ilive"');
    expect(live).toBeGreaterThan(card.indexOf('<div class="itrack"'));
    expect(live).toBeLessThan(card.indexOf('<dl class="three face">'));
    expect(card.split('<div class="ilive"')).toHaveLength(2);
    expect(card.slice(card.indexOf('<summary>Details</summary>'))).toContain('Claude\'s work on it shows at the top of this card.');
    expect(page()).toContain('<p class="said you wait">Close it.</p>');
    expect(page()).toContain('Claude got your words · ');
    expect(page()).toContain('Claude&#39;s run starts. This takes about a minute.');
    expect(page()).toContain('data-live="LAN-9" data-since="' + at + '" data-started="1"');
    expect(page()).toContain('<small>Claude starts on it when you send it.</small>');
    draw.markStart('issue:LAN-9', 'no_token');
    expect(page()).toMatch(/Claude reads them at the next run of the watch, at about \d{1,2}:[0-5]\d/);
    expect(page()).not.toContain('data-started');
    expect(page()).not.toContain('Claude starts on it');
  });

  it('reads the issues again each minute only while Claude owes an answer sent in the last 2 hours', () => {
    const note = (state: string, ago: number): Row => ({ at: new Date(Date.now() - ago).toISOString(), text: 'x', state });
    draw.data({ notes: { 'LAN-9': [note('answered', 60000)] } });
    expect(draw.issueWaits()).toBe(false);
    draw.data({ notes: { 'LAN-9': [note('answered', 60000), note('working', 60000)] } });
    expect(draw.issueWaits()).toBe(true);
    draw.data({ notes: { 'LAN-9': [note('waiting', 3 * 3600000)] } });
    expect(draw.issueWaits()).toBe(false);
    draw.data(null);
    expect(draw.issueWaits()).toBe(false);
  });

  it('says what Claude does with an instruction from its state', () => {
    expect(logic.noteSaid({ state: 'working' })).toBe('Claude works on it now.');
    expect(logic.noteSaid({ state: 'stopped' })).toContain('Send the instruction again');
    expect(logic.noteSaid({ state: 'answered', result: 'changed', answer: null })).toBe('Claude changed the draft fix.');
    expect(logic.noteSaid({ state: 'answered', result: 'answered', answer: 'Yes.' })).toBe('Yes.');
    expect(logic.issueWay(issue(), [], [{ state: 'working' }])).toMatchObject({ tab: 'nofix', pill: 'Claude acts next', level: 'claude' });
    expect(logic.issueWay(issue(), [], [{ state: 'answered' }])).toMatchObject({ pill: 'No fix yet' });
  });

  it("show the agent team's record: what was decided, Claude's reasons, and what came with the problem", () => {
    const record = (over: Row = {}): Row => ({
      decision: 'merge', reason: null, why: 'The change does what it says.', pr: 7, verdict: 'fix', model: 'sonnet', effort: 'medium',
      summary: 'Chapters sort by <number>.', cause: 'listModel.ts line 42 sorts labels as text.', proof: 'The new case fails on main.', review: 'The change does what it says.',
      twins: null, runUrl: 'https://github.com/o/r/actions/runs/9', at: '2026-11-19T20:00:00Z', pictures: [{ id: 'f1', screenshot: true, picture: false }],
      card: { title: null, context: null, problem: null, known: null, solution: null, causeProof: 'All 9 lists put chapter 10 before chapter 2.' }, ...over
    });
    const open = [pr(7, 'open', ['LAN-9'])], alone = [{ ...open[0], autoMerge: true, checks: 'running' }];
    // A fix that merges without a person does not wait on a developer.
    expect(logic.issueWay(issue(), alone, null, record())).toMatchObject({ tab: 'claude', pill: 'Merges when checks pass', level: 'claude', at: 4, claude: true });
    expect(logic.issueWay(issue({ state: 'Deploying' }), [pr(7, 'merged', ['LAN-9'], '2026-11-19T21:00:00Z')], null, record())).toMatchObject({ tab: 'merged', pill: 'Merged by Claude', claude: true });
    expect(logic.issueWay(issue({ closedAt: '2026-11-19T22:00:00Z', state: 'Live', fixedBy: 7 }), [], null, record())).toMatchObject({ tab: 'closed', claude: true });
    // Its record says that it merges, but GitHub does not merge it by itself: a person looks.
    expect(logic.issueWay(issue(), open, null, record())).toMatchObject({ why: 'read', tab: 'you' });
    // One that waits is where every open pull request is; the record is never read for another pull request.
    expect(logic.issueWay(issue(), open, null, record({ decision: 'waits', reason: 'mode' }))).toMatchObject({ tab: 'you', pill: 'Waits on you' });
    expect(logic.issueWay(issue(), [pr(8, 'open', ['LAN-9'])], null, record())).toMatchObject({ tab: 'you', pill: 'Waits on you' });
    expect(logic.issueWay(issue({ state: 'Deploying' }), [pr(8, 'merged', ['LAN-9'], '2026-11-19T21:00:00Z')], null, record())).toMatchObject({ pill: 'Merged', claude: false });
    expect(logic.fixFor(record(), { number: 8 })).toBeNull();
    // Claude changed nothing: a developer decides, so it waits on them.
    const none = record({ decision: 'none', reason: 'unconfirmed', why: 'The cause is not proven.', pr: null, summary: null, cause: null, proof: null, review: null });
    expect(logic.issueWay(issue(), [], null, none)).toMatchObject({ tab: 'you', pill: 'Waits on you', at: 3, pr: null });
    expect(logic.issueWay(issue(), [], null, null)).toMatchObject({ tab: 'nofix' });
    // The tab Fixed by Claude holds them in whatever state the issue is.
    expect(logic.issueTabs([{ tab: 'claude', claude: true }, { tab: 'merged', claude: true }, { tab: 'merged' }, { tab: 'closed', claude: true }], 'claude'))
      .toEqual({ count: { you: 0, mine: 0, nofix: 0, open: 0, claude: 3, merged: 2, closed: 1, all: 4 }, tab: 'claude' });

    expect(logic.fixSaid(record(), false)).toEqual({ decision: ['This fix merges without a person when its checks pass.', ''], manager: 'sonnet, medium effort',
      reasons: [['Change', 'Chapters sort by <number>.'], ['Cause', 'listModel.ts line 42 sorts labels as text.'], ['Test', 'The new case fails on main.'], ['Reviewer', 'The change does what it says.']] });
    expect(logic.fixSaid(record(), true).decision[0]).toBe('Claude merged this fix without a person.');
    // An instruction's fix says so once (LAN-385, 2026-12-15: "It follows your instruction. It follows an instruction from the ops dashboard.").
    expect(logic.fixSaid(record({ decision: 'waits', reason: 'instruction', why: 'It follows an instruction from the ops dashboard. The developer who sent it reads the change.' }), false).decision)
      .toEqual(['Claude wrote the fix that was asked for. It waits for a yes from the person who asked.', '']);
    expect(logic.fixSaid(none, false)).toEqual({ decision: ['The cause is not proven yet.', 'The cause is not proven.'], reasons: [], manager: 'sonnet, medium effort' });
    // With a plan to prove the cause, Claude acts next, not a developer; after 3 tries Claude stops, and the card waits on a
    // person or a new fact (docs/decisions/2026-12-17-prove-once-before-the-merge.md).
    const plan = { next: 'Run a probe of the sync.', steps: '1. Probe. 2. Fix.', nextAt: '2000-01-01T00:00:00Z', tries: 2, at: '2000-01-01T00:00:00Z' };
    expect(logic.issueWay(issue(), [], null, { ...none, plan })).toMatchObject({ tab: 'nofix', pill: 'Claude proves the cause', level: 'claude', at: 3 });
    expect(logic.issueWay(issue(), [], null, { ...none, plan: { ...plan, tries: 3 } })).toMatchObject({ tab: 'you', pill: 'Waits on you' });
    expect(logic.planSaid(plan, Date.parse('2001-01-01T00:00:00Z'))).toEqual({ next: 'Run a probe of the sync.', when: 'Claude does it at the next run of the watch · try 2 of 3 · each 2 hours or more', steps: '1. Probe. 2. Fix.' });
    expect(logic.planSaid({ ...plan, nextAt: '2001-01-01T05:00:00Z' }, Date.parse('2001-01-01T00:00:00Z'))?.when).toMatch(/^Claude does it at about /);
    expect(logic.planSaid({ ...plan, tries: 3 }, Date.parse('2001-01-01T00:00:00Z'))).toEqual({ next: 'Run a probe of the sync.', when: 'Claude stopped after 3 tries. Claude tries again when the problem comes back, when a merge may change it, or when you send an instruction.', steps: '1. Probe. 2. Fix.' });

    draw.fixes({ state: 'ok', data: { prs: alone } });
    const html = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record() }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(html).toContain('data-itab="claude" aria-pressed="true">Fixed by Claude<span class="count">1</span>');
    expect(html).toContain('<article class="icard short fold" data-card="LAN-9" data-tab="claude" data-claude="1">');
    expect(html).toContain('<h5 class="imh">What Claude did</h5>');
    expect(html).toContain('PR 7 merges without a person when its checks pass.');
    expect(html).toContain('>Open pull request 7</a>');
    expect(html).not.toContain('Review pull request');
    expect(html).toContain('<b>This fix merges without a person when its checks pass.</b>');
    expect(html).toContain('<p><b>Change.</b> Chapters sort by &#60;number&#62;.</p>');
    expect(html).toContain('<p><b>Test.</b> The new case fails on main.</p>');
    expect(html).toContain('Issue manager: sonnet, medium effort');
    // What the person sent is the picture at the left of the card, as on a prayer-robin card: Before, then an empty After.
    expect(html).toContain('<div class="ishort"><div class="ipic"><div class="shots"');
    expect(html).toContain('<img alt="" loading="lazy" data-feedpic="f1" data-what="screenshot"><span class="cap">Before</span></button>');
    expect(html).toContain('<div class="shotbox none"><span class="cap">After</span><small>The fix changes no screen.</small></div>');
    expect(html).not.toContain('Show screenshot');
    // A display fix: the screen before the fix and after it, each loaded for the signed-in admin.
    const shown = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record({ beforeAfter: true }) }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(shown).toContain('<img alt="" loading="lazy" data-fixpic="LAN-9" data-what="before"><span class="cap">Before</span>');
    expect(shown).toContain('<span class="arrow" aria-hidden="true">→</span>');
    expect(shown).toContain('<img alt="" loading="lazy" data-fixpic="LAN-9" data-what="after"><span class="cap">After</span>');
    expect(shown).toContain('data-after="with the fix, pull request 7"');
    expect(draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record({ pr: 5, beforeAfter: true }) }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null })).not.toContain('data-fixpic');
    // A video that shows an old screen (LAN-295, 2026-12-21): the still of the film beside the screen on main, each with
    // Claude's sentence under it, also with no pull request.
    const card = { title: null, context: null, problem: 'The video shows the old page.', known: null, solution: 'Film the video again.',
      beforeSays: 'What translators see in the video now.', afterSays: 'What the app shows since Dec 18.' };
    const film = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record({ pr: null, decision: 'none', beforeAfter: true, card }) }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(film).toContain('data-fixpic="LAN-9" data-what="before"');
    expect(film).toContain('data-fixpic="LAN-9" data-what="after"');
    expect(film).toContain('<figcaption>What translators see in the video now.</figcaption>');
    expect(film).toContain('<figcaption>What the app shows since Dec 18.</figcaption>');
    expect(film).toContain('data-after="What the app shows since Dec 18."');
    // One sentence alone is not a pair of words: the pictures keep the page's own words.
    expect(draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record({ beforeAfter: true, card: { ...card, afterSays: null } }) }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null })).not.toContain('figcaption>What translators');
    // A change that merges by itself has no Merge button; every one that waits on a developer has one (2026-12-15, LAN-295),
    // with its pictures or without them.
    expect(shown).not.toContain('data-issuemerge');
    const merge = '<button type="button" class="primary" data-issuemerge="LAN-9">Merge pull request 7</button>';
    draw.fixes({ state: 'ok', data: { prs: open } });
    const approve = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record({ beforeAfter: true, decision: 'waits', reason: 'decision', why: 'A screen change waits on a developer.' }) }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(approve).toContain(merge);
    expect(approve).toContain('data-what="after"');
    const plain = (over: Row = {}) => draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record({ decision: 'waits', reason: 'review', why: 'The change is in a server job.', ...over }) }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(plain()).toContain(merge);
    expect(plain()).toContain('>Review pull request 7</a>');
    expect(plain()).not.toContain('Review pull request 7" class="button dark"');
    // Not while a check fails (the gate holds it whatever the word), nor while a message to Claude waits for its answer.
    expect(plain({ reason: 'checks' })).not.toContain('data-issuemerge');
    expect(draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record({ decision: 'waits', reason: 'review' }) }, notes: { 'LAN-9': [{ id: 'n1', text: 'merge it', state: 'waiting', at: '2026-12-15T21:00:00Z' }] }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null })).not.toContain('data-issuemerge');
    // What the fix changes for the people, in Claude's plain words, leads the Next line; the pull request's title, written
    // for a developer, shows only when Claude wrote no words (Caleb Koster, 2026-12-15, on LAN-295 and pull request 1152).
    const said = plain({ card: { title: null, context: null, problem: 'Admins see a warning each day.', known: '121 runs stopped at the limit.', solution: 'Admins see the warning only when a <video> upload fails.', causeProof: '121 of 121 runs.' } });
    expect(said).toContain('<p class="ifixwords"><b>What the fix changes:</b> Admins see the warning only when a &#60;video&#62; upload fails.</p>');
    expect(said).toContain('waits on a developer\'s merge.');
    expect(said).not.toContain('<small class="muted">A fix</small>');
    expect(plain()).toContain('<small class="muted">A fix</small>');
    expect(plain()).not.toContain('ifixwords');
    // Whether Claude proved that the fix works, and how, beside the cause (Caleb Koster, 2026-12-15, on LAN-378).
    expect(plain()).toContain('<h5 class=\"imh\">Fix · proven</h5><p>A test in the change fails without the fix and passes with it.</p></div>');
    expect(plain()).toContain('Fix proven');
    expect(plain({ card: { problem: 'P.', solution: 'S.', proven: 'A new test taps Start twice, as the translator did.', causeProof: '9 of 9 taps.' } })).toContain('<h5 class=\"imh\">Fix · proven</h5><p>A new test taps Start twice, as the translator did.</p></div>');
    expect(plain({ proof: null, beforeAfter: true })).toContain('<p>The pictures show the screen before the fix and with it.</p>');
    expect(plain({ proof: null })).toContain('<h5 class=\"imh\">Fix · not proven</h5><p>Claude wrote no proof that the fix works. Read the change before you merge it.</p></div>');
    expect(plain({ reason: 'cause' })).toContain('<h5 class=\"imh\">Fix · not proven</h5>');
    expect(plain({ reason: 'reviewer' })).toContain('A second Claude read the change and asks a developer to look.');
    // A record from before the managers wrote cards, given the cause in plain words later: that, not the code's place.
    expect(plain({ cause: 'listModel.ts line 42.', card: { known: 'The list sorts the chapters as words.', solution: 'S.', causeProof: 'All 9 lists.' } })).toContain('<h5 class=\"imh\">Cause · proven</h5><p>The list sorts the chapters as words.</p><p><small class="muted">The proof:</small> All 9 lists.</p></div>');
    // Never proven from the verdict alone (Caleb Koster, 2026-12-15, on LAN-322): with no proof of the cause, the cause
    // is what Claude found so far, and the fix's test does not prove that the change ends the problem.
    const unproven = plain({ verdict: 'review', cause: 'Not proven yet. The sync time holds a frozen tab.', card: { known: 'A browser stops a hidden tab.', solution: 'S.', proven: 'A test leaves 20 frozen minutes out.' } });
    expect(unproven).toContain('<h5 class=\"imh\">Cause · not proven yet</h5><p><small class="muted">What Claude found so far:</small> A browser stops a hidden tab.</p></div>');
    expect(unproven).toContain('<h5 class=\"imh\">Fix · not proven</h5><p>The cause is not proven, so nothing shows yet that the change ends the problem. What the test shows: A test leaves 20 frozen minutes out.</p></div>');
    expect(unproven).not.toMatch(/Cause proven|Fix proven|Cause · proven|Fix · proven/);
    // A proven cause, and a test that does less than the person did: the fix is not proven, in Claude's words (LAN-378).
    const rule = plain({ card: { problem: 'P.', solution: 'S.', causeProof: 'All 2 records.', notProven: 'A test checks the rule for a second tap. No test taps twice in the app.' } });
    expect(rule).toContain('<h5 class=\"imh\">Fix · not proven</h5><p>A test checks the rule for a second tap. No test taps twice in the app.</p></div>');
    expect(rule).toContain('<h5 class=\"imh\">Cause · proven</h5>');
    expect(plain({ verdict: 'review', card: null })).toContain('<h5 class=\"imh\">Cause · not proven yet</h5><p><small class="muted">What Claude found so far:</small> listModel.ts line 42 sorts labels as text.</p></div>');
    expect(plain({ verdict: 'unconfirmed', card: { problem: 'P.', solution: 'S.', causeProof: 'All 9 lists.' } })).toContain('<h5 class=\"imh\">Cause · not proven yet</h5>');
    // A record of another pull request: its reasons are not under this one, the pictures of the problem still are.
    const other = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': record({ pr: 5 }) }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(other).not.toContain('What Claude did');
    expect(other).toContain('data-feedpic="f1"');
    draw.fixes({ state: 'ok', data: { prs: [] } });
    const waits = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': none }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(waits).toContain('<span class="ipill you">Waits on you</span>');
    // Never "a developer decides" alone: what Claude found, and what happens next.
    expect(waits).not.toContain('A developer decides');
    expect(waits).not.toContain('Claude wrote no fix');
    expect(waits).toContain('<p class="inext"><b>The cause is not proven yet.</b> The cause is not proven.</p><small class="muted">Claude does not start again by itself. Tell Claude what to do, in the box below.</small>');
    const found = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': { ...none, reason: 'not_a_bug', why: 'The dashboard counted the wait for a connection.' } }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(found).toContain('<p class="inext"><b>Claude found no bug.</b> The dashboard counted the wait for a connection.</p><small class="muted">Close the issue when you agree.');
    const choice = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': { ...none, reason: 'decision', why: 'Pick where Remove goes.' } }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(choice).toContain('<p class="inext"><b>Claude needs your choice.</b> Pick where Remove goes.</p>');
    expect(waits).toContain('<b>The cause is not proven yet.</b> The cause is not proven.');
    const going = draw.userIssuesHtml({ issues: [issue()], fixes: { 'LAN-9': { ...none, plan: { next: 'Run a probe of the sync.', steps: '1. Probe.', nextAt: '2000-01-01T00:00:00Z', tries: 1, at: '2000-01-01T00:00:00Z' } } }, open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null });
    expect(going).toContain('<span class="ipill claude"><i class="tdot" aria-hidden="true"></i>Claude proves the cause</span>');
    expect(going).toContain('<p class="inext"><b>Next:</b> Run a probe of the sync.<br><small class="muted">Claude does it at the next run of the watch · try 1 of 3 · each 2 hours or more</small></p>');
    expect(going).not.toContain('A developer decides');
    // Before the database keeps records, a card is as it was.
    expect(draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null })).not.toMatch(/What Claude did|data-shot/);
    draw.fixes(null);
  });

  it('says each reason a fix waits, as the gate names them', async () => {
    const { REASONS } = await import('../../../scripts/agent-team.mjs');
    expect(Object.keys(logic.FIX_REASON)).toEqual(REASONS);
  });

  it('are in the page, which still has no style attribute', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain('function issueCard(c)');
    expect(html).toContain('userissues(d) { return userIssuesHtml(liveIssues(d)); }');
    expect(html).not.toMatch(/<[a-z][^>]*\sstyle=/);
  });
});

describe('the cause on a card (Caleb Koster, 2026-12-14, LAN-380)', () => {
  const base = { open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null };
  const watch = { problem: 'A reviewer turns on Notifications, and the switch goes back to off.', known: 'All hits are on one update.', solution: 'Find why the registration fails.' };
  const decided = { decision: 'none', reason: 'decision', why: 'Choose: make the Google push project, or remove the switch.', pr: null, verdict: 'decision', model: 'opus', effort: 'high',
    summary: null, cause: 'The Android app has no Google push project, so Android refuses each phone.', proof: null, review: null, twins: null, runUrl: null, at: '2026-12-04T09:40:00Z', pictures: [],
    card: { title: null, context: null, problem: null, known: null, solution: null, causeProof: 'All 11 failures are on Android, on 6 app versions.' } };

  it('shows the cause Claude proved, not the watch\'s first guess, and drops the watch\'s old idea of a fix under Claude\'s choice', () => {
    draw.fixes({ state: 'ok', data: { prs: [] } });
    const html = draw.userIssuesHtml({ ...base, issues: [issue(watch)], fixes: { 'LAN-9': decided } });
    expect(html).toContain('Cause proven · ');
    expect(html).toContain('<h5 class=\"imh\">Cause · proven</h5><p>The Android app has no Google push project, so Android refuses each phone.</p><p><small class="muted">The proof:</small> All 11 failures are on Android, on 6 app versions.</p></div>');
    expect(html).not.toContain('All hits are on one update.');
    expect(html).not.toContain('Find why the registration fails.');
    expect(html).toContain('<b>Claude needs your choice.</b> Choose: make the Google push project, or remove the switch.');
  });

  it('shows the manager\'s own card line as the cause when it wrote one', () => {
    const html = draw.userIssuesHtml({ ...base, issues: [issue({ ...watch, known: 'Android gives a push address only to apps with a Google push project.', carded: true })], fixes: { 'LAN-9': decided } });
    expect(html).toContain('<h5 class=\"imh\">Cause · proven</h5><p>Android gives a push address only to apps with a Google push project.</p><p><small class="muted">The proof:</small>');
    // The same record with no proof of the cause: not proven, whatever the verdict (LAN-322, 2026-12-15).
    const noProof = draw.userIssuesHtml({ ...base, issues: [issue(watch)], fixes: { 'LAN-9': { ...decided, card: null } } });
    expect(noProof).toContain('Cause not proven yet · ');
    expect(noProof).toContain('<h5 class=\"imh\">Cause · not proven yet</h5><p><small class="muted">What Claude found so far:</small> The Android app has no Google push project, so Android refuses each phone.</p></div>');
  });

  it('says the cause is not proven yet while nobody proved it, and shows the watch\'s line as what the records show', () => {
    const unproven = { ...decided, verdict: 'unconfirmed', reason: 'unconfirmed', why: null, cause: null };
    for (const fixes of [{}, { 'LAN-9': unproven }]) {
      const html = draw.userIssuesHtml({ ...base, issues: [issue(watch)], fixes });
      expect(html).toContain('Cause not proven yet · ');
      expect(html).toContain('<h5 class=\"imh\">Cause · not proven yet</h5><p><small class="muted">What the records show:</small> All hits are on one update.</p></div>');
    }
    const noBug = draw.userIssuesHtml({ ...base, issues: [issue(watch)], fixes: { 'LAN-9': { ...decided, verdict: 'not_a_bug', reason: 'not_a_bug' } } });
    expect(noBug).toContain('<h5 class=\"imh\">Cause · no bug found</h5>');
  });
});

describe('an image on each card', () => {
  const base = { open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null };
  const steps = [{ where: 'Person', text: 'Taps <Play>.', wrong: false }, { where: 'Browser', text: 'The request is refused.', wrong: true }];
  const waits = (over: Row = {}): Row => ({ decision: 'none', reason: 'decision', why: 'A developer decides.', pr: null, verdict: 'decision', model: 'opus', effort: 'high', summary: null, cause: null,
    proof: null, review: null, twins: null, runUrl: null, at: '2026-11-19T00:00:00Z', pictures: [], ...over });

  it('draws the diagram of an issue with no picture of the screen: each step as text, the wrong one marked', () => {
    const html = draw.userIssuesHtml({ ...base, issues: [issue()], diagrams: { 'LAN-9': steps } });
    expect(html).toContain('<ol class="idiagram"');
    expect(html).toContain('<li><b>Person</b>Taps &#60;Play&#62;.</li><li class="wrong"><b>Browser</b>The request is refused.</li>');
    expect(html).toContain('(this goes wrong)');
    expect(draw.userIssuesHtml({ ...base, issues: [issue()] })).not.toContain('idiagram');
  });

  it('shows the picture of the screen in place of the diagram when the picture job made one', () => {
    const html = draw.userIssuesHtml({ ...base, issues: [issue()], diagrams: { 'LAN-9': steps }, fixes: { 'LAN-9': waits({ before: true }) } });
    expect(html).toContain('<img alt="" loading="lazy" data-fixpic="LAN-9" data-what="before"><span class="cap">Before</span>');
    expect(html).not.toContain('idiagram');
    expect(html).not.toContain('data-what="after"');
  });

  it('points to the Research page under the cards', () => {
    expect(draw.userIssuesHtml({ ...base, issues: [] })).toContain('<a href="#g/research">Research</a>');
    expect(draw.userIssuesHtml({ ...base, issues: [issue()] })).toContain('<a href="#g/research">Research</a>');
  });

  it('says what the after-merge check found, with its proof and a link to the pull request (2026-12-15)', () => {
    const proof = 'Translators on the new update no longer lose a recording: 0 of 412 uploads failed.';
    const d = { ...base, issues: [issue()], mergeChecks: { 'LAN-9': [{ pr: 674, finding: 'fixed', proof, missing: null, foundPr: null, checkAt: null }] } };
    draw.data(d);
    const html = draw.userIssuesHtml(d);
    draw.data(null);
    expect(html).toContain('After the merge');
    expect(html).toContain('Fixed by <a href="https://github.com/o/r/pull/674" target="_blank" rel="noopener noreferrer">pull request 674</a>. Proven:</b> ' + proof);
  });
});


describe("Claude's answer in the talk", () => {
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const said = new Function('esc', `${ISSUE_LOGIC}; return saidHtml;`)(esc) as (t: string) => string;
  it('shows the lead in bold, numbered steps, and a command in a box under its step', () => {
    const html = said('I cannot find it. Why.\n\n1. Run this:\n```\nnpm run diag -- <id>\n```\n2. Read `profile id`.\n\nNo change.');
    expect(html).toBe('<p><strong>I cannot find it.</strong> Why.</p><ol><li>Run this:<pre><code>npm run diag -- &#60;id&#62;</code>' +
      '<button type="button" class="copy" data-copy-code aria-label="Copy">Copy</button></pre></li><li>Read <code>profile id</code>.</li></ol><p>No change.</p>');
  });
  it('puts the steps of an answer on one line on their own lines, only when they count 1, 2, 3', () => {
    expect(said('Do this. 1) Run x. 2) Read y.')).toBe('<p><strong>Do this.</strong></p><ol><li>Run x.</li><li>Read y.</li></ol>');
    expect(said('See line 361) and 2) here.')).toBe('<p><strong>See line 361) and 2) here.</strong></p>');
  });
  it('shows the commands of an answer on one line as code, and a last "Also:" as its own paragraph', () => {
    const html = said("I cannot find it. 1) Run: npm run diag -- --hosted timeline <install id> --days 3. The id is in the notes. " +
      "2) Run this as the owner: select email from auth.users where id = '<id>'. Also: the host refused the files.");
    expect(html).toBe('<p><strong>I cannot find it.</strong></p><ol><li>Run: <code>npm run diag -- --hosted timeline &#60;install id&#62; --days 3</code>. The id is in the notes.</li>' +
      '<li>Run this as the owner: <code>select email from auth.users where id = &#39;&#60;id&#62;&#39;</code>.</li></ol><p>Also: the host refused the files.</p>');
    // Prose that only has the word stays prose; an answer with code marks keeps its own.
    expect(said('Please select one. Then go.')).toBe('<p><strong>Please select one.</strong> Then go.</p>');
    expect(said('Run `npm run x` now.')).toBe('<p><strong>Run <code>npm run x</code> now.</strong></p>');
  });
  it('escapes every word, also inside code and bold', () => {
    const html = said('<img src=x onerror=alert(1)> **<b>** `<script>`');
    expect(html).not.toMatch(/<img|<b>|<script/);
  });
});

describe('what Claude learned from your answers', () => {
  it('lists each rule with where it came from and Remove, and says when there is none yet', () => {
    const lessons = [{ id: '0d000000-0000-4000-8000-00000000c0de', at: '2026-12-04T17:00:00Z', issue: 'LAN-381', text: 'Keep the 11-19 rule: a screen change waits for a developer <with pictures>.' }];
    const html = draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null, lessons });
    expect(html).toContain('What Claude learned from your answers');
    expect(html).toContain('&#60;with pictures&#62;');
    expect(html).toContain('from LAN-381');
    expect(html).toContain('data-lessonoff="0d000000-0000-4000-8000-00000000c0de"');
    expect(draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null, lessons: [] })).toContain('none yet');
    // Before the migration, no list.
    expect(draw.userIssuesHtml({ issues: [issue()], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null })).not.toContain('What Claude learned');
  });
});
