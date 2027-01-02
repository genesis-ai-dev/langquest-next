import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { failureOf } from '../../../scripts/contact-emails.mjs';
import { KINDS } from '../src/alertKinds';
import { CARD_LOGIC, CARD_SCRIPT } from '../src/pageCards';
import { FACE_LOGIC } from '../src/pageFace';
import { ISSUE_LOGIC, ISSUE_SCRIPT } from '../src/pageIssues';
import { START_LOGIC } from '../src/pageStart';
import { WAY_WORDS } from '../src/wayWords';
import type { Why } from '../../../server/issueWay';
import { nightlyAlerts } from '../src/sources/nightly';
import { WAY_JS } from './ruled';
import { contactEmailAlerts, contactFailureSaid } from '../src/sources/ops';

type Row = Record<string, unknown>;
interface Way { pill: [string, string]; at: number; steps: [string, string][] }
const logic = new Function(`${CARD_LOGIC}; return { lineCardId, cardHref, viewOf, lineWay, noBoxSaid, noWhere, nextSaid, LINE_STEPS };`)() as {
  lineCardId: (a: Row) => string;
  cardHref: (group: string, id: string) => string;
  viewOf: (hash: string, sections: { id: string }[]) => { name: string; id?: string; card?: string };
  lineWay: (f: Row, rule: Row | null) => Way;
  noBoxSaid: (state: string, read: boolean) => string;
  noWhere: (text: string, titles: string[]) => string;
  nextSaid: (state: string, own: boolean, asked: boolean, issue?: string) => string;
  LINE_STEPS: [string, string][];
};
const SECTIONS = [{ id: 'jobs' }, { id: 'userissues' }];

