import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerProblems, checkFix, clearKind, fixRefusal, fixScope, makes, openPull, openPullOf, problemsOf, testVerdict } from './tutorial-review.mjs';
import { alreadyPassed, filmState, judged, passedNote, testFindings, testPrompt } from './tutorial-review-test.mjs';
import { afterMerge, groupsOf, leftOut, PROBLEMS_MAX, takeOf, withoutFixes } from './tutorial-review-group.mjs';
import { codeLines, gonePrompt, goneRefusal, mendedNow, provenGone } from './tutorial-review-gone.mjs';
import { clearKind as serverClearKind, parseReview } from '../server/tutorialFeedback';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('./flow.mjs', () => import('./testFlow'));
vi.mock('./flow.json', () => import('./testFlow.json'));

/**
 * Claude answers each waiting video problem, a fix passes when its own fault is gone, and a gone problem ends
 * (docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md).
 */

const id = (n: number) => `0d000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'a'.repeat(40);
const suggestion = (n: number, o: Record<string, unknown> = {}) => ({
  id: id(n), kind: 'screen', tutorial: 'record-a-passage', language: 'fr', title: 'Light the card', detail: 'x', madeAt: '2026-12-20T10:00:00Z',
  decision: null, editedAt: null, problem: null, inputs: [], fix: null, ...o
});

describe('every waiting problem gets an answer', () => {
  const left = (review: object, list: object[]) => answerProblems(review, { suggestions: list });

  it('names each one left out, but not one an admin edited, one a comment asked for, or a new video', () => {
    expect(left({}, [suggestion(1)])[0]).toContain(`Suggestion ${id(1)}`);
    expect(left({}, [suggestion(1, { editedAt: '2026-12-21T00:00:00Z' }), suggestion(2, { inputs: [{ kind: 'comment' }] }),
      suggestion(3, { kind: 'new', tutorial: null }), suggestion(4, { decision: 'rejected' })])).toEqual([]);
    for (const field of ['accept', 'gone', 'waits']) expect(left({ [field]: [{ suggestion: id(1), why: 'x' }] }, [suggestion(1)])).toEqual([]);
  });

  it('takes one accept or one waits for a problem and its repeats, and gone only for the one it names', () => {
    const both = [suggestion(1), suggestion(2, { problem: id(1), language: 'es' })];
    expect(left({ accept: [{ suggestion: id(2) }] }, both)).toEqual([]);
    expect(left({ waits: [{ suggestion: id(1), why: 'x' }] }, both)).toEqual([]);
    expect(left({ gone: [{ suggestion: id(1), why: 'x' }] }, both)).toHaveLength(1);
    expect(left({ accept: [{ suggestion: id(1) }, { suggestion: id(2) }] }, both)[0]).toContain('is the same problem');
    // A change on its way answers for the repeats; one that failed does not.
    const way = (state: string | null) => [suggestion(1, { decision: 'accepted', fix: state && { state } }), both[1]!];
    expect([null, 'working', 'open', 'failed', 'merged'].map((s) => left({}, way(s)).length)).toEqual([0, 0, 0, 1, 1]);
  });

  it('asks for each language of the app\'s words apart', () => {
    const words = [suggestion(1, { kind: 'code' }), suggestion(2, { kind: 'code', problem: id(1), language: 'es' })];
    expect(left({ accept: [{ suggestion: id(1) }] }, words)).toHaveLength(1);
    expect(left({ accept: [{ suggestion: id(1) }, { suggestion: id(2) }] }, words)).toEqual([]);
  });

  it('refuses two answers for one, an answer for none, and gone for what a comment asked for', () => {
    expect(left({ accept: [{ suggestion: id(1) }], waits: [{ suggestion: id(1), why: 'x' }] }, [suggestion(1)]).join()).toContain('more than one answer');
    expect(left({ gone: [{ suggestion: id(9), why: 'x' }] }, []).join()).toContain('no waiting suggestion');
    expect(left({ gone: [{ suggestion: id(1), why: 'x' }] }, [suggestion(1, { inputs: [{ kind: 'comment' }] })]).join()).toContain('a comment asked for');
    expect(left({ gone: [{ suggestion: id(1), why: 'x' }] }, [suggestion(1, { decision: 'accepted', fix: { state: 'failed' } })])).toEqual([]);
  });
});

describe('a change that stopped', () => {
  const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
  const stopped = (o: object = {}, s: object = {}) => suggestion(1, { decision: 'accepted', fix: { state: 'failed', at: ago(100), tries: 1, note: 'why=safety\nIt changed another file.', ...o }, ...s });
  const said = (review: object, list: object[]) => problemsOf({ sha, runUrl: '', ...review }, { suggestions: list, inputs: [] }, [], sha, { GITHUB_REPOSITORY: 'genesis-ai-dev/langquest-next', GITHUB_RUN_ID: '1' });
  const again = { accept: [{ suggestion: id(1), how: 'Change only the French words.' }] };

  it('gets an answer each night until its third try, whoever accepted it', async () => {
    expect((await said({}, [stopped()])).join()).toContain('accepted change that stopped');
    expect(await said(again, [stopped()])).toEqual([]);
    expect(await said({ waits: [{ suggestion: id(1), why: 'Show the whole list, or only the first check?' }] }, [stopped()])).toEqual([]);
    expect((await said({ accept: [{ suggestion: id(1) }] }, [stopped()])).join()).toContain('"how"');
    // Three tries: a developer has it.
    expect(await said({}, [stopped({ tries: 3 })])).toEqual([]);
    expect((await said(again, [stopped({ tries: 3 })])).join()).toContain('tried 3 times');
  });

  it('gets none while Claude tries again by itself, when a pull request mended it, or when a comment asked for it', async () => {
    expect(await said({}, [stopped({ at: ago(1), note: 'why=filmHeld\nx' })])).toEqual([]);
    expect(await said({}, [stopped({ again: ago(1) })])).toEqual([]);
    expect(await said({}, [stopped({}, { fixedBy: { pr: 5 } })])).toEqual([]);
    expect(await said({}, [stopped({}, { inputs: [{ kind: 'comment' }] })])).toEqual([]);
    // Its repeats wait for that try.
    expect(await said({}, [stopped({ again: ago(1) }), suggestion(2, { problem: id(1) })])).toEqual([]);
  });

  it('passes the Worker\'s check with how the next try differs, never the disguise', () => {
    const look = (o: object) => parseReview({ sha, runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1', accept: [{ suggestion: id(1), ...o }], sameFault: [{ tutorial: 'x', language: 'fr', suggestion: id(1) }] }).accept[0];
    expect(look({ how: 'Another part.' })).toMatchObject({ how: 'Another part.' });
    expect(look({})).toMatchObject({ how: null });
    for (const how of ['x'.repeat(301), 5, 'Open the calculator.']) expect(() => look({ how })).toThrow('how');
  });
});

describe('a problem that asks nothing of a person', () => {
  const answers = (review: object, o = {}) => answerProblems(review, { suggestions: [suggestion(1, o)] });

  it('is no wait: a film that must come first, a change already made, or a card to reject', () => {
    for (const why of ['The fix is made. No new film shows the fix yet, so wait for one.', 'Two earlier changes already mend both cut lights, so you can reject this card.', 'The button hides on purpose, so you can reject this card.']) {
      expect(answers({ waits: [{ suggestion: id(1), why }] }).join(), why).toContain('nothing to choose');
    }
    for (const why of ['You must choose if the video lights only the bar, or the whole card.', 'Swahili has no word for "a", so you must choose if these two lines need different words.']) expect(answers({ waits: [{ suggestion: id(1), why }] }), why).toEqual([]);
  });

  it('is answered with mended, for its repeats too, and once', () => {
    expect(answers({ mended: [{ suggestion: id(1), sha }] })).toEqual([]);
    expect(answerProblems({ mended: [{ suggestion: id(1), sha }] }, { suggestions: [suggestion(1), suggestion(2, { problem: id(1), language: 'es' })] })).toEqual([]);
    expect(answers({ mended: [{ suggestion: id(1), sha }], accept: [{ suggestion: id(1) }] }).join()).toContain('more than one answer');
  });

  it('is no new suggestion either', () => {
    const said = (title: string, detail: string) => answerProblems({ suggestions: [{ tutorial: 'x', title, detail }] }, { suggestions: [] });
    expect(said('The video stopped in all 16 languages, already mended', 'A viewer got no new video.').join()).toContain('asks for no change');
    expect(said('The video stops', 'A viewer sees it stop. You need to change nothing.\nFor the fix: x')).toHaveLength(1);
    expect(said('The video stops', 'A viewer sees it stop at step 4.\nFor the fix: the ids are already fixed there.')).toEqual([]);
  });

  it('is mended only by a change to the videos or the app, made after the film and not filmed since', () => {
    const film = { tutorial: 'x', language: 'fr', at: '2026-12-22T20:00:00Z', tonight: 'held', held: [] };
    const run = (m: object, o: { at?: string | null; files?: string[]; filmed?: string } = {}) => mendedNow([{ sha, ...m }], [suggestion(1)], [film], () => ({ at: o.filmed ?? '2026-12-20T09:00:00Z' }),
      { mergedAt: () => (o.at === undefined ? '2026-12-23T01:00:00Z' : o.at), filesOf: () => o.files ?? ['e2e/tutorials/x.ts'] });
    expect(run({ suggestion: id(1) })).toEqual({ mended: [{ suggestion: id(1), sha, at: '2026-12-23T01:00:00Z' }], films: [], problems: [] });
    expect(run({ tutorial: 'x' }).films).toEqual([film]);
    expect(run({ suggestion: id(1) }, { filmed: '2026-12-23T04:00:00Z' }).problems.join()).toContain('filmed again after');
    expect(run({ tutorial: 'x' }, { at: '2026-12-22T19:00:00Z' }).problems.join()).toContain('no commit on main made after');
    expect(run({ tutorial: 'x' }, { files: ['docs/admin.md'] }).problems.join()).toContain('changes no video');
    expect(run({ tutorial: 'x' }, { at: null }).problems).toHaveLength(1);
    for (const m of [{ tutorial: 'y' }, { tutorial: 'x', language: 'es' }, { suggestion: id(9) }]) expect(run(m).problems).toHaveLength(1);
  });

  it('is gone when lines of the app show it is on purpose, which the second Claude reads', async () => {
    const file = Array.from({ length: 200 }, (_, n) => `line ${n + 1}`).join('\n');
    const read = () => file;
    expect(codeLines('apps/mobile/src/A.tsx:3-4', read)).toBe('apps/mobile/src/A.tsx\nline 3\nline 4');
    for (const bad of ['apps/mobile/src/A.tsx', 'apps/mobile/src/A.tsx:4-3', 'apps/mobile/src/A.tsx:1-121', 'apps/mobile/../../.env.json:1-2', '.env.production:1-2', 'apps/mobile/src/A.tsx:900-901', null]) expect(codeLines(bad, read), String(bad)).toBeNull();
    const asked: string[] = [];
    const done = await provenGone([{ suggestion: id(1), why: 'It hides on purpose.', lines: 'apps/mobile/src/A.tsx:3-4' }, { suggestion: id(2), why: 'x', lines: 'README.md:1-2' }], [suggestion(1), suggestion(2)], '/none',
      { git: () => file, isAncestor: () => true, ask: async (prompt: string) => { asked.push(prompt); return { faults: [{ n: 1, gone: true, why: 'On purpose.' }] }; } });
    expect(done.gone.map((g) => g.suggestion)).toEqual([id(1)]);
    expect(done.problems.join()).toContain('"lines" is');
    expect(asked[0]).toContain('line 4');
  });

  it('passes the Worker\'s check: only what is about a suggestion is sent on', () => {
    const look = (o: object) => parseReview({ sha, runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1', ...o });
    const at = '2026-12-23T01:00:00Z';
    expect(look({ mended: [{ suggestion: id(1), sha, at }, { tutorial: 'x', sha }], sameFault: [{ tutorial: 'x', language: 'fr', suggestion: id(2) }] }))
      .toMatchObject({ mended: [{ suggestion: id(1), sha, at }], sameFault: [{ suggestion: id(2), language: 'fr' }] });
    for (const bad of [{ mended: [{ suggestion: id(1), sha: 'abc' }] }, { mended: [{ suggestion: 'x', sha }] }, { sameFault: [{ language: 'French', suggestion: id(1) }] }]) expect(() => look(bad)).toThrow();
  });
});

describe('a problem that is gone', () => {
  const status = (tonight: string, filmedAt = '2026-12-01T00:00:00Z', at = '2026-12-22T20:00:00Z') => ({ at, videos: [{ tutorial: 'record-a-passage', tonight, film: { filmedAt } }] });
  const merged = () => '2026-12-21T09:00:00Z';
  const entry = { suggestion: id(1) };

  it('needs a film that got to its end and is newer than the problem, when no change is named', () => {
    expect(goneRefusal(entry, suggestion(1), status('filmed', '2026-12-22T20:30:00Z'), merged)).toBeNull();
    expect(goneRefusal(entry, suggestion(1), status('held'), merged)).toBeNull();
    for (const s of [status('same'), status('failed', '2026-12-22T20:30:00Z'), null]) expect(goneRefusal(entry, suggestion(1), s, merged)).toContain('no "sha" names the change');
  });

  it('is shown gone by the test film of the very change that is named, though that film is older than the merge', () => {
    // The film was made before the merge and came in after it (docs/decisions/2026-12-24-the-test-film-is-the-new-film.md).
    const file = (merge: string) => ({ at: '2026-12-20T00:00:00Z', videos: [{ tutorial: 'record-a-passage', tonight: 'filmed', at: '2026-12-21T09:20:00Z', film: { filmedAt: '2026-12-21T07:00:00Z' }, testFilm: { pr: 7, merge, filmedAt: '2026-12-21T07:00:00Z' } }] });
    expect(goneRefusal({ ...entry, sha }, suggestion(1), file(sha), merged)).toBeNull();
    expect(goneRefusal({ ...entry, sha }, suggestion(1), file('b'.repeat(40)), merged)).toContain('nobody saw the change work');
  });

  it('needs a change on main after the problem, and a film made after that change; the app\'s words need no film', () => {
    const named = { ...entry, sha };
    const after = status('same', '2026-12-21T10:00:00Z');
    expect(goneRefusal(named, suggestion(1), after, merged)).toBeNull();
    expect(goneRefusal(named, suggestion(1), after, () => null)).toContain('no commit on main');
    expect(goneRefusal(named, suggestion(1), after, () => '2026-12-18T00:00:00Z')).toContain('no commit on main');
    // Merged between the film and the look that saw the fault in it: a film newer than both shows it.
    const between = () => '2026-12-19T20:00:00Z';
    expect(goneRefusal(named, suggestion(1), after, between)).toBeNull();
    expect(goneRefusal(named, suggestion(1), status('same', '2026-12-20T02:00:00Z'), between)).toContain('nobody saw the change work');
    // Tried since and found the same: the film is older than the change, so nobody saw the change work.
    expect(goneRefusal(named, suggestion(1), status('same'), merged)).toContain('nobody saw the change work');
    expect(goneRefusal(named, suggestion(1, { kind: 'code' }), null, merged)).toBeNull();
  });

  it('ends only when a second Claude agrees, who reads the fault beside the change', async () => {
    const films = mkdtempSync(join(tmpdir(), 'films-'));
    writeFileSync(join(films, 'status-fr.json'), JSON.stringify({ at: '2026-12-22T20:00:00Z', videos: [{ tutorial: 'record-a-passage', tonight: 'filmed', film: { filmedAt: '2026-12-22T19:00:00Z' } }] }));
    const asked: string[] = [];
    const git = (...args: string[]) => (args.includes('-s') ? merged() : 'The step lights the whole card\n+ part: card');
    const answer = (faults: object[] | null) => provenGone([{ suggestion: id(1), sha, why: 'Mended.' }, { suggestion: id(2), why: 'It passed the check.' }, { suggestion: id(9), why: 'x' }],
      [suggestion(1), suggestion(2, { title: 'Only the button is lit' })], films, { git, isAncestor: () => true, ask: async (prompt: string) => { asked.push(prompt); return faults && { faults }; } });

    const done = await answer([{ n: 1, gone: true, why: 'It does.' }, { n: 2, gone: false, why: 'A lit part, not a stop.' }]);
    expect(done.gone.map((g) => g.suggestion)).toEqual([id(1)]);
    expect(done.problems).toEqual([expect.stringContaining('does not agree that the fault is gone: A lit part, not a stop.')]);
    expect(asked).toHaveLength(1);
    for (const part of ['+ part: card', 'Only the button is lit', 'It passed the check.']) expect(asked[0]).toContain(part);

    // No answer, or one that leaves a fault out: not gone, and nothing for Claude to mend.
    expect(await answer(null)).toMatchObject({ gone: [], problems: [], unsaid: [expect.any(String), expect.any(String)] });
    expect((await answer([{ n: 1, gone: 'yes', why: 'x' }])).gone).toEqual([]);
  });

  it('says to the second Claude that a passed check is no proof', () => {
    expect(gonePrompt([])).toContain('proves nothing');
  });

  it('is never a cause for a person to find', () => {
    const wait = (why: string, o = {}) => answerProblems({ waits: [{ suggestion: id(1), why }] }, { suggestions: [suggestion(1, o)] });
    expect(wait('A person must find why the video opens the wrong row.').join()).toContain('That is your work');
    expect(wait('Show the whole list, or only the first check?')).toEqual([]);
    // Nor is a fault of the app, which the agent team mends.
    for (const why of ['A person must find why the app shows a plain letter.', 'The app must change, not the video.', 'The letters differ, so you must choose if the app changes.', 'You must choose if the app\'s font needs a clearer hook.']) {
      expect(wait(why, { kind: 'code' }).join(), why).toContain('"app": true');
    }
    expect(wait('You must choose the word for this card: "Rekodi" or "Kirekodi".', { kind: 'code' })).toEqual([]);
  });
});

describe('a fault of the app that a film shows', () => {
  const said = (review: object, list: object[]) => problemsOf({ sha, runUrl: '', ...review }, { suggestions: list, inputs: [] }, [], sha, { GITHUB_REPOSITORY: 'genesis-ai-dev/langquest-next', GITHUB_RUN_ID: '1' });
  const app = (n: number, o = {}) => suggestion(n, { kind: 'code', language: null, ...o });
  const hand = (n: number) => ({ accept: [{ suggestion: id(n), app: true }] });

  it('goes to the agent team, from any kind about a video, and answers for the problem in every language', async () => {
    expect(await said(hand(1), [app(1), app(2, { problem: id(1), language: 'es' }), suggestion(3, { problem: id(1), language: 'fr' })])).toEqual([]);
    expect(await said(hand(1), [suggestion(1)])).toEqual([]);
    // With no "app", the app's layout is not clear, and the line says what to write.
    expect((await said({ accept: [{ suggestion: id(1) }] }, [app(1)])).join()).toContain('set "app": true');
    // A change Claude accepted itself that failed, whose cause is in the app; never one a person accepted.
    const failed = { decision: 'accepted', fix: { state: 'failed' } };
    expect(await said(hand(1), [app(1, { ...failed, clear: true })])).toEqual([]);
    expect((await said(hand(1), [app(1, { ...failed, clear: false })])).join()).toContain('no waiting suggestion');
  });

  it('is never what a comment asked for, what an admin edited, or a new video', async () => {
    expect((await said(hand(1), [app(1, { inputs: [{ kind: 'comment' }] })])).join()).toContain('a comment asked for');
    expect((await said(hand(1), [app(1, { editedAt: '2026-12-21T00:00:00Z' })])).join()).toContain('an admin edited');
    expect((await said(hand(1), [app(1, { kind: 'new', tutorial: null })])).join()).toContain('"app" is only for a fault');
  });

  it('is handed over once: a fix in the app on its way, until the video is filmed again, answers for its repeats', async () => {
    const way = (o: object) => [app(1, { decision: 'accepted', app: { notes: [], ...o } }), suggestion(2, { problem: id(1) })];
    expect(await said({}, way({}))).toEqual([]);
    expect(await said({}, way({ refilmAt: '2026-12-22T10:00:00Z' }))).toHaveLength(1);
    expect((await said(hand(2), way({}))).join()).toContain('the agent team fixes the app for it');
    expect((await said({ accept: [{ suggestion: id(1), app: true }, { suggestion: id(2), app: true }] }, [app(1), app(2, { problem: id(1) })])).join()).toContain('the agent team fixes the app for it');
    const video = suggestion(1, { decision: 'accepted', fix: { state: 'working' } });
    expect((await said(hand(2), [video, suggestion(2, { problem: id(1) })])).join()).toContain('until that change ends');
  });

  it('passes the Worker\'s check on a new code suggestion about one video, never with clear or same', () => {
    const look = (o: object) => parseReview({ sha, runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1', suggestions: [{ kind: 'code', tutorial: 'record-a-passage', title: 'T', detail: 'D', inputs: [], app: true, ...o }] }).suggestions[0];
    expect(look({})).toMatchObject({ app: true, clear: false });
    expect(look({ app: undefined })).toMatchObject({ app: false });
    for (const bad of [{ kind: 'screen' }, { tutorial: null }, { clear: true, language: 'fr' }, { same: id(1) }, { app: 'yes' }]) expect(() => look(bad), JSON.stringify(bad)).toThrow('app');
  });
});

describe('the app\'s words of one language', () => {
  it('are clear in one language other than English, and nothing else of the app is', () => {
    for (const same of [clearKind, serverClearKind]) {
      expect([same('code', 'fr'), same('code', 'en'), same('code', null), same('new', 'fr'), same('screen', null)]).toEqual([true, false, false, false, true]);
    }
    expect(makes({ kind: 'code', clear: true, language: 'fr' })).toBe(true);
    // One a person accepted becomes an issue, as before.
    expect(makes({ kind: 'code', clear: false, language: 'fr' })).toBe(false);
  });

  it('change only that language\'s words and what its videos say', () => {
    expect(fixScope({ kind: 'code', clear: true, language: 'pt' })).toBe('words');
    const refused = (...paths: string[]) => fixRefusal(paths, 100, 'record-a-passage', 'words', 'pt');
    expect(refused('apps/mobile/src/i18n/pt.json', 'e2e/tutorials/lines/pt.json')).toBeNull();
    for (const p of ['apps/mobile/src/i18n/fr.json', 'apps/mobile/src/i18n/en.json', 'e2e/tutorials/record-a-passage.ts', 'e2e/tutorials/ui.ts', 'apps/mobile/src/App.tsx']) expect(refused(p)).toContain(p);
    expect(fixRefusal(['apps/mobile/src/i18n/en.json'], 100, 'record-a-passage', 'words', 'en')).toContain('no language');
  });

  it('pass the Worker\'s check with their language, and the answers too', () => {
    const look = (o: object) => parseReview({ sha, runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1', ...o });
    const code = { kind: 'code', tutorial: 'record-a-passage', clear: true, title: 'T', detail: 'D', inputs: [] };
    expect(look({ suggestions: [{ ...code, language: 'pt' }] }).suggestions[0]).toMatchObject({ clear: true, language: 'pt' });
    expect(() => look({ suggestions: [code] })).toThrow('clear');
    expect(() => look({ suggestions: [{ ...code, language: 'en' }] })).toThrow('clear');
    expect(look({ accept: [{ suggestion: id(1), language: 'fr' }], gone: [{ suggestion: id(2), why: 'Gone.', sha }], waits: [{ suggestion: id(3), why: 'A choice.' }] }))
      .toMatchObject({ accept: [{ suggestion: id(1), language: 'fr', app: false }], gone: [{ suggestion: id(2), why: 'Gone.', sha }], waits: [{ suggestion: id(3), why: 'A choice.' }] });
    expect(() => look({ gone: [{ suggestion: id(2) }] })).toThrow('gone[0].why');
    expect(() => look({ gone: [{ suggestion: id(2), why: 'x', sha: 'abc' }] })).toThrow('gone[0].sha');
  });
});

describe('a test film that did not end green', () => {
  const film = (tonight: string, held?: string[]) => ({ videos: [{ tutorial: 'record-a-passage', tonight, ...(held ? { held } : {}) }] });
  const fault = { id: id(1), title: 'Light only the Record card', detail: 'x', tutorial: 'record-a-passage', language: null };

  it('passes with no question when only the other languages\' jobs broke, and never without the fault\'s own language', () => {
    expect(testFindings([fault], { en: film('filmed') }, {})).toMatchObject({ passed: true });
    expect(testFindings([fault], { fr: film('filmed') }, {})).toMatchObject({ passed: false, broke: true });
    expect(testFindings([fault], { en: film('failed') }, { en: film('failed') })).toMatchObject({ passed: false });
    expect(testFindings([fault], { en: film('held', ['The stills could not be looked at: busy']) }, {})).toMatchObject({ passed: false, broke: true });
  });

  it('fails when a film stops where it did not before, and asks about one that did', () => {
    const tested = { en: film('filmed'), sw: film('failed') };
    expect(testFindings([fault], tested, { sw: film('filmed') })).toMatchObject({ passed: false, why: expect.stringContaining('in sw') });
    expect(testFindings([fault], tested, { sw: film('failed') }).ask).toMatchObject([{ n: 1, language: 'sw' }]);
  });

  // PR 1647 (2026-12-28): a Swahili word was right in the Swahili film, and the change was closed because GitHub
  // answered HTTP 503 to an import while the French, Spanish and Indonesian films were made.
  it('asks Claude about a new stop that says why, so that a busy server does not stop a good change', () => {
    const stopped = { videos: [{ tutorial: 'record-a-passage', tonight: 'failed', stopped: { step: 7, screen: 'reference_home', error: 'Error: https://raw.githubusercontent.com/x.json: HTTP 503' } }] };
    const swahili = { ...fault, language: 'sw' };
    const { ask, passed } = testFindings([swahili], { sw: film('filmed'), fr: stopped }, { fr: film('filmed') });
    expect(passed).toBeUndefined();
    expect(ask).toEqual([{ n: 1, language: 'fr', text: expect.stringMatching(/at step 7, where the last film did not\. The error: .*HTTP 503/) }]);
    expect(testPrompt([swahili], ask!, {}, '+ x')).toMatch(/only when its error shows a cause outside the change/);
    const answer = (is: string) => ({ findings: [{ n: 1, is, why: 'GitHub was busy' }] });
    expect(judged([swahili], ask!, answer('other'))).toMatchObject({ passed: true });
    expect(judged([swahili], ask!, answer('change'))).toMatchObject({ passed: false });
  });

  it('asks Claude which fault each finding is, and passes when none is the fault or made by the change', () => {
    const { ask } = testFindings([fault], { en: film('held', ['0:40: An arrow covers a card.']), fr: film('held', ['0:41: A doubled word.']) }, {});
    expect(ask).toHaveLength(2);
    const prompt = testPrompt([fault], ask!, { en: film('held', ['0:39: The arrow is on the card.']) }, '--- e2e/tutorials/record-a-passage.ts\n+ x');
    for (const part of ['An arrow covers a card', 'A doubled word', 'The arrow is on the card', 'Light only the Record card', '+ x']) expect(prompt).toContain(part);
    const answer = (...is: string[]) => ({ findings: is.map((x, i) => ({ n: i + 1, is: x, why: 'because' })) });
    expect(judged([fault], ask!, answer('other', 'other'))).toMatchObject({ passed: true, others: ['en: 0:40: An arrow covers a card.', 'fr: 0:41: A doubled word.'] });
    expect(judged([fault], ask!, answer('other', 'fault'))).toMatchObject({ passed: false, why: expect.stringContaining('A doubled word') });
    expect(judged([fault], ask!, answer('change', 'other'))).toMatchObject({ passed: false, why: expect.stringContaining('new fault') });
    // An answer that leaves one out is no verdict: the next fix run asks again.
    for (const none of [answer('other'), answer('other', 'maybe'), null]) expect(judged([fault], ask!, none)).toBeNull();
  });

  it('passes a change for several faults when one is gone and none is new, and keeps the others for the next try', () => {
    const second = { ...fault, id: id(2), title: 'Say the French word', language: 'fr' };
    const both = [fault, second];
    const { ask } = testFindings(both, { en: film('held', ['0:40: An arrow covers a card.']), fr: film('held', ['0:41: A doubled word.']) }, {});
    const answer = (...is: [string, number?][]) => ({ findings: is.map(([x, f], i) => ({ n: i + 1, is: x, ...(f ? { fault: f } : {}), why: 'because' })) });
    expect(judged(both, ask!, answer(['other'], ['fault', 2]))).toMatchObject({ passed: true, left: [{ id: id(2), why: expect.stringContaining('A doubled word') }] });
    expect(judged(both, ask!, answer(['fault', 1], ['fault', 2]))).toMatchObject({ passed: false });
    expect(judged(both, ask!, answer(['fault', 1], ['change']))).toMatchObject({ passed: false, why: expect.stringContaining('new fault') });
    // It must say which of them is still there.
    expect(judged(both, ask!, answer(['other'], ['fault']))).toBeNull();
    // No film in the second one's language: that one is tried again, and the first one goes on.
    expect(testFindings(both, { en: film('filmed') }, {})).toMatchObject({ passed: true, left: [{ id: id(2), broke: true }] });
    expect(testFindings(both, { sw: film('filmed') }, {})).toMatchObject({ passed: false, broke: true });
  });

  it('is asked about once: the pull request keeps the verdict of that run', () => {
    const url = 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/7';
    const body = `The change.\n\n${passedNote({ passed: true, why: 'Gone.', others: ['en: an arrow'] }, url)}`;
    expect(alreadyPassed(body, url)).toBe(true);
    expect(alreadyPassed(body, url.replace('/7', '/8'))).toBe(false);
    expect(alreadyPassed('**The test film passed:** says the change itself', url)).toBe(false);
    expect(testVerdict([{ id: 7, status: 'completed', conclusion: 'failure', html_url: url }])).toMatchObject({ passed: false, run: 7 });
  });

  it('reads a video\'s state in a language', () => {
    expect(['filmed', 'same', 'failed', 'not tried'].map((t) => filmState(film(t), 'record-a-passage')?.state ?? null)).toEqual(['right', 'right', 'stopped', null]);
    expect(filmState(film('filmed'), 'another')).toBeNull();
  });
});

describe('one change for all the known problems of a video', () => {
  const waits = (n: number, o: object = {}) => suggestion(n, { decision: 'accepted', clear: true, ...o });
  const ids = (groups: { id: string }[][]) => groups.map((g) => g.map((s) => Number(s.id.slice(-2))));

  it('groups what waits by video, also what is past the number the Worker names', () => {
    const list = [waits(1), waits(2, { tutorial: 'another' }), waits(3), waits(4, { kind: 'code' }), waits(5, { decision: null }), waits(6, { fix: { state: 'merged' } }), waits(7, { app: { askedAt: 'x' } })];
    expect(ids(groupsOf(list.slice(0, 2), list, []))).toEqual([[1, 3, 4], [2]]);
    expect(ids(groupsOf(list.slice(0, 2), [], []))).toEqual([[1], [2]]);
  });

  it('waits for a change to the video that is open or being made', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    const working = (at: string) => waits(2, { fix: { state: 'working', at } });
    expect(groupsOf([waits(1)], [waits(1)], [{ tutorial: 'record-a-passage' }], now)).toEqual([]);
    expect(groupsOf([waits(1)], [waits(1), working('2026-12-24T11:00:00Z')], [], now)).toEqual([]);
    expect(ids(groupsOf([waits(1)], [waits(1), working('2026-12-24T08:00:00Z')], [], now))).toEqual([[1]]);
  });

  it('takes the app\'s words of one language with it, and never what only a stranger\'s comment asked for', () => {
    const comment = { inputs: [{ kind: 'comment' }] };
    const words = [waits(1, { kind: 'code' }), waits(2, { kind: 'code', language: 'es' }), waits(3, { kind: 'code' })];
    expect(ids(groupsOf([words[0]!], words, []))).toEqual([[1, 3]]);
    // The change to the video leads: it may change the most.
    expect(ids(groupsOf([words[1]!], [...words, waits(4)], []))).toEqual([[4, 2]]);
    expect(ids(groupsOf([waits(5)], [waits(6, comment), waits(7, { kind: 'code', ...comment })], []))).toEqual([[5]]);
    expect(ids(groupsOf([waits(6, comment)], [waits(5)], []))).toEqual([[6]]);
  });

  it('takes a few videos, and no more problems than one call can say', () => {
    const many = Array.from({ length: 9 }, (_, n) => waits(n + 10));
    const [group] = groupsOf(many, many, []);
    expect(group).toHaveLength(PROBLEMS_MAX);
    expect(takeOf([group!, group!, group!], 2, 0)).toHaveLength(2);
    expect(takeOf([group!, group!], 2, 50 - PROBLEMS_MAX)).toHaveLength(1);
  });

  it('says of each problem why the change does not mend it', () => {
    const fix = checkFix({ summary: 'Step 2.', problems: [{ suggestion: id(2), noFix: 'The app cuts the word.', app: true }, { suggestion: id(3), already: 'Since #5.' }, { suggestion: 'x', noFix: 'y' }, { suggestion: id(1) }] });
    expect(leftOut([id(1), id(2), id(3)], fix)).toEqual([{ id: id(2), state: 'failed', note: 'The app cuts the word.', app: true }, { id: id(3), state: 'unneeded', note: 'Since #5.' }]);
    const none = checkFix({ noFix: 'It needs new data.', why: 'needsSetup', plain: 'It needs a new test team.', problems: [{ suggestion: id(3), already: 'Since #5.' }] });
    expect(leftOut([id(1), id(3)], none)).toMatchObject([{ id: id(1), state: 'failed', note: expect.stringContaining('why=needsSetup') }, { state: 'unneeded' }]);
  });

  it('merges with a fault that is still there: its issue stays open, and it is tried again with the test film\'s pictures', () => {
    const url = 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/7';
    const body = `${withoutFixes('Text.\n\nFixes LAN-1\n\nFixes LAN-12', ['LAN-1', null])}\n\n${passedNote({ why: '1 of 2 faults are gone.', others: [], left: [{ id: id(2), title: 'T', why: 'fr: x' }] }, url)}`;
    expect(body).not.toMatch(/Fixes LAN-1$/m);
    expect(body).toContain('Fixes LAN-12');
    expect(alreadyPassed(body, url)).toBe(true);
    expect(afterMerge([id(1), id(2)], body)).toEqual([{ id: id(1), state: 'merged', note: null }, { id: id(2), state: 'failed', note: expect.stringMatching(/^why=filmHeld\n[^]*actions\/runs\/7/) }]);
    expect(afterMerge([id(1)], 'No test film note.')).toEqual([{ id: id(1), state: 'merged', note: null }]);
  });
});

describe('opening the pull request when GitHub does not answer', () => {
  const retry = { tries: 4, waitMs: 0 };
  const pull = { title: 'T', body: 'B' };
  const branch = 'tutorial-fix/0d000000';
  afterEach(() => { vi.unstubAllGlobals(); });
  const answers = (...list: ([number, unknown] | Error)[]) => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${new URL(url).pathname.split('/').pop()}`);
      const next = list.shift();
      if (!next) throw new Error('no more answers');
      if (next instanceof Error) throw next;
      return Response.json(next[1], { status: next[0] });
    });
    return calls;
  };

  it('asks again, and takes the one that was opened all the same', async () => {
    let calls = answers([502, {}], [200, []], [201, { number: 9 }]);
    expect(await openPull(pull, branch, 'x', retry)).toEqual({ status: 201, json: { number: 9 } });
    expect(calls).toEqual(['POST pulls', 'GET pulls', 'POST pulls']);
    calls = answers(new Error('socket hang up'), [200, [{ number: 8, head: { ref: branch } }]]);
    expect(await openPull(pull, branch, 'x', retry)).toMatchObject({ status: 201, json: { number: 8 } });
  });

  it('does not ask again when GitHub said no, and says when it never answered', async () => {
    const calls = answers([403, { message: 'no' }]);
    expect((await openPull(pull, branch, 'x', retry)).status).toBe(403);
    expect(calls).toHaveLength(1);
    answers([500, {}], [200, []], [500, {}], [200, []], [500, {}], [200, []], [500, {}]);
    expect((await openPull(pull, branch, 'x', retry)).status).toBe(500);
  });

  it('says whether a branch has an open pull request, or that it does not know', async () => {
    answers([200, []]);
    expect(await openPullOf(branch, 'x', retry)).toEqual({ status: 200, json: null });
    answers([404, {}]);
    expect(await openPullOf(branch, 'x', retry)).toEqual({ status: 404, json: null });
  });
});
