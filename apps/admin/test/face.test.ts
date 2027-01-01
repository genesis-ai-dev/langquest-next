import { describe, expect, it } from 'vitest';
import { cardWordProblems, FACE_LIMITS as WORD_LIMITS } from '../../../scripts/card-words.mjs';
import { ISSUE_LOGIC, ISSUE_SCRIPT } from '../src/pageIssues';
import { MERGE_CHECK_LOGIC, MERGE_CHECK_SCRIPT } from '../src/pageMergeChecks';
import { SEND_LOGIC, SEND_SCRIPT } from '../src/pageSends';
import { WAY_WORDS } from '../src/wayWords';
import { ruledData, WAY_JS } from './ruled';

// The face of every card (docs/card-words.md "The face of a card"): Caleb Koster, 2026-12-16, on the LAN-295 card,
// "I open the card and get assaulted with this wall of text". Five short lines, the rest under Details, closed.

type Row = Record<string, unknown>;
type Face = Record<string, unknown>;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const logic = new Function('esc', `${WAY_JS} ${ISSUE_LOGIC}; return { FACE_LIMITS, sentencesOf, firstSaid, quoteOf, issueTodo, issueNext, todoHtml, issueSoFar, faceHtml, faceWordCount, talkParts };`)(esc) as {
  FACE_LIMITS: { line: number; soFar: number; face: number; title: number };
  sentencesOf: (t: string) => string[]; firstSaid: (t: string) => string; quoteOf: (t: string, n: number) => string;
  issueTodo: (o: Row) => string; issueNext: (o: Row) => { todo: string; ask: { label: string; text: string } | null; short?: string; ways?: { label: string; text: string }[] };
  todoHtml: (issue: string, next: { todo: string; ask: unknown }) => string; issueSoFar: (o: Row) => string; faceHtml: (f: Face) => string; faceWordCount: (f: Face) => number;
  talkParts: (h: string) => { log: string; box: string; live: string };
};

const draw = new Function(`
  ${WAY_JS}
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const when = (iso) => iso ? 'then' : 'never', num = String, stat = () => '', NOW = '', LAST_WEEK = '';
  const safeLink = (l) => String(l || '').startsWith('https://') ? l : '';
  const PR_URL = 'https://github.com/o/r/pull/', prLink = (p) => 'PR ' + p.number;
  const pictureStrip = (p) => p && p.length ? '<i>pictures</i>' : '';
  const detailParts = (t) => String(t || '').split('|'), cardId = (a) => a.kind, languageName = (c) => 'language ' + c;
  const cardLink = (x) => '<a href="' + x.link + '">Open</a>', vicon = (k) => '<i>' + k + '</i>';
  const FIX_STATE = { open: 'It merges itself.' }, ADMIN_LEVEL = {}, SUGGESTION_KINDS = {};
  const document = { addEventListener() {}, getElementById() { return null; } };
  let VIDEOS = null, results = {}, udata = null;
  const userIssuesData = () => udata;
  const claimTag = () => "", claimButton = () => "", closeButton = () => "", mineClaims = () => null;
  const ilMode = 'cards', ilSwitch = () => '', ilFrame = () => '';
  let ilIssues = [], ilMarked = 0, ilTab = 'all';
  ${SEND_LOGIC}
  ${SEND_SCRIPT}
  let fixData = null;
  ${MERGE_CHECK_LOGIC}
  ${MERGE_CHECK_SCRIPT}
  ${ISSUE_LOGIC}
  ${ISSUE_SCRIPT}
  return { userIssuesHtml, fixes: (f) => { fixData = f; }, data: (d) => { udata = d; }, issueOpen };
`)() as { userIssuesHtml: (d: Row) => string; fixes: (f: unknown) => void; data: (d: Row | null) => void; issueOpen: Set<string> };