describe('each Overview line opens its card', () => {
  it('names a line\'s card as the Overview\'s row names it, and puts the card in the address', () => {
    expect(logic.lineCardId({ key: 'job-stopped', subject: 'blob_reconcile' })).toBe('line:job-stopped:blob_reconcile');
    expect(logic.lineCardId({ key: 'needs-you' })).toBe('line:needs-you');
    const href = logic.cardHref('jobs', 'line:route-5xx:/api/x y');
    expect(href).toBe('#g/jobs/line%3Aroute-5xx%3A%2Fapi%2Fx%20y');
    expect(logic.viewOf(href, SECTIONS)).toEqual({ name: 'group', id: 'jobs', card: 'line:route-5xx:/api/x y' });
    expect(logic.viewOf('#g/userissues/LAN-12', SECTIONS)).toEqual({ name: 'group', id: 'userissues', card: 'LAN-12' });
  });

  it('keeps the old addresses: a section, All and the Overview', () => {
    expect(logic.viewOf('#g/jobs', SECTIONS)).toEqual({ name: 'group', id: 'jobs' });
    expect(logic.viewOf('#all', SECTIONS)).toEqual({ name: 'all' });
    expect(logic.viewOf('', SECTIONS)).toEqual({ name: 'start' });
    expect(logic.viewOf('#g/nope/x', SECTIONS)).toEqual({ name: 'start' });
    // A broken card name opens the section at its top.
    expect(logic.viewOf('#g/jobs/%E0%A4%A', SECTIONS)).toEqual({ name: 'group', id: 'jobs' });
  });

  it('gives each state of a line its pill and its step, and shows no step that nothing recorded', () => {
    // rule: what its issue's own card says (pageIssues.ts issueWay), from the one rule.
    const rule = (why: Why) => ({ why, ...WAY_WORDS[why] });
    const way = (state: string, extra: Row = {}, r: Row | null = null) => logic.lineWay({ state, issues: ['LAN-1'], ...extra }, r);
    expect([way('none').pill[0], way('none').at]).toEqual(['Not an issue yet', 2]);
    expect([way('issue').pill[0], way('issue').at]).toEqual(['Claude acts next', 3]);
    expect(way('open', {}, rule('read')).pill).toEqual(['You', 'you']);
    expect(way('open', {}, rule('merges')).pill).toEqual(['Check runs', 'claude']);
    // A person decides, though no pull request is there; and no guess when the rule could not be read.
    expect(way('issue', {}, rule('choice')).pill).toEqual(['You', 'you']);
    expect(way('open').pill).toEqual(['Fix written', '']);
    expect([way('merged').pill[0], way('merged').at]).toEqual(['Fix merged', 5]);
    expect(way('stuck').steps[4]).toEqual(['Gone', 'still here after its check']);
    expect(way('noise').at).toBe(0);
    expect(way('person').at).toBe(0);
    expect(way('part', { fixed: 1, each: [{}, {}] }).pill[0]).toBe('1 of 2 issues have a fix');
    // Linear closed its issue: it waits for its check as after a merge; still on the page after it, Claude looks again
    // (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
    expect([way('closing').pill[0], way('closing').at]).toEqual(['Issue closed', 5]);
    expect([way('back').pill, way('back').at]).toEqual([['Claude looks again', 'claude'], 3]);
    expect(way('back').steps.map((st) => st[0])).toEqual(logic.LINE_STEPS.map((st) => st[0]));
    expect(way('back').steps[2]).toEqual(['Fix written', 'the problem shows again after its close']);
    // An instruction that waits for Claude's answer: Claude acts next.
    expect(way('issue', {}, rule('told')).pill).toEqual(['Claude reads your message', 'claude']);
    expect(logic.LINE_STEPS.map((s) => s[0])).toEqual(['Found', 'Filed', 'Fix written', 'Merged', 'Gone']);
  });

  it('says what to do once, on the card\'s face: beside the buttons only that the user issues are still read', () => {
    expect(logic.noBoxSaid('none', true)).toBe('');
    expect(logic.noBoxSaid('person', true)).toBe('');
    expect(logic.noBoxSaid('none', false)).toBe('Reading the user issues…');
    expect(logic.noBoxSaid('issue', true)).toBe('');
  });

  it('leaves the page\'s name out of a line\'s words: the row says its page beside them', () => {
    const titles = ['User issues', 'Tutorial videos', 'Support'];
    expect(logic.noWhere('17 suggestions for the tutorial videos wait for a yes or no (Tutorial videos).', titles)).toBe('17 suggestions for the tutorial videos wait for a yes or no.');
    expect(logic.noWhere('2 organizations waiting for a blue check (Support, Blue check requests).', titles)).toBe('2 organizations waiting for a blue check.');
    expect(logic.noWhere('3 problems wait for a later run: it looks at 20 each run (User issues). Then more.', titles)).toBe('3 problems wait for a later run: it looks at 20 each run. Then more.');
    // Brackets that are not a page's name stay.
    expect(logic.noWhere('1 webhook switched off (no reason 1).', titles)).toBe('1 webhook switched off (no reason 1).');
    expect(logic.noWhere('The job (Support) failed.', titles)).toBe('The job (Support) failed.');
  });

  it('opens the Map and the Systems page by their own addresses', () => {
    expect(logic.viewOf('#map', SECTIONS)).toEqual({ name: 'map' });
    expect(logic.viewOf('#stages', SECTIONS)).toEqual({ name: 'stages' });
    expect(logic.viewOf('#stages/film', SECTIONS)).toEqual({ name: 'stages', at: 'film' });
    expect(logic.viewOf('#systems', SECTIONS)).toMatchObject({ name: 'fold' });
  });

  it('says who acts next on a nightly test\'s issue', () => {
    expect(logic.nextSaid('stuck', true, false)).toContain('No agent works on it now. To get a fix, tell Claude what to do below.');
    // Who acts on an open one is the one rule's answer, on the card's face: some go to the fix team by themselves.
    expect(logic.nextSaid('issue', true, false)).toBe('');
    expect(logic.nextSaid('stuck', false, false)).toContain('tell Claude what to do below');
    expect(logic.nextSaid('stuck', true, true)).toContain('Claude has your instruction.');
    expect(logic.nextSaid('open', false, false)).toBe('');
    expect(logic.nextSaid('issue', false, false)).toBe('');
  });

  it('says plainly that Linear closed the issue and the problem shows now, never "Live" and "fixed" with "still here" (LAN-312)', () => {
    const said = logic.nextSaid('back', false, false, 'LAN-312');
    expect(said).toContain('LAN-312 is closed, but the problem shows on this page now.');
    expect(said).toContain('opens LAN-312 again');
    expect(said).toContain('write below');
    expect(said).not.toMatch(/fix merged|after the fix/i);
    expect(logic.nextSaid('back', false, true, 'LAN-312')).toContain('Claude has your instruction.');
  });

  it('draws the lines as cards at their part, and the Overview\'s rows link to them', async () => {
    const html = await page({ supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain('head + lines + counted(s.data)');
    expect(html).toContain("concat((results.container.alerts || []).map((a) => Object.assign({ part: 'container' }, a)))");
    expect(html).toContain("href: cardHref(row.group, lineCardId(a)), who: w.who");
    expect(html).toContain("cardHref('userissues', i.issue)");
    expect(html).toContain('data-card="\' + esc(storeCardId(platform, c.title))');
    expect(html).not.toContain('function partLines(');
    expect(html).not.toMatch(/ style="/);
  });
});

// The real path of a failed read of the contact mailbox (LAN-560): the job's own words (scripts/contact-emails.mjs),
// the line the dashboard makes of them (sources/ops.ts) and the card the page draws (pageCards.ts lineFace).
describe('a line that a person acts on says what that person does', () => {
  const card = new Function('KINDS', `
    const document = { addEventListener() {} };
    const esc = (s) => String(s ?? '');
    const tidy = (s) => String(s);
    ${FACE_LOGIC}
    ${START_LOGIC}
    ${CARD_LOGIC}
    ${CARD_SCRIPT}
    return (a) => {
      const t = splitAlert(tidy(a.text));
      const face = lineFace({ a, t, f: null, row: null, record: null, shown: null, pr: null, notes: [], why: 'person' });
      return { ...face, nobox: noBoxSaid('person', true) };
    };
  `)(KINDS) as (a: object) => { see: string; why: string; todo: string; nobox: string };
  const lineOf = (failure: string) => contactEmailAlerts({ emails: [], total: 0, week: 0,
    mailboxes: [{ mailbox: 'contact@langquest.org', readAt: '2026-12-19T10:00:00Z', failedAt: '2026-12-19T10:10:00Z', failure }] })[0]!;

  it('tells the staff to answer from the mailbox, and who sets the password, never "on this page"', () => {
    // The job's own words for a refused sign-in, and the words it sends when it has no password (contact-emails.mjs main).
    for (const failure of [failureOf(new Error('NO [AUTHENTICATIONFAILED] Authentication failed.')), 'No password: the GitHub secret CONTACT_MAILBOX_PASSWORD is not set.']) {
      const said = card(lineOf(failure));
      expect(said.todo).toBe('Read and answer new emails in the contact mailbox itself until this line goes.');
      expect(said.why).toBe("A developer gives the job the mailbox's password in GitHub.");
      expect(Object.values(said).join(' ')).not.toContain('on this page');
      // No code name of a setting or a secret on the card (docs/card-words.md).
      expect(Object.values(said).join(' ')).not.toMatch(/[A-Z]+_[A-Z_]+/);
    }
  });

  it('says each of the job\'s failures in the same plain words in the mailbox list, and keeps a failure that names no secret', () => {
    expect(contactFailureSaid(failureOf(new Error('socket closed')))).toBe("Reading the mailbox failed. A developer reads the job's log on GitHub for the cause.");
    expect(contactFailureSaid(failureOf(new Error('getaddrinfo ENOTFOUND')))).toBe(failureOf(new Error('getaddrinfo ENOTFOUND')));
    const said = contactFailureSaid(failureOf(new Error('NO [AUTHENTICATIONFAILED]')));
    expect(contactFailureSaid(said)).toBe(said);
    expect(contactFailureSaid(null)).toBeNull();
    expect(card(lineOf(failureOf(new Error('socket closed')))).todo).toBe('Read and answer new emails in the contact mailbox itself until this line goes.');
  });

  it('keeps the shared words for a line whose page is where the person acts', () => {
    const said = card({ key: 'join-requests-waiting', level: 'problem', text: '2 join requests wait.' });
    expect(said.todo).toBe('Do this yourself, on this page.');
    expect(said.nobox).toBe('');
  });
});

// LAN-756, 2027-01-01 (Caleb Koster: "Is this what it should look like?"): a night of tests broke, its issue is one that
// the watch does not have, and the card said only "Why (LAN-756)", with no action.
describe('a line whose issue the user issues do not have still has every line of a card', () => {
  const draw = new Function('KINDS', `
    ${WAY_JS}
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
    const document = { addEventListener() {} }, when = (iso) => (iso ? 'then' : 'never'), num = String, prLink = (p) => 'PR ' + p.number;
    const fixPrList = () => prs, userIssuesData = () => null;
    let prs = [], fixData = null;
    ${START_LOGIC}
    ${ISSUE_LOGIC}
    ${ISSUE_SCRIPT}
    ${CARD_LOGIC}
    ${CARD_SCRIPT}
    return (a, f, ways, list) => {
      prs = list;
      const t = splitAlert(a.text), row = lineRow(a.issues[0], t, f, ways);
      return { title: t.title, ...lineFace({ a, t, f, row, record: null, shown: null, pr: f.pr || null, notes: [], why: '' }) };
    };
  `)(KINDS) as (a: object, f: object, ways: object | null, prs: object[]) => Record<'title' | 'see' | 'why' | 'fix' | 'soFar' | 'todo', string | string[]>;
  const line = nightlyAlerts({ repo: 'o/r', runs: [{ workflow: 'guardrails.yml', title: 'Guardrails nightly', run: { number: 9, url: 'https://github.com/o/r/actions/runs/9', at: new Date().toISOString(), sha: 'abcdef12', conclusion: 'failure' },
    suites: [{ suite: 'Web UI suite', ran: null, passed: null, failed: true, broke: '20 tests failed, which is one cause rather than 20.', issues: [{ id: 'LAN-756', url: null }] }] }] })[0]!;

  it('says what people see, that the cause is not proven, and gives the button that starts Claude', () => {
    const face = draw(line, { state: 'issue', issues: ['LAN-756'] }, { 'LAN-756': { stage: 'start', who: 'person', why: 'new' } }, []);
    expect(face.title).toBe('Last night, 20 tests of the web app failed.');
    expect(face.see).toBe('Some of the work of translators and admins can fail in the web app.');
    expect(face.why).toEqual(['Not proven yet. ', 'Claude did not read the code and the records yet.', 'bad']);
    expect(face.fix).toBe('No fix yet.');
    expect(face.todo).toContain('No agent takes LAN-756 by itself. To start it, tap Start Claude.');
    expect(face.todo).toContain('data-faceask="LAN-756"');
  });

  it('says that nobody has to act when its fix merged, and what the page does not know before the rule is read', () => {
    const merged = { number: 12, state: 'merged', mergedAt: new Date().toISOString(), issues: ['LAN-756'] };
    const face = draw(line, { state: 'merged', issues: ['LAN-756'], pr: merged }, {}, [merged]);
    expect(face.fix[1]).toContain('PR 12 merged');
    expect(face.todo).toBe('Nothing. The fix merged, and the next night of tests checks it.');
    expect(face.why).toBe('');
    expect(draw(line, { state: 'issue', issues: ['LAN-756'] }, null, []).todo).toContain('could not read who acts next');
  });
});
