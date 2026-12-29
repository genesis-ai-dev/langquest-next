import { describe, expect, it } from 'vitest';
import { OPS_ACTIONS_LOGIC, OPS_ACTIONS_SCRIPT } from '../src/pageOpsActions';

type Action = Record<string, unknown> & { kind: string };
type Talk = { key: string; text: string; box?: string };
type Refusal = { why: string; notice: string | null; words: string | null; reread: string[] | null };

/**
 * The ops dashboard's actions, as the page runs them (pageOpsActions.ts OPS_ACTIONS_LOGIC): what a tap answers, and
 * what a refused tap says and gives back (LAN-419). The page's actions change live data, so their answers are tested.
 */
const logic = new Function(`${OPS_ACTIONS_LOGIC}; return { actionSaid, refusalOf, refusedWords, BUSY, AFTER };`)() as {
  actionSaid: (action: Action, body: Record<string, unknown>, page: unknown) => string;
  refusalOf: (action: Action, message: string, talk: Talk | null, boxValue: string) => Refusal;
  refusedWords: (status: number, body: unknown) => string;
  BUSY: Record<string, string>;
  AFTER: Record<string, string[]>;
};

/** The page's helpers, as plain stand-ins: the clock's words are fixed. */
const page = {
  num: (n: number) => n.toLocaleString('en'),
  languageName: (code: string) => (code === 'sw' ? 'Swahili' : code),
  emailKind: (id: string) => (id === 'comment' ? 'YouTube comments' : id),
  fixRunSaid: () => 'at about 10:20',
  watchSaid: () => 'at about 10:15',
  askNext: () => '10:30',
  startsSaid: 'Claude starts on it now.'
};

describe('what a tap answers when the app Worker took it', () => {
  it('says which emails an address gets after a checkmark, and that a new address gets every kind', () => {
    const tap = { kind: 'forward-kind', email: 'ana@example.org', what: 'comment' };
    expect(logic.actionSaid(tap, { result: 'on' }, page)).toBe('Saved. ana@example.org gets these emails from now on: YouTube comments.');
    expect(logic.actionSaid(tap, { result: 'off' }, page)).toBe('Saved. ana@example.org gets no more of these emails: YouTube comments.');
    expect(logic.actionSaid({ kind: 'forward-address', email: 'ana@example.org' }, { result: 'added' }, page)).toContain('every kind of email');
    expect(logic.AFTER['forward-kind']).toEqual(['ops']);
  });

  it('says when Claude reads a note on an issue: now when its run started, else at the next watch', () => {
    const note = { kind: 'user-issue-note', issue: 'LAN-7', text: 'merge it' };
    expect(logic.actionSaid(note, { run: 'started' }, page)).toBe('Sent. Claude starts on it now.');
    expect(logic.actionSaid(note, {}, page)).toBe('Sent. Claude reads it at the next run of the watch, at about 10:15.');
  });

  it('says where the answer to a question shows', () => {
    expect(logic.actionSaid({ kind: 'card-question' }, {}, page)).toBe('Sent. Claude starts on it at about 10:30. The answer shows under your question.');
    expect(logic.actionSaid({ kind: 'card-question' }, { run: 'started' }, page)).toBe('Sent. Claude starts on it now. The answer shows under your question.');
    // While the Claude plan is full what was sent is kept, and the page says until when (pageLimit.ts).
    const full = { ...(page as object), keptUntil: 'Wed 14:00' };
    const kept = 'Sent and kept. Claude\'s plan is used up: Claude starts on it after the plan starts again, Wed 14:00.';
    expect(logic.actionSaid({ kind: 'card-question' }, { run: 'started' }, full)).toBe(kept + ' The answer shows under your question.');
    expect(logic.actionSaid({ kind: 'user-issue-note', issue: 'LAN-7', text: 'merge it' }, { run: 'started' }, full)).toBe(kept);
    expect(logic.actionSaid({ kind: 'tutorial-note', tutorial: 'share', text: 'x', instruct: true }, { result: 'instructed' }, full)).toBe(kept);
    expect(logic.actionSaid({ kind: 'tutorial-fix', id: 'a' }, { result: 'fixing:LAN-9' }, full)).toContain('Sent as LAN-9. Claude\'s plan is used up: its agent team starts the app fix after the plan starts again, Wed 14:00.');
    expect(logic.actionSaid({ kind: 'report-issue', source: 'report', id: '1' }, { result: 'LAN-9', run: 'started' }, full)).toBe('Filed as LAN-9. Claude\'s plan is used up: its agent team takes it after the plan starts again, Wed 14:00.');
  });

  it('counts the lines resolved, one or many', () => {
    expect(logic.actionSaid({ kind: 'line-resolve', lines: ['a'] }, {}, page)).toBe('Resolved. It shows again when the problem comes back.');
    expect(logic.actionSaid({ kind: 'line-resolve', lines: ['a', 'b', 'c'] }, {}, page)).toBe('3 resolved. Each shows again when its problem comes back.');
  });

  it('names the issue an admin closed or claimed, with the status Linear set', () => {
    expect(logic.actionSaid({ kind: 'issue-close', issue: 'LAN-7' }, { result: 'Canceled' }, page)).toBe('You closed LAN-7. It is Canceled now.');
    // The Issues page (pageIssueList.ts): a new issue, a comment, and a change.
    expect(logic.actionSaid({ kind: 'issue-new', title: 'T' }, { result: 'LAN-580' }, page)).toBe('Filed as LAN-580.');
    expect(logic.actionSaid({ kind: 'issue-comment', issue: 'LAN-7', body: 'x' }, { result: 'ok' }, page)).toBe('Your comment is on LAN-7.');
    expect(logic.actionSaid({ kind: 'issue-change', issue: 'LAN-7', state: 'Live' }, { result: 'Live' }, page)).toBe('You changed LAN-7. It is Live now.');
    expect(logic.actionSaid({ kind: 'issue-change', issue: 'LAN-7', assignee: null }, { result: 'Todo' }, page)).toBe('You changed LAN-7.');
    expect(logic.actionSaid({ kind: 'issue-claim', issue: 'LAN-7' }, { result: 'claimed' }, page)).toBe('You claimed LAN-7.');
    expect(logic.actionSaid({ kind: 'issue-claim', issue: 'LAN-7' }, { result: 'released' }, page)).toBe('You released LAN-7.');
  });

  it('says whether an app fix waits for the admin, and the issue it was filed as', () => {
    expect(logic.actionSaid({ kind: 'tutorial-fix', askFirst: true }, { result: 'fixing:LAN-9' }, page))
      .toBe('Sent as LAN-9. Claude\'s agent team starts the app fix within 15 minutes. The fix waits for your yes before it merges.');
    expect(logic.actionSaid({ kind: 'tutorial-fix', askFirst: false }, { result: 'fixing:waiting' }, page))
      .toBe('Sent. It becomes an issue tonight, then Claude\'s agent team fixes the app. The fix merges by itself when it keeps the rules, and then the video is filmed again.');
  });

  it('says a suggestion\'s decision, with its Linear issue when one was filed', () => {
    expect(logic.actionSaid({ kind: 'tutorial-suggestion' }, { result: 'rejected' }, page)).toBe('Rejected.');
    expect(logic.actionSaid({ kind: 'tutorial-suggestion' }, { result: 'accepted:LAN-12' }, page)).toBe('Accepted, and filed as LAN-12.');
  });

  it('says the rest by their kind, and feedback last', () => {
    expect(logic.actionSaid({ kind: 'run', key: 'nightly' }, { result: 'started' }, page)).toBe('Started nightly.');
    expect(logic.actionSaid({ kind: 'run', key: 'nightly' }, { result: 'running' }, page)).toBe('nightly was running; nothing started.');
    expect(logic.actionSaid({ kind: 'tutorials-publish', items: [1, 2] }, { result: 'started' }, page)).toBe('2 chosen. Going up on YouTube now, 100 a day.');
    expect(logic.actionSaid({ kind: 'tutorial-filming', language: 'sw' }, { result: 'off' }, page)).toBe('Swahili is paused. Its videos on YouTube stay as they are.');
    expect(logic.actionSaid({ kind: 'tutorial-note' }, { result: 'instructed' }, page)).toBe('Sent. Claude starts the change at its next fix run, at about 10:20.');
    expect(logic.actionSaid({ kind: 'feedback' }, { result: 'read' }, page)).toBe('Feedback marked read.');
  });
});