// LAN-295 as production held it on 2026-12-16: the manager's card, the steps and the talk.
const LAN_295: Row = {
  issue: 'LAN-295', issueUrl: 'https://linear.app/t/issue/LAN-295', title: 'Ops dashboard warns each day that the YouTube upload job did part of its work', verdict: 'filed', state: 'In Progress', closedAt: null,
  fixedBy: null, fixedAt: null, keys: ['ops:job-partial:tutorial_publish'], people: 0, firstAt: '2026-11-17T08:00:00Z', lookedAt: '2026-12-16T04:00:00Z', carded: true,
  context: 'Each morning a server job puts the chosen tutorial videos on YouTube.',
  // The first sentence as the new rule asks (20 words or fewer), the rest under Details.
  problem: 'The team\'s admins see a daily warning that the YouTube upload job did only part of its work. No upload failed.',
  known: 'The job counted each stop at YouTube\'s daily limit as work left undone. From Dec 8 to Dec 15, all 74 runs got the warning, and no upload failed.',
  solution: 'The team\'s admins see the warning only when an upload or a step of the job fails. Videos that wait more than 30 hours still show on the dashboard.',
  also: 'The nightly film workflow fails for a different reason.'
};
const FIX: Row = { decision: 'waits', reason: 'stalled', pr: 1152, verdict: 'review', at: '2026-12-15T23:56:00Z', pictures: [],
  card: { problem: LAN_295.problem, known: LAN_295.known, solution: LAN_295.solution, proven: 'New tests run the job against a fake YouTube that uses up its daily limit.' } };
const NOTES = [
  { at: '2026-12-15T21:52:00Z', text: 'What does pr 1152 do?', state: 'answered', answeredAt: '2026-12-15T22:01:00Z', answer: 'Pull request 1152 is the draft fix of this issue. The fix stops the daily warning.', result: 'answered', pr: null },
  { at: '2026-12-15T22:58:00Z', text: 'merge it', state: 'answered', answeredAt: '2026-12-15T23:08:00Z', answer: 'I approved the draft fix in pull request 1152 as it is, and changed nothing. The draft fix merges when its checks pass.', result: 'changed', pr: 1152 }
];
const STEPS = [
  { at: '2026-12-15T23:56:00Z', kind: 'fix', pr: 1152, detail: { decision: 'waits', reason: 'stalled' } },
  { at: '2026-12-15T23:47:00Z', kind: 'handed', detail: {} },
  { at: '2026-12-15T23:08:00Z', kind: 'fix', pr: 1152, detail: { decision: 'merge' } },
  { at: '2026-12-15T22:59:00Z', kind: 'handed', detail: {} }
];
const PR = (over: Row = {}) => ({ number: 1152, title: 'LAN-295: the warning', url: 'https://github.com/o/r/pull/1152', state: 'open', mergedAt: null, issues: ['LAN-295'], draft: true, ...over });
const words = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&#\d+;/g, "'").split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;