describe('a refused tap', () => {
  const note = { kind: 'user-issue-note', issue: 'LAN-7', text: 'close it' };
  const talk = { key: 'issue:LAN-7', text: 'close it', box: 'note-LAN-7' };

  it('gives the admin\'s words back in the empty box, and says why it was not sent', () => {
    expect(logic.refusalOf(note, 'The issue is closed', talk, '')).toEqual({
      why: 'The issue is closed', notice: 'Not sent: The issue is closed Your words are back in the box.', words: 'close it', reread: ['ops', 'videos']
    });
  });

  it('keeps what the admin typed again while the tap went', () => {
    expect(logic.refusalOf(note, 'The issue is closed', talk, 'newer words').words).toBeNull();
  });

  it('asks a signed-out admin to sign in, and reads nothing again', () => {
    const r = logic.refusalOf(note, 'Signed out', talk, '');
    expect(r.notice).toBe('Not sent: You are signed out. Sign in, then send it again. Your words are back in the box.');
    expect(r.words).toBe('close it');
    expect(r.reread).toBeNull();
  });

  it('says the reason next to a button that sent no message, but nothing when the page shows its sign-in', () => {
    const close = { kind: 'issue-close', issue: 'LAN-7' };
    expect(logic.refusalOf(close, 'Not an admin', null, '')).toEqual({ why: 'Not an admin', notice: 'Not an admin', words: null, reread: ['ops'] });
    expect(logic.refusalOf(close, 'Signed out', null, '').notice).toBeNull();
    // A kind that reads no part again after its answer reads none after a refusal either.
    expect(logic.refusalOf({ kind: 'tutorial-something-new' }, 'No', null, '').reread).toBeNull();
  });

  it('says the app Worker\'s own reason, or its HTTP status when it sent none', () => {
    expect(logic.refusedWords(403, { error: 'Not an admin' })).toBe('Not an admin');
    expect(logic.refusedWords(502, {})).toBe('HTTP 502');
    expect(logic.refusedWords(500, null)).toBe('HTTP 500');
  });
});

describe('the page\'s actions use the tested parts', () => {
  it('every kind that says it is busy reads its parts again after', () => {
    for (const kind of Object.keys(logic.BUSY)) expect(logic.AFTER[kind], kind).toBeDefined();
  });

  it('perform and post call actionSaid, refusalOf and refusedWords, and keep no copy of their words', () => {
    expect(OPS_ACTIONS_SCRIPT).toContain('const said = actionSaid(action, body,');
    expect(OPS_ACTIONS_SCRIPT).toContain('const r = refusalOf(action, err.message, talk,');
    expect(OPS_ACTIONS_SCRIPT).toContain('throw new Error(refusedWords(res.status, body))');
    expect(OPS_ACTIONS_SCRIPT.split('Your words are back in the box.').length).toBe(2);
  });
});