describe('the face of a card', () => {
  it('keeps the same limits as the word standard', () => {
    expect(logic.FACE_LIMITS).toEqual({ line: WORD_LIMITS.line, soFar: WORD_LIMITS.soFar, face: WORD_LIMITS.face, title: WORD_LIMITS.title });
  });

  it('splits sentences at their end, not at a dot inside a word or a number', () => {
    expect(logic.sentencesOf('The app waits 4.2 s in server/x.ts. Then it stops. "Yes," the admin says.')).toEqual(['The app waits 4.2 s in server/x.ts.', 'Then it stops.', '"Yes," the admin says.']);
    expect(logic.firstSaid('')).toBe('');
    expect(logic.quoteOf('one two three four', 3)).toBe('one two three…');
  });

  it('says what to do from what is true now: a conflict stops the merge, whatever Claude wrote (LAN-295)', () => {
    const conflict = logic.issueTodo({ way: { tab: 'you' }, pr: PR({ conflict: true }), fix: FIX, notes: [], issue: 'LAN-295', canMerge: false });
    expect(conflict).toBe('Pull request 1152 no longer fits the newest code. Tap Write the fix again.');
    // LAN-562: an admin does not edit code. The line asks only for the step the admin can take, in plain words.
    expect(conflict).not.toMatch(/conflict|\bmain\b|Fix the/);
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR(), fix: FIX, notes: [], issue: 'LAN-295', canMerge: true })).toBe('Tap Merge pull request 1152, or read it first.');
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR(), fix: FIX, notes: [{ state: 'waiting' }], issue: 'LAN-295' })).toBe('Nothing. Claude works on your message now.');
    expect(logic.issueTodo({ way: { tab: 'claude' }, pr: PR({ draft: false }), fix: FIX, notes: [] })).toBe('Nothing. Pull request 1152 merges by itself when its checks pass.');
  });

  it('never asks a person to merge a fix that nobody proved (Caleb Koster, 2026-12-16: "Do your job")', () => {
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR(), fix: FIX, notes: [], canMerge: true, proven: false })).toBe('Tap Prove the cause and the fix.');
    // A plan beside a pull request is for after its merge: nothing runs now, so the card never says that Claude does it.
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR(), fix: { ...FIX, plan: { next: 'Read the runs.' } }, notes: [], proven: false })).toBe('Tap Prove the cause and the fix.');
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR(), fix: FIX, notes: [], canMerge: true, proven: true })).toBe('Tap Merge pull request 1152, or read it first.');
  });

  it('gives a button for each What to do that asks for known words to Claude (Caleb Koster, 2026-12-22, LAN-517)', () => {
    const conflict = logic.issueNext({ way: { tab: 'you' }, pr: PR({ conflict: true }), fix: FIX, notes: [], issue: 'LAN-517' });
    expect(conflict.ask).toEqual({ label: 'Write the fix again', text: 'Write the fix again on the newest code. Pull request 1152 no longer fits it.' });
    // The line names the button by its label, so the reader finds it.
    expect(conflict.todo).toContain('Tap ' + conflict.ask!.label + '.');
    const html = logic.todoHtml('LAN-517', conflict);
    expect(html).toContain('<span class="tsaid">Pull request 1152 no longer fits the newest code. Tap Write the fix again.</span>');
    expect(html).toContain('data-faceask="LAN-517"');
    expect(html).toContain('data-text="Write the fix again on the newest code. Pull request 1152 no longer fits it."');
    expect(html).toContain('>Write the fix again</button>');
    expect(logic.issueNext({ way: { tab: 'you' }, pr: PR(), fix: { reason: 'checks' }, notes: [] }).ask).toEqual({ label: 'Fix the checks', text: 'Fix the failed check of pull request 1152.' });
    expect(logic.issueNext({ way: { tab: 'you' }, pr: PR(), fix: FIX, notes: [], proven: false }).ask!.label).toBe('Prove the cause and the fix');
    // No button where the admin's own words are needed, where nothing is to do, or while a message goes.
    expect(logic.issueNext({ way: { tab: 'you' }, pr: PR(), fix: FIX, notes: [], canMerge: true, proven: true }).ask).toBeNull();
    expect(logic.issueNext({ way: { tab: 'you' }, notes: [] }).ask).toBeNull();
    expect(logic.issueNext({ way: { tab: 'claude' }, pr: PR(), notes: [] }).ask).toBeNull();
    const sending = logic.issueNext({ way: { tab: 'you' }, pr: PR({ conflict: true }), notes: [{ local: true, state: 'sending', text: 'Write the fix again.' }] });
    expect(sending).toEqual({ todo: 'Nothing. Your message goes to Claude now.', ask: null });
    expect(logic.todoHtml('LAN-1', { todo: 'Nothing.', ask: null })).toBe('<span class="tsaid">Nothing.</span>');
  });

  // LAN-330, 2026-12-27: Claude's question had three ways, and the page showed only "Gone from the page".
  it('gives a button for each way of a question Claude asks, also after its last try', () => {
    const fix = { reason: 'decision', why: 'The repair changes the merge check. 1. Recommended: wait 5.5 hours, then check. 2. Skip until Monday. 3. No change.', plan: { next: 'Read.', tries: 4 } };
    const next = logic.issueNext({ way: { tab: 'you', gone: true }, fix, notes: [], issue: 'LAN-330' });
    expect(next.todo).toBe('Choose a way, or write your own answer in the box below.\n1. Recommended: wait 5.5 hours, then check.\n2. Skip until Monday.\n3. No change.');
    expect(next.short).toBe('choose a way');
    expect(next.ways!.map((w) => w.label)).toEqual(['Way 1', 'Way 2', 'Way 3']);
    expect(logic.todoHtml('LAN-330', next)).toContain('data-text="Do way 2: Skip until Monday.">Way 2</button>');
    // A question with no numbered ways asks for the admin's own words.
    const open = logic.issueNext({ way: { tab: 'you' }, fix: { reason: 'decision', why: 'Which name do you want?' }, notes: [] });
    expect([open.todo, open.ways, open.short]).toEqual(['Choose a way, in the box below: Which name do you want?', undefined, 'choose a way']);
  });

  // LAN-551, 2026-12-27: Claude had offered to close the draft fix as not needed, and the card asked to write it again.
  it('asks for a yes to the change Claude offered, unless a proven fix is ready to merge', () => {
    const offer = 'Close the draft fix, pull request 1152. The repair is already live.';
    const next = logic.issueNext({ way: { tab: 'you' }, pr: PR({ conflict: true }), fix: FIX, notes: [], offer });
    expect(next.todo).toBe('Claude offers this: Close the draft fix, pull request 1152. Tap Make this change.');
    expect(next.ask).toEqual({ label: 'Make this change', text: 'Make this change: ' + offer });
    expect(next.short).toBe('tap Make this change');
    expect(logic.issueNext({ way: { tab: 'you' }, pr: PR(), fix: FIX, notes: [], offer, canMerge: true, proven: true }).short).toBe('merge pull request 1152');
  });

  it('has a short action for the timeline only when a person acts', () => {
    expect(logic.issueNext({ way: { tab: 'nofix' }, notes: [] }).short).toBeUndefined();
    // For each answer of the one rule: a person acts, or the line starts with who does. An issue that nobody took asks nobody.
    for (const [why, s] of Object.entries(WAY_WORDS)) {
      const n = ['read', 'stuck', 'merges', 'day', 'repairs', 'again', 'deploys', 'outage'].includes(why) ? 1152 : null;
      const next = logic.issueNext({ way: { why, tab: s.tab, ...(why === 'over' ? { over: 1152 } : {}) }, pr: n ? PR({ conflict: why === 'stuck' }) : null, notes: [], issue: 'LAN-1', canMerge: true });
      expect(!!next.short, why + ': ' + next.todo).toBe(s.tab === 'you');
      expect(next.todo.startsWith('Nothing'), why + ': ' + next.todo).toBe(s.tab !== 'you' && why !== 'new');
    }
    expect(logic.issueNext({ way: { tab: 'you' }, notes: [] }).short).toBe('tell Claude what to do');
    expect(logic.issueNext({ way: { tab: 'you', gone: true }, notes: [] }).short).toBe('close it or tell Claude');
  });

  it('writes every What to do in card words, one short line', () => {
    const cases: Row[] = [
      { way: { tab: 'closed' }, issue: 'LAN-1' }, { way: { tab: 'you', back: true } }, { way: { tab: 'you', gone: true }, issue: 'LAN-1' }, { way: { tab: 'nofix', gone: true }, issue: 'LAN-1' },
      { way: { tab: 'you', gone: true }, issue: 'LAN-1', fix: { plan: { next: 'Read.', tries: 3 } } }, { way: { tab: 'you' }, offer: 'Close the draft fix. Nothing changes for translators.' },
      { way: { tab: 'you' }, pr: PR({ conflict: true }) }, { way: { tab: 'claude' }, pr: PR() }, { way: { tab: 'merged' } },
      { way: { tab: 'you' }, pr: PR(), fix: { reason: 'checks' } }, { way: { tab: 'you' }, pr: PR(), canMerge: true }, { way: { tab: 'you' }, pr: PR() },
      { way: { tab: 'you' }, pr: PR(), proven: false }, { way: { tab: 'you' }, pr: PR(), proven: false, fix: { plan: { next: 'Read.' } } },
      { way: { tab: 'nofix' }, fix: { plan: { next: 'Read.' } } }, { way: { tab: 'nofix' } }, { way: { tab: 'open' } },
      { way: { tab: 'you' }, fix: { reason: 'not_a_bug' }, issue: 'LAN-1' }, { way: { tab: 'you' } }, { way: { tab: 'you' }, notes: [{ state: 'working' }] },
      { way: { tab: 'you' }, notes: [{ local: true, state: 'sending' }] },
      ...Object.entries(WAY_WORDS).map(([why, s]) => ({ way: { why, tab: s.tab, ...(why === 'over' ? { over: 1152 } : {}) }, pr: PR(), issue: 'LAN-1' })),
      ...Object.entries(WAY_WORDS).filter(([why]) => !['read', 'stuck', 'merges', 'day', 'repairs'].includes(why)).map(([why, s]) => ({ way: { why, tab: s.tab }, issue: 'LAN-1' }))
    ];
    for (const c of cases) {
      const t = logic.issueTodo(c);
      expect(cardWordProblems(t), t).toEqual([]);
      for (const s of logic.sentencesOf(t)) expect(words(s), s).toBeLessThanOrEqual(logic.FACE_LIMITS.line);
      // The words a button sends are card words too: Claude and the next admin read them in the talk.
      const ask = logic.issueNext(c).ask;
      if (ask) expect(cardWordProblems(ask.text), ask.text).toEqual([]);
    }
  });

  it('says so far in at most three short sentences: found, what Claude tried, the last message and its answer', () => {
    const said = logic.issueSoFar({ firstAt: LAN_295.firstAt, people: 0, steps: STEPS, notes: NOTES });
    expect(said).toBe('Found Nov 17. Dec 15, an admin wrote "merge it" about pull request 1152. Claude answered. Claude wrote pull request 1152, then used all its tries to merge it.');
    expect(words(said)).toBeLessThanOrEqual(logic.FACE_LIMITS.soFar);
    expect(logic.issueSoFar({ firstAt: '2026-12-01T00:00:00Z', people: 3, steps: [{ at: '2026-12-02T00:00:00Z', kind: 'handed' }, { at: '2026-12-03T00:00:00Z', kind: 'handed' }], notes: [{ at: '2026-12-04T00:00:00Z', text: 'Why does this happen on every phone in the Kabwa team?', state: 'waiting' }] }))
      .toBe('Found Dec 1, 3 people hit it. Claude made 2 tries and has no fix yet. Dec 4, an admin wrote "Why does this happen on every phone in…". No answer yet.');
  });

  it('says which fix a message was about, and that the issue opened again after a merge, in the order of the days (LAN-295, 2026-12-21)', () => {
    // Caleb Koster, 2026-12-21: "Is the issue with this card that a dev tapped 'merge it' to resolve whatever this issue
    // is ... or another issue?" The card said "Pull request 1152 merged on Dec 17. Dec 15, an admin wrote "merge it"."
    const steps = [...STEPS, { at: '2026-12-17T19:11:00Z', kind: 'merged', pr: 1152 }, { at: '2026-12-19T11:11:00Z', kind: 'reopened' },
      { at: '2026-12-21T20:52:00Z', kind: 'handed', detail: {} }, { at: '2026-12-21T23:12:00Z', kind: 'fix', pr: 1381, detail: { decision: 'waits' } }];
    const said = logic.issueSoFar({ issue: 'LAN-295', firstAt: LAN_295.firstAt, people: 0, steps, notes: NOTES });
    expect(said).toBe('Found Nov 17. Dec 15, an admin wrote "merge it" about pull request 1152. Claude answered. Pull request 1152 merged on Dec 17, and LAN-295 opened again on Dec 19. Claude wrote pull request 1381 on Dec 21.');
    expect(words(said)).toBeLessThanOrEqual(logic.FACE_LIMITS.soFar);
    // Never a sentence of Claude's cut in the middle.
    expect(said).not.toContain('…');
    // The newest event is the message: its answer shows, whole.
    expect(logic.issueSoFar({ issue: 'LAN-295', firstAt: LAN_295.firstAt, steps: [], notes: NOTES }))
      .toBe('Found Nov 17. Dec 15, an admin wrote "merge it" about pull request 1152. Claude: I approved the draft fix in pull request 1152 as it is, and changed nothing.');
  });

  it('draws LAN-295 as five short lines, with the rest and the talk under Details, closed', () => {
    draw.data({ notes: { 'LAN-295': NOTES }, steps: { 'LAN-295': STEPS }, records: [] });
    draw.fixes({ state: 'ok', data: { prs: [PR({ conflict: true })] } });
    draw.issueOpen.add('LAN-295');
    const html = draw.userIssuesHtml(ruledData({ issues: [LAN_295], open: 1, closed: 0, fixed: 0, noiseWeek: 0, last: null, notes: { 'LAN-295': NOTES }, fixes: { 'LAN-295': FIX } }, [PR({ conflict: true })]));
    const face = html.slice(html.indexOf('<dl class="three face">'), html.indexOf('</dl>', html.indexOf('<dl class="three face">')) + 5);
    expect(face.match(/<dt>[^<]+<\/dt>/g)).toEqual(['<dt>What you see</dt>', '<dt>Why</dt>', '<dt>Fix</dt>', '<dt>So far</dt>', '<dt>What to do</dt>']);
    expect(face).toContain('Pull request 1152 no longer fits the newest code.');
    // The words of the face, its labels left out: within the limit.
    expect(words(face.replace(/<dt>[^<]+<\/dt>/g, ''))).toBeLessThanOrEqual(logic.FACE_LIMITS.face);
    // No Merge button on a pull request with a conflict: it cannot merge.
    expect(html).not.toContain('data-issuemerge');
    // The talk is under Details; the box to send a message is not.
    const details = html.indexOf('<details class="imore">');
    expect(html.indexOf('<p class="said you">merge it</p>')).toBeGreaterThan(details);
    expect(html.indexOf('<div class="tell">')).toBeGreaterThan(html.indexOf('</details>', details));
    expect(html).toContain('<details class="imore"><summary>Details</summary>');
    expect(html).not.toContain('<details class="imore" open');
    draw.data(null);
  });

  it('splits a talk into its past messages and its box', () => {
    expect(logic.talkParts('<div class="talk">a</div><div class="tell">b</div>')).toEqual({ log: '<div class="talk">a</div>', box: '<div class="tell">b</div>', live: '' });
    expect(logic.talkParts('<div class="talk">a</div>')).toEqual({ log: '<div class="talk">a</div>', box: '', live: '' });
    // Claude's work on the newest message leaves the talk, for the top of the card.
    const live = (n: number) => `<div class="ilive" data-live="LAN-${n}"><p>x</p><ol><li>y</li></ol></div>`;
    const parts = logic.talkParts(`<div class="talk">${live(1)}b${live(2)}c</div><div class="tell">b</div>`);
    expect(parts.live).toBe(live(2));
    expect(parts.log).toBe(`<div class="talk">${live(1)}b<small>Claude's work on it shows at the top of this card.</small>c</div>`);
    expect(logic.faceHtml({ see: '', why: '', todo: '' })).toBe('');
    expect(logic.faceWordCount({ see: 'One two three.', why: ['Not proven yet. ', 'Four five.'] })).toBe(8);
  });
});
