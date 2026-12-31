import { describe, expect, it, vi } from 'vitest';
import { causeOf, filmCauses, LANGUAGE_NAMES, nightlyLanguages, refilmSaid, screenName, teachesOf, videoBoard, videosSection, whyText, type FilmRow, type StatusFile, type VideosInput } from '../src/sources/videos';
import type { IssueWay, Why } from '../../../server/issueWay';
import { WAY_WORDS } from '../src/wayWords';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

const NOW = Date.parse('2026-11-14T12:00:00Z');
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString();
const sha = (c: string) => c.repeat(64);

const film = (o: Partial<FilmRow> = {}): FilmRow => ({
  tutorial: 'record-a-passage', language: 'en', sha256: sha('a'), madeAt: at(48), chosenAt: at(47), publishedAt: at(40), youtubeId: 'dQw4w9WgXcQ',
  failed: null, failedAt: null, ...o
});
type V = StatusFile['videos'][number];
const status = (videos: Partial<V>[], o: Partial<StatusFile> = {}): StatusFile => ({
  language: 'en', commit: 'c'.repeat(40), at: at(10),
  videos: videos.map((v) => ({ tutorial: 'record-a-passage', title: 'Record a passage', tonight: 'same', film: { sha256: sha('a'), filmedAt: at(48), commit: null, why: [{ kind: 'new' }] }, why: [], slots: [], checked: [], ...v })),
  ...o
});
const feedback = (o: Partial<NonNullable<VideosInput['feedback']>> = {}): NonNullable<VideosInput['feedback']> => ({
  suggestions: [], inputs: [], waiting: 0, open: 0, unfiled: 0, last: null, videos: [{ tutorial: 'record-a-passage', title: 'Record a passage' }], ...o
});
const input = (o: Partial<VideosInput> = {}): VideosInput => ({
  films: [film()], feedback: feedback(), tutorials: { channels: [], waiting: [] }, status: { en: status([{}]) }, filming: null, nightly: ['en'], ...o
});
const suggestion = (o: Record<string, unknown> = {}) => ({
  id: 's1', kind: 'script' as const, tutorial: 'record-a-passage', title: 'Say "Language" in full', detail: 'Step 3 cuts the G.', madeAt: at(20), editedAt: null,
  decision: null, decidedAt: null, reason: null, issue: null, issueUrl: null, inputs: [], ...o
});
const en = (b: ReturnType<typeof videoBoard>) => b.videos.find((v) => v.language === 'en' && v.tutorial === 'record-a-passage')!;
const keys = (b: ReturnType<typeof videoBoard>) => en(b).states.map((s) => s.key);

describe('each video\'s state (decisions.md 186, amended 2026-11-13 and 2026-11-16)', () => {
  it('is up to date when nothing waits', () => {
    const b = videoBoard(input(), NOW);
    expect(keys(b)).toEqual(['current']);
    expect(en(b).film).toEqual({ madeAt: at(48), why: 'First film', causes: [{ mark: 'new', text: 'First film', links: [] }], up: true });
    expect(b.admin.filter((a) => a.kind !== 'paused')).toEqual([]);
  });

  it('says when YouTube has an older film than the newest one, with the day of each and a link to the newest', () => {
    const old = film({ sha256: sha('b'), madeAt: '2026-10-30T07:07:00.000Z', youtubeId: '73rTniugies' });
    const newest = film({ madeAt: '2026-11-13T10:00:00.000Z', publishedAt: null, youtubeId: null });
    const b = videoBoard(input({ films: [old, newest], feedback: feedback({ suggestions: [suggestion({ language: 'en' })] }) }), NOW);
    expect(en(b).youtube).toBe('https://youtu.be/73rTniugies');
    expect(en(b).older).toEqual({ madeAt: old.madeAt, newest: `/api/tutorials/en/record-a-passage/${sha('a')}.mp4`, newestAt: newest.madeAt });
    expect(b.admin.find((a) => a.kind === 'approve')!.watch!.map((w) => w.label)).toEqual(['The newest film, made Nov 13, on LangQuest', 'On YouTube now, made Oct 30', 'The same film, on LangQuest']);
    expect(en(videoBoard(input(), NOW)).older).toBeUndefined();
  });

  it('puts a failing or held film first; Claude\'s next look fixes it, or an admin is asked', () => {
    const held = { en: status([{ tonight: 'held', held: ['a toast covers the button'] }]) };
    const b = videoBoard(input({ status: held }), NOW);
    expect(keys(b)[0]).toBe('held');
    expect(b.admin.find((a) => a.kind === 'held')).toMatchObject({ who: 'claude', detail: expect.stringContaining('a toast covers the button'), next: expect.stringContaining('Claude looks at it at its next look') });
    // A look after the film that made nothing for it: it waits for the next look, which answers it (2026-12-22).
    const last = { at: at(2), sha: 'f'.repeat(40), runUrl: 'https://github.com/r/9', looked: 1, suggested: 0, code: 0 };
    expect(videoBoard(input({ status: held, feedback: feedback({ last }) }), NOW).admin.find((a) => a.kind === 'held')).toMatchObject({ who: 'claude' });
    // What that look made for it says the rest; a rejected one leaves it to an admin.
    const madeFor = suggestion({ kind: 'screen', madeAt: at(2), clear: true, decision: 'accepted', decidedAt: at(2) });
    expect(videoBoard(input({ status: held, feedback: feedback({ last, suggestions: [madeFor] }) }), NOW).admin.find((a) => a.kind === 'held')).toMatchObject({ who: 'claude' });
    expect(videoBoard(input({ status: held, feedback: feedback({ last, suggestions: [suggestion({ madeAt: at(2), decision: 'rejected', decidedAt: at(1) })] }) }), NOW)
      .admin.find((a) => a.kind === 'held')).toMatchObject({ who: 'you' });
    expect(en(b).marks.at(-1)).toMatchObject({ kind: 'held' });
    expect(keys(videoBoard(input({ status: { en: status([{ tonight: 'failed' }]) } }), NOW))[0]).toBe('fails');
  });

  it('has the card of a video that is not on YouTube first, with the languages it misses in', () => {
    const cards = (up: string | null) => videoBoard(input({ films: [film(), film({ tutorial: 'share', youtubeId: up, publishedAt: up && at(40) })],
      status: { en: status([{ tonight: 'failed' }, { tutorial: 'share', title: 'Share', tonight: 'held', held: ['a cut word'] }]) } }), NOW).admin.filter((c) => c.tutorial).map((c) => [c.tutorial, c.notUp]);
    expect(cards(null)).toEqual([['share', ['en']], ['record-a-passage', undefined]]);
    expect(cards('dQw4w9WgXcQ')).toEqual([['record-a-passage', undefined], ['share', undefined]]);
  });

  it('keeps the newest instruction on a video with it, for its own window', () => {
    const told = suggestion({ id: 'i1', kind: 'instruction', language: 'en', decision: 'accepted', decidedAt: at(3), madeAt: at(3), detail: 'Say it slower.' });
    expect(en(videoBoard(input({ feedback: feedback({ suggestions: [told] }) }), NOW)).told).toMatchObject({ at: at(3), text: 'Say it slower.', fix: null });
    expect(en(videoBoard(input(), NOW)).told).toBeUndefined();
  });

  it('shows a held film\'s wrong stills, ringed, and links the film at their times (2026-11-24)', () => {
    const still = (c: string) => `${sha(c)}.jpg`;
    const heldFilm = { sha256: sha('h'), bytes: 900, stills: [
      { t: 9.4, says: 'Ouvrez la langue.', picture: still('1'), bytes: 50, problems: ['The row says "1 terminés".'], boxes: [[0.4, 0.5, 0.2, 0.05] as [number, number, number, number]] },
      { t: 21, says: 'Ruth vérifie.', picture: still('2'), bytes: 60, problems: ['A serif font.', 'A second problem.'], boxes: [null, [0.1, 0.1, 0.1, 0.1] as [number, number, number, number]] }
    ] };
    const b = videoBoard(input({ status: { en: status([{ tonight: 'held', held: ['0:09 ("Ouvrez la langue."): The row says "1 terminés".', '0:21: A serif font.'], heldFilm }]) } }), NOW);
    const card = b.admin.find((a) => a.kind === 'held')!;
    expect(card.pictures).toEqual([
      { picture: still('1'), language: 'en', tutorial: 'record-a-passage', kind: 'still', n: 1, at: 9.4, caption: 'The row says "1 terminés".', ring: [0.4, 0.5, 0.2, 0.05] },
      { picture: still('2'), language: 'en', tutorial: 'record-a-passage', kind: 'still', n: 2, at: 21, caption: 'A serif font.' },
      { picture: still('2'), language: 'en', tutorial: 'record-a-passage', kind: 'still', n: 2, at: 21, caption: 'A second problem.', ring: [0.1, 0.1, 0.1, 0.1] }
    ]);
    // The held film itself (never on YouTube), then the film on YouTube now, each at 0:09 and 0:21.
    expect(card.watch).toEqual([
      { film: 'held', label: 'The held film, not on YouTube', links: [
        { text: 'At 0:09', href: `/api/tutorials/en/record-a-passage/${sha('h')}.mp4#t=9` }, { text: 'At 0:21', href: `/api/tutorials/en/record-a-passage/${sha('h')}.mp4#t=21` }] },
      { film: 'youtube', label: 'On YouTube now, made Nov 12, the film before it', links: [{ text: 'At 0:09', href: 'https://youtu.be/dQw4w9WgXcQ?t=9' }, { text: 'At 0:21', href: 'https://youtu.be/dQw4w9WgXcQ?t=21' }] },
      { film: 'langquest', label: 'The same film, on LangQuest, the film before it', links: [
        { text: 'At 0:09', href: `/api/tutorials/en/record-a-passage/${sha('a')}.mp4#t=9` }, { text: 'At 0:21', href: `/api/tutorials/en/record-a-passage/${sha('a')}.mp4#t=21` }] }
    ]);
    expect(en(b).marks.at(-1)!.detail).toMatchObject({ films: [{ label: 'The held film', href: `/api/tutorials/en/record-a-passage/${sha('h')}.mp4` }], pictures: card.pictures });

    // Held before the stills were kept: no pictures, and the times come from the frame check's lines.
    const old = videoBoard(input({ status: { en: status([{ tonight: 'held', held: ['0:09 ("x"): A.', '1:46: B.'] }]) } }), NOW).admin.find((a) => a.kind === 'held')!;
    expect(old.pictures).toBeUndefined();
    expect(old.watch![0]).toEqual({ film: 'youtube', label: 'On YouTube now, made Nov 12', links: [{ text: 'At 0:09', href: 'https://youtu.be/dQw4w9WgXcQ?t=9' }, { text: 'At 1:46', href: 'https://youtu.be/dQw4w9WgXcQ?t=106' }] });

    // A suggestion whose stills are the held film's plays that film at their times; any other card, each film from the start.
    const sg = suggestion({ pictures: [{ picture: still('2'), language: 'en', tutorial: 'record-a-passage', kind: 'still', n: 2, at: 21, caption: 'Serif.' }], language: 'en' });
    const withSg = videoBoard(input({ feedback: feedback({ suggestions: [sg] }), status: { en: status([{ tonight: 'held', held: ['0:21: A serif font.'], heldFilm }]) } }), NOW);
    expect(withSg.admin.find((a) => a.kind === 'approve')!.watch![0]).toEqual({ film: 'held', label: 'The held film, not on YouTube', links: [{ text: 'At 0:21', href: `/api/tutorials/en/record-a-passage/${sha('h')}.mp4#t=21` }] });
    const plain = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ language: 'en' })] }) }), NOW).admin.find((a) => a.kind === 'approve')!;
    expect(plain.watch).toEqual([
      { film: 'youtube', label: 'On YouTube now, made Nov 12', links: [{ text: 'From the start', href: 'https://youtu.be/dQw4w9WgXcQ' }] },
      { film: 'langquest', label: 'The same film, on LangQuest', links: [{ text: 'From the start', href: `/api/tutorials/en/record-a-passage/${sha('a')}.mp4` }] }
    ]);
  });

  it('follows a suggestion from approval to a fix merged', () => {
    const ask = videoBoard(input({ feedback: feedback({ suggestions: [suggestion()] }) }), NOW);
    expect(keys(ask)).toEqual(['approve']);
    expect(ask.admin[0]).toMatchObject({ kind: 'approve', suggestion: { id: 's1' } });

    const accepted = { decision: 'accepted', decidedAt: at(5) };
    expect(keys(videoBoard(input({ feedback: feedback({ suggestions: [suggestion(accepted)] }) }), NOW))).toEqual(['toFix']);
    const working = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ ...accepted, fix: { state: 'working', pr: null, at: at(4), run: 'https://github.com/r/1', note: null } })] }) }), NOW);
    expect(keys(working)).toEqual(['fixing']);
    expect(working.worker).toContainEqual(expect.objectContaining({ when: 'now', kind: 'fixing' }));
    // The pull request merges itself when its checks pass: no admin card, a worker item.
    const open = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ ...accepted, fix: { state: 'open', pr: 460, at: at(3), run: null, note: null } })] }) }), NOW);
    expect(en(open).states[0]).toMatchObject({ key: 'merge', level: 'info', link: 'https://github.com/genesis-ai-dev/langquest-next/pull/460' });
    expect(open.admin.filter((a) => a.kind !== 'paused')).toEqual([]);
    expect(open.worker).toContainEqual(expect.objectContaining({ when: 'now', kind: 'merging', link: 'https://github.com/genesis-ai-dev/langquest-next/pull/460' }));
    // Merged after last night's status: tonight films it.
    const merged = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ ...accepted, fix: { state: 'merged', pr: 460, at: at(2), run: null, note: null } })] }) }), NOW);
    expect(keys(merged)).toEqual(['tonight']);
    const failedFix = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ ...accepted, fix: { state: 'failed', pr: null, at: at(2), run: 'https://github.com/r/2', note: 'the script would not run' } })] }) }), NOW);
    // The card says what was asked, then why Claude stopped (docs/card-words.md); Claude's note goes under Details.
    expect(failedFix.admin[0]).toMatchObject({ kind: 'fixFailed', who: 'you', detail: 'Say "Language" in full', link: 'https://github.com/r/2',
      stopped: { why: 'unknown', technical: 'the script would not run' },
      retry: 'Try this change again: Say "Language" in full. Step 3 cuts the G.' });
    expect(en(failedFix).marks.find((m) => m.kind === 'fix')).toMatchObject({ cause: 'failed' });
    // Closed by the fix run (its checks failed, or it waited a day): the card opens the pull request.
    const closed = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ ...accepted, fix: { state: 'failed', pr: 461, at: at(1), run: 'https://github.com/r/3', note: 'Its checks failed (gate: failure), so the pull request is closed.' } })] }) }), NOW);
    expect(closed.admin[0]).toMatchObject({ kind: 'fixFailed', link: 'https://github.com/genesis-ai-dev/langquest-next/pull/461' });
    // A test film that failed: Claude tries again by itself, up to 3 times (decisions.md 186, amended 2026-12-14).
    const held = (tries: number, hours = 1) => videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ ...accepted,
      fix: { state: 'failed', pr: 462, at: at(hours), run: null, note: 'why=filmHeld\nThe test film failed.', tries } })] }) }), NOW);
    expect(held(1).admin.filter((a) => a.kind === 'fixFailed')).toEqual([]);
    expect(held(1).worker).toContainEqual(expect.objectContaining({ when: 'next', kind: 'toFix', title: expect.stringContaining('try 2 of 3'), link: 'https://github.com/genesis-ai-dev/langquest-next/pull/462' }));
    // After 3 tries, or 3 days, a person decides.
    expect(held(3).admin[0]).toMatchObject({ kind: 'fixFailed', who: 'you' });
    // It waits on the person, so it never says that Claude tries again.
    expect(held(3).admin[0]!.next).toBe('Press "Try again", or tell Claude what to do. Claude does not try again by itself.');
    expect(held(1, 96).admin[0]).toMatchObject({ kind: 'fixFailed' });
  });

  it('says why Claude asks, and asks nothing about a problem whose change is on its way', () => {
    const why = suggestion({ waits: { at: at(1), why: 'Show the menu, or skip it?' } });
    expect(videoBoard(input({ feedback: feedback({ suggestions: [why] }) }), NOW).admin[0]!.next).toMatch(/^Why Claude asks you: Show the menu, or skip it\? Accept, and Claude changes the video/);

    // The problem in English is accepted; its Spanish repeat waits for the same change, until that change fails.
    const asked = (lead: Record<string, unknown>, repeat: Record<string, unknown> = {}) => videoBoard(input({ feedback: feedback({ suggestions: [
      suggestion({ decision: 'accepted', decidedAt: at(5), clear: true, ...lead }), suggestion({ id: 's2', problem: 's1', language: 'es', ...repeat })
    ] }) }), NOW).admin.filter((a) => a.kind === 'approve').map((a) => a.sid);
    const fix = (state: string, hours: number) => ({ fix: { state, pr: 460, at: at(hours), run: null, note: null } });
    expect(asked({})).toEqual([]);
    expect(asked(fix('open', 1))).toEqual([]);
    expect(asked(fix('merged', 10))).toEqual([]);
    expect(asked(fix('merged', 24 * 4))).toEqual(['s2']);
    // A failed change asks once for the problem, on the first one's card.
    const failed = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ decision: 'accepted', decidedAt: at(5), ...fix('failed', 1) }), suggestion({ id: 's2', problem: 's1', language: 'es' })] }) }), NOW);
    expect(failed.admin.filter((a) => a.kind !== 'paused').map((a) => a.kind)).toEqual(['fixFailed']);
    // The app's words of another language are a change of their own.
    expect(asked({ kind: 'code', language: 'fr' }, { kind: 'code' })).toEqual(['s2']);
  });

  it('shows clear words of the app as Claude\'s change, not as an issue', () => {
    const b = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ kind: 'code', clear: true, language: 'fr', decision: 'accepted', decidedAt: at(1) })] }) }), NOW);
    expect(b.worker).toContainEqual(expect.objectContaining({ kind: 'toFix' }));
    expect(b.admin.filter((a) => a.kind !== 'paused')).toEqual([]);
  });

  it('asks no one about a clear fix, and keeps a record of each change Claude made', () => {
    const clear = suggestion({ kind: 'screen', clear: true, madeAt: at(5), decision: 'accepted', decidedAt: at(5) });
    const b = videoBoard(input({ feedback: feedback({ suggestions: [clear] }) }), NOW);
    expect(en(b).states).toEqual([{ key: 'toFix', text: 'Clear fix, Claude starts it next', level: 'info' }]);
    expect(b.admin.filter((a) => a.kind !== 'paused')).toEqual([]);
    expect(b.languages.find((l) => l.language === 'en')).toMatchObject({ issues: 0 });
    expect(b.worker).toContainEqual(expect.objectContaining({ kind: 'toFix', detail: expect.stringContaining('Claude found it clear and accepted it itself') }));
    // One mark says it was suggested and accepted by Claude.
    expect(en(b).marks.map((m) => [m.kind, m.text])).toContainEqual(['decided', 'Clear fix, accepted by Claude: Say "Language" in full']);
    expect(en(b).marks.some((m) => m.kind === 'suggested')).toBe(false);

    const fix = (state: string, pr: number | null, hoursAgo: number, note: string | null = null) => ({ state, pr, at: at(hoursAgo), run: 'https://github.com/r/5', note });
    const record = videoBoard(input({ feedback: feedback({ suggestions: [
      suggestion({ ...clear, id: 'a', fix: fix('merged', 480, 4) }),
      suggestion({ id: 'b', decision: 'accepted', decidedAt: at(6), fix: fix('open', 481, 1) }),
      suggestion({ id: 'c', kind: 'instruction', detail: 'tap On this device', language: 'fr', decision: 'accepted', decidedAt: at(3), fix: fix('failed', 482, 2, 'It did not merge within 24 hours, so the pull request is closed.') }),
      suggestion({ ...clear, id: 'd', fix: fix('unneeded', null, 3, 'Step 3 already says Language.') })
    ] }) }), NOW).changes;
    expect(record.map((c) => [c.pr, c.by, c.state, c.language])).toEqual([[481, 'admin', 'open', 'en'], [482, 'instruction', 'failed', 'fr'], [null, 'claude', 'unneeded', 'en'], [480, 'claude', 'merged', 'en']]);
    expect(record[0]).toMatchObject({ video: 'Record a passage', change: 'Say "Language" in full', link: 'https://github.com/genesis-ai-dev/langquest-next/pull/481' });
    expect(record[1]).toMatchObject({ change: 'tap On this device', note: expect.stringContaining('did not merge within a day') });
    expect(record[2]).toMatchObject({ link: 'https://github.com/r/5', note: 'Step 3 already says Language.' });
  });

  it('shows the pictures Claude picked on the card, the marks and the record, and the same places after the fix (decisions.md 186, amended 2026-11-17)', () => {
    const picture = (n: number, c = 'e') => ({ picture: `${sha(c)}.png`, language: 'en', tutorial: 'record-a-passage', kind: 'step' as const, n, caption: `Step ${n}. The G is cut off.`, ring: [0.1, 0.2, 0.5, 0.1] as [number, number, number, number] });
    const ask = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ pictures: [picture(3)] })] }) }), NOW);
    expect(ask.admin[0]).toMatchObject({ kind: 'approve', pictures: [picture(3)] });
    expect(en(ask).marks.find((m) => m.kind === 'suggested')!.detail.pictures).toEqual([picture(3)]);
    // A fix that failed shows what it was about; one merged and filmed again shows before and after.
    const failed = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ pictures: [picture(3)], decision: 'accepted', decidedAt: at(6), fix: { state: 'failed', pr: null, at: at(2), run: 'https://github.com/r/5', note: 'No such step.' } })] }) }), NOW);
    expect(failed.admin.find((a) => a.kind === 'fixFailed')).toMatchObject({ pictures: [picture(3)] });
    const merged = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ pictures: [picture(3)], after: [picture(3, 'f')], decision: 'accepted', decidedAt: at(6), fix: { state: 'merged', pr: 480, at: at(4), run: null, note: null } })] }) }), NOW);
    expect(merged.changes[0]).toMatchObject({ pictures: [picture(3)], after: [picture(3, 'f')] });
    expect(en(merged).marks.find((m) => m.kind === 'fix')!.detail).toMatchObject({ pictures: [picture(3)], after: [picture(3, 'f')] });
    // Without pictures, none are said.
    const none = videoBoard(input({ feedback: feedback({ suggestions: [suggestion()] }) }), NOW);
    expect(none.admin[0]).not.toHaveProperty('pictures');
    expect(en(none).marks.find((m) => m.kind === 'suggested')!.detail).not.toHaveProperty('pictures');
  });

  it('shows a suggestion about one language\'s film on that language\'s row only', () => {
    const french = suggestion({ kind: 'voice', language: 'fr', decision: 'accepted', decidedAt: at(3), fix: { state: 'failed', pr: 482, at: at(2), run: null, note: 'no' } });
    const b = videoBoard(input({ films: [film(), film({ language: 'fr' })], nightly: ['en', 'fr'], status: { en: status([{}]), fr: status([{}], { language: 'fr' }) }, feedback: feedback({ suggestions: [french] }) }), NOW);
    expect(keys(b)).toEqual(['current']);
    expect(b.videos.find((v) => v.language === 'fr')!.states.map((s) => s.key)).toEqual(['fixFailed']);
    expect(b.admin.find((a) => a.kind === 'fixFailed')).toMatchObject({ language: 'fr' });
  });

  it('says nothing is left to do when the video already does what a fix asked', () => {
    const b = videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ clear: true, decision: 'accepted', decidedAt: at(5), fix: { state: 'unneeded', pr: null, at: at(4), run: null, note: 'Step 3 already says Language.' } })] }) }), NOW);
    expect(keys(b)).toEqual(['current']);
    expect(b.admin.filter((a) => a.kind !== 'paused')).toEqual([]);
    expect(en(b).marks.find((m) => m.kind === 'fix')).toMatchObject({ text: 'Fix no change needed', detail: { lines: ['Say "Language" in full', 'Why: Step 3 already says Language.'] } });
  });

  it('says until when the changes to a video collect, and never that it is up to date', () => {
    const b = videoBoard(input({ status: { en: status([{ tonight: 'waits', until: '2027-01-05T20:00:00Z' }]) } }), NOW);
    expect(en(b).states).toEqual([{ key: 'collects', text: 'Changes collect, filmed from Jan 5', level: 'info' }]);
    expect(b.admin.filter((a) => a.kind !== 'paused')).toEqual([]);
  });

  it('says a screen change slots a video for tonight\'s check', () => {
    const slot = { sha: 'd'.repeat(40), pr: 455, subject: 'Merge pull request #455', screens: ['Language'] };
    const b = videoBoard(input({ status: { en: status([{ slots: [slot] }]) } }), NOW);
    expect(en(b).states[0]).toMatchObject({ key: 'slotted', link: 'https://github.com/genesis-ai-dev/langquest-next/pull/455' });
    expect(b.worker).toContainEqual(expect.objectContaining({ kind: 'check', title: 'Tonight: check 1 video in en for screen changes' }));
    expect(b.admin).toContainEqual(expect.objectContaining({ kind: 'screen', who: 'claude', instruct: expect.stringContaining('PR 455') }));
  });

  it('shows comments not looked at, and a reply to post until a person says what became of it', () => {
    const comment = { id: 'c1', kind: 'comment' as const, tutorial: 'record-a-passage', language: 'en', at: at(30), ref: 'Ugx', youtubeId: 'dQw4w9WgXcQ', pr: null, text: 'The G is cut off', english: null, reply: null, replyEnglish: null, lookedAt: null, outcome: null };
    expect(keys(videoBoard(input({ feedback: feedback({ inputs: [comment], waiting: 1 }) }), NOW))).toEqual(['comment']);
    const replied = { ...comment, lookedAt: at(20), reply: 'Thanks, we fix it.', replyEnglish: 'Thanks, we fix it.' };
    const b = videoBoard(input({ feedback: feedback({ inputs: [replied] }) }), NOW);
    expect(keys(b)).toEqual(['reply']);
    expect(b.admin[0]).toMatchObject({ kind: 'reply', who: 'you', video: 'Record a passage', link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=Ugx',
      reply: { id: 'c1', comment: 'The G is cut off', original: null, text: 'Thanks, we fix it.', english: null, link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=Ugx' } });
    // It waits while the comment is kept (30 days), not 14 days: the page now knows what became of it.
    expect(keys(videoBoard(input({ feedback: feedback({ inputs: [{ ...replied, at: at(15 * 24) }] }) }), NOW))).toEqual(['reply']);
    // Posted by a person, or none needed: the card and the state go, and the comment's mark says which.
    for (const replyDone of ['posted', 'none'] as const) {
      const done = videoBoard(input({ feedback: feedback({ inputs: [{ ...replied, replyDone, replyDoneAt: at(1) }] }) }), NOW);
      expect(keys(done)).toEqual(['current']);
      expect(done.admin.filter((a) => a.kind === 'reply')).toEqual([]);
      expect(en(done).marks.find((m) => m.kind === 'comment')!.detail.lines).toContain(replyDone === 'posted' ? 'A person posted the reply.' : 'A person chose to post no reply.');
    }
    // A comment in another language: the reply is in that language, with both in English beside them.
    const french = { ...replied, language: 'fr', text: 'Le G est coupé', english: 'The G is cut off', reply: 'Merci, nous le corrigeons.', replyEnglish: 'Thanks, we fix it.' };
    const fr = videoBoard(input({ films: [film(), film({ language: 'fr' })], feedback: feedback({ inputs: [french] }), nightly: ['en', 'fr'] }), NOW);
    expect(fr.admin.find((a) => a.kind === 'reply')!.reply).toMatchObject({ comment: 'The G is cut off', original: 'Le G est coupé', text: 'Merci, nous le corrigeons.', english: 'Thanks, we fix it.' });
  });

  it('says what waits for YouTube: a film to publish, or one chosen and waiting for the day\'s limit', () => {
    const newer = film({ sha256: sha('b'), madeAt: at(5), chosenAt: null, publishedAt: null, youtubeId: null });
    expect(keys(videoBoard(input({ films: [film(), newer] }), NOW))).toEqual(['publish']);
    const chosen = { ...newer, chosenAt: at(4) };
    const waiting = [{ tutorial: 'record-a-passage', language: 'en', sha256: sha('b'), title: 'Record a passage', playlist: 'Translators', seconds: 80, madeAt: at(5), chosenAt: at(4), failed: null, failedAt: null, replaces: 'dQw4w9WgXcQ' }];
    const b = videoBoard(input({ films: [film(), chosen], tutorials: { channels: [], waiting } }), NOW);
    expect(keys(b)).toEqual(['upload']);
    expect(b.worker).toContainEqual(expect.objectContaining({ kind: 'upload', title: 'Put 1 new film in en on YouTube' }));
  });

  it('links each video to the version on YouTube now: the newest film that went up, not a newer one that waits', () => {
    const newer = film({ sha256: sha('b'), madeAt: at(5), chosenAt: null, publishedAt: null, youtubeId: null });
    expect(en(videoBoard(input({ films: [film(), newer] }), NOW)).youtube).toBe('https://youtu.be/dQw4w9WgXcQ');
    const again = film({ sha256: sha('c'), madeAt: at(6), publishedAt: at(5), youtubeId: 'secondVer01' });
    expect(en(videoBoard(input({ films: [film(), again, newer] }), NOW)).youtube).toBe('https://youtu.be/secondVer01');
    // Never on YouTube: no link.
    expect(en(videoBoard(input({ films: [newer] }), NOW)).youtube).toBeNull();
  });

  it('pauses the languages not filmed each night, and says so once in the admin list', () => {
    const b = videoBoard(input({ films: [film(), film({ language: 'fr' })] }), NOW);
    expect(b.videos.find((v) => v.language === 'fr')!.states.map((s) => s.key)).toEqual(['paused']);
    expect(b.admin.filter((a) => a.kind === 'paused')).toHaveLength(1);
    expect(b.admin.find((a) => a.kind === 'paused')!.title).toBe('15 languages are paused');
  });

  it('says a paused language whose connected channel has no video, and counts it on the language', () => {
    const channel = (language: string) => ({ channelId: 'UC' + language, language, title: language, connectedAt: at(400), section: 'made' }) as NonNullable<VideosInput['tutorials']>['channels'][number];
    const b = videoBoard(input({ films: [film(), film({ language: 'fr' })], tutorials: { channels: [channel('en'), channel('fr'), channel('tl')], waiting: [] } }), NOW);
    const empty = b.admin.filter((a) => a.kind === 'empty');
    // French has a video up, and Portuguese has no connected channel here: only Tagalog's channel is empty.
    expect(empty.map((a) => a.language)).toEqual(['tl']);
    expect(empty[0]).toMatchObject({ title: 'Tagalog: 0 videos on YouTube', who: 'you' });
    expect(b.languages.find((l) => l.language === 'tl')).toMatchObject({ nightly: false, issues: 1 });
    expect(b.languages.find((l) => l.language === 'fr')).toMatchObject({ nightly: false, issues: 0 });
    // Filmed each night, it waits on the night, not on the admin.
    expect(videoBoard(input({ tutorials: { channels: [channel('tl')], waiting: [] }, nightly: ['en', 'tl'] }), NOW).admin.filter((a) => a.kind === 'empty')).toEqual([]);
  });

  it('counts in each language the videos that need a person, not the pause', () => {
    const b = videoBoard(input({ films: [film(), film({ language: 'fr' })], feedback: feedback({ suggestions: [suggestion()] }) }), NOW);
    expect(b.languages.find((l) => l.language === 'en')).toMatchObject({ nightly: true, issues: 1 });
    // A suggestion's card is on its film's language (English when it names none).
    expect(b.languages.find((l) => l.language === 'fr')).toMatchObject({ nightly: false, issues: 0 });
    expect(b.admin.find((a) => a.kind === 'approve')).toMatchObject({ tutorial: 'record-a-passage', language: 'en' });
    expect(b.languages.find((l) => l.language === 'es')).toMatchObject({ issues: 0 });
  });

  it('opens each mark\'s details: the change, the films to compare, the comment as written', () => {
    const app = { kind: 'screen' as const, steps: [3], screens: ['Language'], changes: [{ sha: 'e'.repeat(40), pr: 403, subject: 'Nearby sync' }] };
    const comment = { id: 'c1', kind: 'comment' as const, tutorial: 'record-a-passage', language: 'en', at: at(30), ref: 'Ugx', youtubeId: 'dQw4w9WgXcQ', pr: null, text: 'La G está cortada', english: 'The G is cut off', reply: null, replyEnglish: null, lookedAt: null, outcome: null };
    const b = videoBoard(input({
      films: [film(), film({ sha256: sha('b'), madeAt: at(3), chosenAt: null, publishedAt: null, youtubeId: null })], feedback: feedback({ inputs: [comment] }),
      status: { en: status([{ film: { sha256: sha('b'), filmedAt: at(3), commit: null, why: [app] } }]) }
    }), NOW);
    const newFilm = en(b).marks.find((m) => m.kind === 'film' && m.cause === 'app')!;
    expect(newFilm.detail.links[0]).toEqual({ text: 'App change: PR 403 (Nearby sync)', href: 'https://github.com/genesis-ai-dev/langquest-next/pull/403/files' });
    expect(newFilm.detail.films.map((f) => f.label)).toEqual(['This film', 'The film before']);
    expect(newFilm.detail.films[1]!.href).toBe(`/api/tutorials/en/record-a-passage/${sha('a')}.mp4`);
    expect(en(b).marks.find((m) => m.kind === 'comment')!.detail).toMatchObject({ quote: 'La G está cortada', lines: ['In English: The G is cut off', 'Claude has not looked at it yet.'] });
  });

  it('says who acts next on a failing film, and that Claude has the admin\'s instruction once sent', () => {
    const failing = input({ status: { en: status([{ tonight: 'failed' }]) } });
    const before = videoBoard(failing, NOW).admin.find((a) => a.kind === 'fails')!;
    expect(before).toMatchObject({ who: 'claude', instruct: expect.stringContaining('fails each night') });
    expect(before.next).toContain('Claude looks at it at its next look');
    const looked = videoBoard({ ...failing, feedback: feedback({ last: { at: at(2), sha: 'f'.repeat(40), runUrl: 'https://github.com/r/9', looked: 1, suggested: 0, code: 0 } }) }, NOW).admin.find((a) => a.kind === 'fails')!;
    expect(looked).toMatchObject({ kind: 'fails', who: 'claude' });
    const rejected = videoBoard({ ...failing, feedback: feedback({ suggestions: [suggestion({ madeAt: at(2), decision: 'rejected', decidedAt: at(1) })] }) }, NOW).admin.find((a) => a.kind === 'fails')!;
    expect(rejected).toMatchObject({ who: 'you' });
    expect(rejected.next).toContain('Each night fails again');
    const note = { id: 'n1', kind: 'note' as const, tutorial: 'record-a-passage', language: null, at: at(1), ref: null, youtubeId: null, pr: null,
      text: 'Instruction from an admin. ...\nClaude, do this: tap On this device', english: null, reply: null, replyEnglish: null, lookedAt: null, outcome: null };
    const after = videoBoard({ ...failing, feedback: feedback({ inputs: [note] }) }, NOW).admin.find((a) => a.kind === 'fails')!;
    expect(after).toMatchObject({ who: 'claude', instructed: { at: at(1), looked: false } });
    // Once the Worker knows instructions, one is an accepted suggestion of kind 'instruction', with its fix.
    const instruction = suggestion({ id: 'i1', kind: 'instruction', title: 'the film fails', detail: 'tap On this device', madeAt: at(1), decision: 'accepted', decidedAt: at(1), language: 'en' });
    const queued = videoBoard({ ...failing, feedback: feedback({ suggestions: [instruction] }) }, NOW);
    expect(queued.admin.find((a) => a.kind === 'fails')).toMatchObject({ who: 'claude', instructed: { text: 'tap On this device', fix: null } });
    expect(keys(queued)).toContain('toFix');
    expect(queued.worker).toContainEqual(expect.objectContaining({ kind: 'toFix', detail: expect.stringContaining('Your instruction: tap On this device') }));
    // Its pull request merges itself: the problem's card stays with Claude, and says so.
    const open = videoBoard({ ...failing, feedback: feedback({ suggestions: [{ ...instruction, fix: { state: 'open', pr: 470, at: at(0.5), run: null, note: null } }] }) }, NOW);
    expect(open.admin.map((a) => a.kind)).toEqual(['paused', 'fails']);
    expect(open.admin.find((a) => a.kind === 'fails')).toMatchObject({ who: 'claude', instructed: { fix: { state: 'open', pr: 470 } } });
    // A fix that failed says the rest in its own card: the problem's card goes.
    const failedFix = videoBoard({ ...failing, feedback: feedback({ suggestions: [{ ...instruction, fix: { state: 'failed', pr: 470, at: at(0.5), run: null, note: 'Its checks failed (gate: failure), so the pull request is closed.' } }] }) }, NOW);
    expect(failedFix.admin.map((a) => a.kind)).toEqual(['fixFailed', 'paused']);
    // An older note does not answer a newer problem.
    expect(videoBoard({ ...failing, feedback: feedback({ inputs: [{ ...note, at: at(20) }] }) }, NOW).admin.find((a) => a.kind === 'fails')!.instructed).toBeUndefined();
  });

  it('says which sources it could not read', () => {
    expect(videoBoard(input({ films: null, status: {}, nightly: null }), NOW).missing).toEqual([
      'films (migration 20261113234000_tutorial_films.sql)', 'the filming run on GitHub', 'the nightly language list',
      'the nightly status files (the first comes the night after PR 449 merges)'
    ]);
  });

  it('marks each film on the timeline with what made it', () => {
    const app = { kind: 'screen' as const, steps: [3], screens: ['my_work', 'settings_home'], changes: [{ sha: 'e'.repeat(40), pr: 403, subject: 'x' }] };
    const b = videoBoard(input({ films: [film({ sha256: sha('b'), madeAt: at(3) })], status: { en: status([{ film: { sha256: sha('b'), filmedAt: at(3), commit: null, why: [app] } }]) } }), NOW);
    // A screen is said by its name, never by its id in the app's flow.
    expect(en(b).marks.find((m) => m.kind === 'film')).toMatchObject({ cause: 'app', text: 'Words changed on My work, Settings (PR 403)' });
    expect(en(b).film!.causes).toEqual([{ mark: 'app', text: 'Words changed on My work, Settings', links: [{ text: 'PR 403', href: 'https://github.com/genesis-ai-dev/langquest-next/pull/403/files' }] }]);
    expect(JSON.stringify(b)).not.toMatch(/my_work|settings_home/);
  });
});

describe('reading', () => {
  it('reads the nightly languages from tutorials.yml', () => {
    expect(nightlyLanguages('env:\n  # comment\n  NIGHTLY_LANGUAGES: en,fr\n')).toEqual(['en', 'fr']);
    expect(nightlyLanguages('env: {}')).toBeNull();
  });

  it('names causes', () => {
    expect(causeOf(null)).toBe('unknown');
    expect(causeOf([{ kind: 'screen', steps: [1], screens: [], changes: [], shared: true }])).toBe('tool');
    expect(whyText([{ kind: 'script', changes: [{ sha: 'f'.repeat(40), pr: null, subject: '' }] }])).toBe('Script changed (fffffff)');
    expect(filmCauses([{ kind: 'script', changes: [{ sha: 'f'.repeat(40), pr: null, subject: '' }] }, { kind: 'new' }])).toEqual([
      { mark: 'script', text: 'Script changed', links: [{ text: 'fffffff', href: `https://github.com/genesis-ai-dev/langquest-next/commit/${'f'.repeat(40)}` }] }, { mark: 'new', text: 'First film', links: [] }]);
    expect(filmCauses(null)).toEqual([]);
    expect(['my_work', 'settings_home', 'map_home', 'review_capture', 'workspace', 'home'].map(screenName)).toEqual(['My work', 'Settings', 'Map', 'Review capture', 'Workspace', 'Home']);
  });

  it('builds the lists from GitHub alone when the database cannot be reached', async () => {
    const fetcher = (async (url: string) => {
      if (url.includes('/contents/.github/workflows/tutorials.yml')) return Response.json({ content: btoa('env:\n  NIGHTLY_LANGUAGES: en\n') });
      if (url.includes('/actions/workflows/tutorials.yml/runs')) return Response.json({ workflow_runs: [] });
      if (url.endsWith('/status-en.json')) return Response.json(status([{}]));
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;
    const s = await videosSection({ GITHUB_REPO: 'genesis-ai-dev/langquest-next' }, fetcher);
    expect(s.state).toBe('ok');
    const d = s.data as ReturnType<typeof videoBoard>;
    expect(d.languages.find((l) => l.language === 'en')).toMatchObject({ nightly: true, statusAt: at(10) });
    expect(d.videos.filter((v) => v.language === 'en').map((v) => v.tutorial)).toEqual(['record-a-passage']);
    expect(d.missing).toContain('suggestions and comments');
  });
});

describe('Fix it: the agent team fixes the app for a suggestion (docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md)', () => {
  const asked = (o: Record<string, unknown> = {}) => ({ askedAt: at(5), notes: [], fix: null, ...o });
  const note = (o: Record<string, unknown> = {}) => ({ at: at(5), text: 'Fix it, from the Tutorial videos page', takenAt: null, tries: 0, answeredAt: null, result: null, answer: null, pr: null, ...o });
  const record = (o: Record<string, unknown> = {}) => ({ decision: 'waits', reason: 'instruction', why: null, pr: 640, verdict: 'review', summary: 'The French button shortens "la" before a vowel.',
    cause: null, review: null, runUrl: null, at: at(3), before: true, beforeAfter: true, ...o });
  const code = (o: Record<string, unknown> = {}) => suggestion({ kind: 'code', decision: 'accepted', decidedAt: at(5), issue: 'LAN-400', issueUrl: 'https://linear.app/x/issue/LAN-400', ...o });
  const board = (s: Record<string, unknown>, prs: VideosInput['prs'] = []) => videoBoard(input({ feedback: feedback({ suggestions: [s as never] }), prs }), NOW);

  const card = (b: ReturnType<typeof videoBoard>) => b.admin.find((a) => a.kind === 'appFix');

  it('offers Fix it beside Only file in Linear on a suggestion about the app, and Fix it in the app on a change to the video that failed', () => {
    const waiting = board(suggestion({ kind: 'code' }));
    expect(waiting.admin[0]).toMatchObject({ kind: 'approve', fixApp: 's1' });
    expect(waiting.admin[0]!.next).toMatch(/^Fix it: Claude changes the app\. The fix merges by itself/);
    expect(board(suggestion()).admin[0]!.fixApp).toBeUndefined();
    const failed = board(suggestion({ kind: 'instruction', decision: 'accepted', decidedAt: at(5), fix: { state: 'failed', pr: null, at: at(4), run: null, note: 'The capital comes from the app.' } }));
    expect(failed.admin[0]).toMatchObject({ kind: 'fixFailed', fixApp: 's1' });
    // Once asked (or handed over by the video fix run), the failed change becomes the fix in the app's card: Claude's turn.
    const moved = board(suggestion({ kind: 'instruction', decision: 'accepted', decidedAt: at(5), issue: 'LAN-401', fix: { state: 'failed', pr: null, at: at(4), run: null, note: 'x' }, app: asked({ notes: [note()], handed: true }) }));
    expect(moved.admin.filter((a) => a.kind !== 'paused').map((a) => a.kind)).toEqual(['appFix']);
    expect(card(moved)).toMatchObject({ who: 'claude', app: { stage: 'queued', issue: 'LAN-401' } });
  });

  it('follows the fix on one card with no tap: to Linear, the team\'s run, the checks, the merge and the new film', () => {
    const filing = card(board(code({ issue: null, issueUrl: null, app: asked() })))!;
    expect(filing).toMatchObject({ who: 'claude', app: { stage: 'filing', issue: null } });
    expect(card(board(code({ app: asked({ notes: [note()] }) })))).toMatchObject({ who: 'claude', app: { stage: 'queued' } });
    const writing = board(code({ app: asked({ notes: [note({ takenAt: at(4), tries: 1 })] }) }));
    expect(card(writing)).toMatchObject({ who: 'claude', app: { stage: 'writing' } });
    expect(keys(writing)).toContain('fixing');
    // The fix keeps the rules: it merges by itself when its checks pass. Nothing waits on the admin.
    const checks = board(code({ app: asked({ notes: [note({ takenAt: at(4), answeredAt: at(3), result: 'changed', answer: 'I changed the French words.', pr: 640 })], fix: record({ decision: 'merge', reason: null }) }) }),
      [{ number: 640, title: 'x', url: 'u', state: 'open', mergedAt: null, issues: ['LAN-400'] }]);
    expect(card(checks)).toMatchObject({ who: 'claude', link: 'https://github.com/genesis-ai-dev/langquest-next/pull/640',
      app: { stage: 'checks', pr: 640, answer: 'I changed the French words.', before: true, after: true, why: null } });
    expect(card(checks)!.next).toMatch(/merges by itself when its checks pass/);
    expect(keys(checks)).toContain('merge');
    // Merged: the next fix run films the video again; then the film run has it; then the new film is in.
    const merged = board(code({ app: asked({ fix: record({ decision: 'merge', reason: null }) }) }), [{ number: 640, title: 'x', url: 'u', state: 'merged', mergedAt: at(1), issues: ['LAN-400'] }]);
    expect(card(merged)).toMatchObject({ who: 'claude', app: { stage: 'merged', pr: 640 } });
    expect(keys(merged)).toContain('filming');
    expect(card(board(code({ app: asked({ fix: record({ decision: 'merge', reason: null }), refilmAt: at(0.5), refilmPr: 640 }) })))).toMatchObject({ app: { stage: 'filming', pr: 640 } });
    const filmed = board(code({ app: asked({ fix: record({ decision: 'merge', reason: null }), refilmAt: at(2), refilmPr: 640, filmedAt: at(1) }) }));
    expect(card(filmed)).toMatchObject({ who: 'claude', app: { stage: 'filmed' } });
    expect(card(filmed)!.next).toMatch(/^Done/);
    // A day after the new film, the card goes away; the record keeps the chain.
    expect(card(board(code({ app: asked({ fix: record({ decision: 'merge', reason: null }), refilmAt: at(30), refilmPr: 640, filmedAt: at(25) }) })))).toBeUndefined();
  });

  it('sees a fix that another pull request landed in the place of the team\'s own', () => {
    const pull = (number: number, mergedAt: string | null, issues = ['LAN-400']) => ({ number, title: 'x', url: 'u', state: mergedAt ? 'merged' as const : 'open' as const, mergedAt, issues });
    const waits = code({ app: asked({ notes: [note({ answeredAt: at(3), result: 'changed' })], fix: record({ reason: 'decision', why: 'Two places fit the button.' }) }) });
    expect(card(board(waits, [pull(700, at(1))]))).toMatchObject({ who: 'claude', app: { stage: 'merged', pr: 700 } });
    // One that merged before the fix was written, or names another issue, is not it.
    expect(card(board(waits, [pull(700, at(4))]))).toMatchObject({ who: 'you', app: { stage: 'yours', pr: 640 } });
    expect(card(board(waits, [pull(700, at(1), ['LAN-401'])]))).toMatchObject({ who: 'you', app: { stage: 'yours', pr: 640 } });
    // The team made no change, and a person changed it another way.
    expect(card(board(code({ app: asked({ notes: [note({ answeredAt: at(3), result: 'answered', answer: 'The app is right.' })] }) }), [pull(700, at(1))]))).toMatchObject({ who: 'claude', app: { stage: 'merged', pr: 700 } });
  });

  it('says between the filing and the merge what the issue\'s one rule says, so its two cards never differ (docs/dashboard-truth.md)', () => {
    const answered = { notes: [note({ takenAt: at(4), answeredAt: at(3), result: 'none', answer: 'Main has it.' })], fix: record({ decision: 'none', reason: 'not_a_bug', pr: null }) };
    const by = (way: IssueWay | null, app: Record<string, unknown> = answered) => card(videoBoard(input({ feedback: feedback({ suggestions: [code({ app: asked(app) }) as never] }), prs: [], ways: way ? { 'LAN-400': way } : {} }), NOW));
    // The records alone said "read Claude's answer"; an agent has the issue again since.
    expect(by({ stage: 'fix', who: 'claude', why: 'queued', queue: 'back' })).toMatchObject({ who: 'claude', app: { stage: 'queued' } });
    expect(by({ stage: 'fix', who: 'claude', why: 'plan', at: 1 })).toMatchObject({ who: 'claude', app: { stage: 'writing' } });
    expect(by({ stage: 'answer', who: 'person', why: 'noBug' })).toMatchObject({ who: 'you', app: { stage: 'none', why: 'Main has it.' } });
    expect(by({ stage: 'answer', who: 'person', why: 'over', pr: 640 })).toMatchObject({ who: 'you', app: { stage: 'none', pr: null, why: 'Its pull request is not open now, but the issue is open.' } });
    expect(by({ stage: 'yes', who: 'person', why: 'read', pr: 640 }, { fix: record() })).toMatchObject({ who: 'you', app: { stage: 'yours', pr: 640 } });
    // A person's message says itself where it is; a closed issue asks nobody.
    expect(by({ stage: 'fix', who: 'claude', why: 'told' }, { notes: [note()] })).toMatchObject({ who: 'claude', app: { stage: 'queued' } });
    expect(by(null)).toBeUndefined();
    // Every answer of the rule has a stage where the same one acts.
    for (const why of Object.keys(WAY_WORDS) as Why[]) {
      if (why === 'told' || why === 'closed' || why === 'canceled') continue;
      const who = why === 'developer' || why === 'new' || WAY_WORDS[why].level === 'you' ? 'you' : 'claude';
      expect([why, by({ stage: 'fix', who: 'claude', why })?.who]).toEqual([why, who]);
    }
  });

  it('follows a fault that Claude\'s look handed over: nobody is asked, in any language, until a choice is left', () => {
    const film = code({ language: null, app: asked({ byClaude: true, handed: true, notes: [note({ claude: true, takenAt: at(4), tries: 1 })], fix: record({ decision: 'none', reason: 'checks', pr: null }) }) });
    const repeat = suggestion({ id: 's2', kind: 'screen', language: 'es', problem: 's1' });
    const both = (first: Record<string, unknown>) => videoBoard(input({ feedback: feedback({ suggestions: [first as never, repeat as never] }) }), NOW);
    // Between two tries Claude has it; the Spanish repeat asks nobody.
    const trying = both(film);
    expect(card(trying)).toMatchObject({ who: 'claude', app: { stage: 'writing', byClaude: true } });
    expect(trying.admin.filter((a) => a.who === 'you' && a.sid)).toEqual([]);
    // A choice about the look waits on the admin, with the pull request ready.
    const choice = both(code({ language: null, app: asked({ byClaude: true, notes: [note({ claude: true, takenAt: at(4), answeredAt: at(3), result: 'changed' })], fix: record({ reason: 'decision', why: 'Two places fit the button.' }) }) }));
    expect(card(choice)).toMatchObject({ who: 'you', app: { stage: 'yours', pr: 640, why: 'It needs a developer: Two places fit the button.' } });
    expect(choice.admin.filter((a) => a.sid === 's2')).toEqual([]);
    // Filmed again some days ago: the repeat asks again, since its own film may still show the fault.
    expect(both(code({ language: null, app: asked({ byClaude: true, refilmAt: at(120), refilmPr: 640, filmedAt: at(110) }) })).admin.filter((a) => a.sid === 's2')).toHaveLength(1);
  });

  it('says an app fix is proven only from its pictures, and not when the agent team says it changed nothing', () => {
    expect(card(board(code({ app: asked({ fix: record() }) })))!.problem!.fix).toMatchObject({ pr: 640, proven: true });
    const none = card(board(code({ app: asked({ fix: record({ summary: 'No change. Main already says it.', verdict: 'not_a_bug' }) }) })))!;
    expect(none.problem!.fix).toMatchObject({ pr: 640, proven: false });
  });

  it('waits on the admin only when they asked to see it first, the rule needs a developer, or the team made no fix', () => {
    const open = [{ number: 640, title: 'x', url: 'u', state: 'open' as const, mergedAt: null, issues: ['LAN-400'] }];
    const first = card(board(code({ app: asked({ askFirst: true, notes: [note({ answeredAt: at(3), result: 'changed' })], fix: record() }) }), open))!;
    expect(first).toMatchObject({ who: 'you', app: { stage: 'yours', pr: 640, askFirst: true, why: 'You asked to see the change before it merges.' } });
    expect(first.next).toMatch(/^You asked to see the change before it merges\. Merge it/);
    const dev = card(board(code({ app: asked({ notes: [note({ answeredAt: at(3), result: 'changed' })], fix: record({ reason: 'paths', why: 'supabase/migrations/1_x.sql is outside the app.' }) }) }), open))!;
    expect(dev).toMatchObject({ who: 'you', app: { stage: 'yours', why: 'It needs a developer: supabase/migrations/1_x.sql is outside the app.' } });
    expect(keys(board(code({ app: asked({ notes: [note({ answeredAt: at(3), result: 'changed' })], fix: record({ reason: 'paths' }) }) }), open))[0]).toBe('approve');
    // "merge it" on the card: Claude merges it when its checks pass.
    const merging = card(board(code({ app: asked({ notes: [note({ text: 'merge it', at: at(1) }), note({ answeredAt: at(3), result: 'changed' })], fix: record() }) })))!;
    expect(merging).toMatchObject({ who: 'claude', app: { stage: 'checks' } });
    const none = card(board(code({ app: asked({ notes: [note({ answeredAt: at(3), result: 'none', answer: 'Main has the fix already: PR 507.' })], fix: record({ decision: 'none', reason: 'not_a_bug', pr: null }) }) })))!;
    expect(none).toMatchObject({ who: 'you', app: { stage: 'none', pr: null, why: 'Main has the fix already: PR 507.' } });
  });
});

describe('a change that failed, which a pull request of its own fixed (docs/decisions/2026-11-21-a-failed-video-change-learns-the-pull-request-that-fixed-it.md)', () => {
  const failedFix = { state: 'failed', pr: null, at: at(6), run: null, note: 'The capital comes from the app (common.justNow in apps/mobile/src/i18n/fr.json).' };
  const fixedBy = (o: Record<string, unknown> = {}) => ({ pr: 633, mergedAt: at(5), file: 'apps/mobile/src/i18n/fr.json', filmedAt: at(4), at: at(3), ...o });
  const board = (s: Record<string, unknown>) => videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ kind: 'instruction', decision: 'accepted', decidedAt: at(7), fix: failedFix, ...s }) as never] }) }), NOW);

  it('says "Fixed by PR N, filmed again", waits on nobody, and no longer says the change failed', () => {
    const b = board({ fixedBy: fixedBy() });
    const cards = b.admin.filter((a) => a.kind !== 'paused');
    expect(cards.map((a) => a.kind)).toEqual(['fixed']);
    expect(cards[0]).toMatchObject({ who: 'done', title: 'Record a passage: Fixed by PR 633, filmed again', link: 'https://github.com/genesis-ai-dev/langquest-next/pull/633' });
    // The file goes under the technical part; the next step says it in plain words.
    expect(cards[0]!.next).toMatch(/^Pull request 633 fixed the problem in the app\. The filming made the video again/);
    expect(cards[0]!.detail).toMatch(/For the fix: pull request 633 changed apps\/mobile\/src\/i18n\/fr\.json, the file Claude named as the cause/);
    expect(keys(b)).not.toContain('fixFailed');
    expect(b.changes[0]).toMatchObject({ state: 'failed', pr: 633, link: 'https://github.com/genesis-ai-dev/langquest-next/pull/633', fixedBy: { pr: 633 } });
    // A pull request that names the change.
    expect(board({ fixedBy: fixedBy({ file: null }) }).admin.find((a) => a.kind === 'fixed')!.detail).toMatch(/pull request 633 names this change\./);
  });

  it('keeps the card a day, then only the record and Changes made say it', () => {
    const old = board({ fixedBy: fixedBy({ at: at(30) }) });
    expect(old.admin.filter((a) => a.kind !== 'paused')).toEqual([]);
    expect(old.changes[0]!.fixedBy).toMatchObject({ pr: 633 });
  });

  it('without it, the change failed still waits on the admin', () => {
    expect(board({ fixedBy: null }).admin.find((a) => a.kind !== 'paused')).toMatchObject({ kind: 'fixFailed', who: 'you' });
  });
});

describe('the app languages\' names on a card', () => {
  it('are core\'s English names, but for the three the cards have always said their own way', () => {
    expect(LANGUAGE_NAMES).toEqual({ en: 'English', es: 'Spanish', pt: 'Portuguese', fr: 'French', ar: 'Arabic', sw: 'Swahili', ha: 'Hausa', am: 'Amharic',
      hi: 'Hindi', bn: 'Bangla', ne: 'Nepali', id: 'Indonesian', th: 'Thai', my: 'Burmese', 'zh-Hans': 'Simplified Chinese', tl: 'Tagalog' });
  });
});

describe('one card for each problem of a video (docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md)', () => {
  const fr = (videos: Partial<V>[]) => status(videos, { language: 'fr' });
  const two = (o: Partial<VideosInput> = {}) => input({ nightly: ['en', 'fr'], films: [film(), film({ language: 'fr' })], status: { en: status([{}]), fr: fr([{}]) }, ...o });

  it('folds a suggestion that repeats a problem into the card of the one it repeats, with its issue and its languages', () => {
    const lead = suggestion({ id: 's1', kind: 'screen', language: 'en', title: 'The arrow covers the card', issue: 'LAN-500', issueUrl: 'https://linear.app/x/issue/LAN-500' });
    const again = suggestion({ id: 's2', kind: 'screen', language: 'fr', title: 'The arrow covers the card (French)', madeAt: at(2), problem: 's1', issue: 'LAN-500' });
    const other = suggestion({ id: 's3', kind: 'script', language: 'en', title: 'Say Done', madeAt: at(3) });
    const b = videoBoard(two({ feedback: feedback({ suggestions: [lead, again, other], videos: [{ tutorial: 'record-a-passage', title: 'Record a passage', about: "Here's how to record a passage." }] }) }), NOW);
    const cards = b.admin.filter((a) => a.kind === 'approve');
    expect(cards.map((a) => a.sid).sort()).toEqual(['s1', 's3']);
    const card = cards.find((a) => a.sid === 's1')!;
    expect(card.problem).toMatchObject({ key: 's1', issue: 'LAN-500', languages: ['en', 'fr'], teaches: 'How to record a passage.', fix: null,
      also: [{ kind: 'approve', language: 'fr', title: 'Record a passage: The arrow covers the card (French)' }] });
    // The French row counts it too.
    expect(b.languages.find((l) => l.language === 'fr')).toMatchObject({ issues: 1 });
  });

  it('asks a question about the video in every language on the English row, and on a stopped film it is newer than', () => {
    const sg = suggestion({ id: 's1', kind: 'screen', language: null, title: 'Must it also say how to come back?', madeAt: at(30) });
    const keysOf = (list: NonNullable<VideosInput['feedback']>['suggestions'], tonight: V['tonight'] = 'same') => {
      const b = videoBoard(two({ status: { en: status([{}]), fr: fr([{ tonight, held: tonight === 'held' ? ['0:34: the arrow covers the card'] : [] }]) }, feedback: feedback({ suggestions: list }) }), NOW);
      return ['en', 'fr'].map((l) => b.videos.find((v) => v.language === l)!.states.map((s) => s.key));
    };
    expect(keysOf([sg])).toEqual([expect.arrayContaining(['approve']), expect.not.arrayContaining(['approve'])]);
    expect(keysOf([sg], 'held')[1]).not.toContain('approve');
    expect(keysOf([{ ...sg, waits: { at: at(0), why: 'Say it, or not?' } }], 'held')[1]).not.toContain('approve');
    expect(keysOf([{ ...sg, seenIn: { fr: at(0) } }], 'held')[1]).toContain('approve');
    // Another change mended it, and no film shows it yet: nobody has to answer.
    const mended = [{ ...sg, mended: { at: at(0), sha: 'a'.repeat(40) } }];
    expect(keysOf(mended, 'held')).toEqual([['tonight'], expect.arrayContaining(['held', 'tonight'])]);
    expect(videoBoard(two({ feedback: feedback({ suggestions: mended }) }), NOW).admin.filter((a) => a.kind === 'approve')).toEqual([]);
    // Claude makes the change for the Spanish film's repeat: the stopped French film waits for that change too.
    const made = suggestion({ id: 's2', kind: 'screen', language: 'es', madeAt: at(20), problem: 's1', decision: 'accepted', decidedAt: at(20), clear: true });
    expect(keysOf([sg, made], 'held')[1]).toContain('toFix');
  });

  it('says that Claude tries a change again that the look started again', () => {
    const fix = { state: 'failed' as const, pr: null, at: at(100), run: null, note: 'why=safety\nx', tries: 1 };
    const b = (again: string | null) => videoBoard(input({ feedback: feedback({ suggestions: [suggestion({ id: 's1', kind: 'screen', decision: 'accepted', decidedAt: at(120), fix: { ...fix, again } })] }) }), NOW);
    expect(b(null).admin.map((a) => a.kind)).toContain('fixFailed');
    expect(b(at(1)).admin.map((a) => a.kind)).not.toContain('fixFailed');
    expect(b(at(1)).worker).toContainEqual(expect.objectContaining({ kind: 'toFix', title: expect.stringContaining('try 2 of 3') }));
  });

  it('folds a held film into the card of a suggestion that covers its language', () => {
    const sg = suggestion({ id: 's1', kind: 'screen', language: 'fr', title: 'The French film is held at the arrow' });
    const b = videoBoard(two({ status: { en: status([{}]), fr: fr([{ tonight: 'held', held: ['0:34: the arrow covers the card'] }]) }, feedback: feedback({ suggestions: [sg] }) }), NOW);
    expect(b.admin.filter((a) => a.tutorial).map((a) => a.kind)).toEqual(['approve']);
    expect(b.admin[0]!.problem!.also).toMatchObject([{ kind: 'held', language: 'fr' }]);
  });

  it('keeps a held film apart from an older question about the video in every language, until a look sees that fault in it', () => {
    const pauses = suggestion({ id: 's1', kind: 'voice', language: null, title: 'Shorten the long pauses', madeAt: at(300), decision: 'accepted', decidedAt: at(290), fix: { state: 'failed', pr: null, at: at(280), run: null, note: 'x' } });
    const cards = (sg: NonNullable<VideosInput['feedback']>['suggestions'][number]) => videoBoard(two({ status: { en: status([{}]), fr: fr([{ tonight: 'held', held: ['0:15: the voice says Me, the tab says Moi'] }]) }, feedback: feedback({ suggestions: [sg] }) }), NOW).admin.filter((a) => a.tutorial);
    const apart = cards(pauses);
    expect(apart.map((a) => [a.kind, a.who])).toEqual([['fixFailed', 'you'], ['held', 'claude']]);
    expect(apart[0]!.problem).toMatchObject({ languages: ['*'], also: [] });
    // The look saw the pauses in the French film too: one problem, one card.
    const one = cards({ ...pauses, seenIn: { fr: at(0) } });
    expect(one.map((a) => a.kind)).toEqual(['fixFailed']);
    expect(one[0]!.problem!.also).toMatchObject([{ kind: 'held', language: 'fr' }]);
  });

  it('gives a stopped change the two answers a person has: keep the video, or tell Claude', () => {
    const failed = suggestion({ id: 's1', kind: 'voice', language: null, decision: 'accepted', decidedAt: at(30), fix: { state: 'failed', pr: null, at: at(29), run: null, note: 'Nobody could hear the film.' } });
    const board = (...list: NonNullable<VideosInput['feedback']>['suggestions']) => videoBoard(input({ feedback: feedback({ suggestions: list }) }), NOW);
    const card = (b: ReturnType<typeof videoBoard>) => b.admin.find((a) => a.kind === 'fixFailed');
    expect(card(board(failed))).toMatchObject({ keep: 's1', fixApp: 's1', retry: expect.any(String), stopped: { why: 'unknown' } });
    // A look since then named the choice: that is why it waits, and the same try again answers nothing.
    const asked = card(board({ ...failed, waits: { at: at(1), why: 'You must choose if the voice stays.' } }))!;
    expect(asked).toMatchObject({ keep: 's1', next: 'You must choose if the voice stays.', stopped: { why: 'needsChoice', label: 'A person must choose' } });
    expect(asked.retry).toBeUndefined();
    expect(asked.fixApp).toBeUndefined();
    // Told: the video no longer waits on a person. A pull request closed with no merge answers nothing.
    const told = suggestion({ id: 's2', kind: 'instruction', language: 'en', madeAt: at(2), decision: 'accepted', decidedAt: at(2) });
    const keys = (b: ReturnType<typeof videoBoard>) => b.videos.find((v) => v.language === 'en' && v.tutorial === failed.tutorial)!.states.map((s) => s.key);
    expect(keys(board(failed))).toContain('fixFailed');
    expect(keys(board(failed, told))).not.toContain('fixFailed');
    const closed = board(failed, { ...told, fix: { state: 'closed', pr: 5, at: at(1), run: null, note: null } });
    expect(keys(closed)).toContain('fixFailed');
    expect(card(closed)).toMatchObject({ who: 'you' });
  });

  it('ends the problem when the admin said to keep the video as it is: no card waits', () => {
    const failed = suggestion({ id: 's1', kind: 'screen', decision: 'accepted', decidedAt: at(30), fix: { state: 'failed', pr: null, at: at(29), run: null, note: 'A person must look at the frames.' } });
    const kept = suggestion({ id: 's2', kind: 'instruction', language: 'en', title: 'Claude could not make the change', detail: 'Keep as is.', madeAt: at(2), decision: 'accepted', decidedAt: at(2), problem: 's1',
      fix: { state: 'unneeded', pr: null, at: at(1), run: null, note: 'An admin said to keep the video as it is.' } });
    expect(videoBoard(input({ feedback: feedback({ suggestions: [failed] }) }), NOW).admin.map((a) => a.kind)).toContain('fixFailed');
    expect(videoBoard(input({ feedback: feedback({ suggestions: [failed, kept] }) }), NOW).admin.filter((a) => a.tutorial)).toEqual([]);
  });

  it('names a change not made by the problem it answers, and says what the admin told Claude', () => {
    const failed = suggestion({ id: 's1', kind: 'screen', title: 'The G is cut off', detail: 'The G in Language is cut off.', decision: 'accepted', decidedAt: at(30),
      fix: { state: 'failed', pr: null, at: at(29), run: null, note: 'why=needsChoice\nChoose: 1. Crop. 2. Keep.' } });
    const told = suggestion({ id: 's2', kind: 'instruction', language: 'en', title: 'Claude could not make the change "The G is cut off"', detail: 'Make the frame taller.', madeAt: at(2), decision: 'accepted', decidedAt: at(2),
      fix: { state: 'failed', pr: null, at: at(1), run: null, note: 'why=needsApp\nThe app draws the heading.' } });
    const cards = videoBoard(input({ feedback: feedback({ suggestions: [failed, told] }) }), NOW).admin.filter((a) => a.tutorial);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: 'fixFailed', sid: 's2', title: 'Record a passage: The G is cut off' });
    expect(cards[0]!.problem).toMatchObject({ key: 's1', said: 'The G in Language is cut off.', asked: 'Make the frame taller.' });
  });

  it('waits on Claude, not on a person, once the video was filmed again after the problem was found', () => {
    const now = Date.parse('2027-01-05T12:00:00Z');
    const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
    const sg = (o: object = {}) => suggestion({ id: 's1', kind: 'screen', language: 'fr', title: 'Light the whole card', madeAt: ago(30), ...o });
    const board = (list: ReturnType<typeof sg>[], open?: object, filmedAt = ago(5)) => videoBoard(two({
      status: { en: status([{}], { at: ago(5) }), fr: status([{ tonight: 'same', film: { sha256: sha('b'), filmedAt, commit: null, why: [] }, ...open }], { language: 'fr', at: ago(5) }) }, feedback: feedback({ suggestions: list })
    }), now);
    const seen = (state: string) => ({ open: { at: ago(5), answers: [{ id: 's1', state, why: 'Still 9 shows it.' }] } });
    const card = (b: ReturnType<typeof board>) => b.admin.find((a) => a.sid === 's1')!;
    const french = (b: ReturnType<typeof board>) => b.videos.find((v) => v.language === 'fr')!.states.map((s) => s.key);
    // No new film: a person answers.
    expect(card(board([sg()], {}, ago(40)))).toMatchObject({ who: 'you', problem: { newFilm: null } });
    const again = board([sg()], seen('there'));
    expect(card(again)).toMatchObject({ who: 'claude', next: expect.stringContaining('Claude answers this at its next look'), problem: { newFilm: { language: 'fr', at: ago(5), state: 'there', why: 'Still 9 shows it.' } } });
    expect(french(again)).toContain('look');
    expect(french(again)).not.toContain('approve');
    expect(again.stages!.lines.look).toHaveLength(1);
    expect(again.stages!.lines.person).toEqual([]);
    // A choice about the app, what an admin wrote again and what waited before the rule stay a person's; a film that no longer shows it is Claude's to end.
    for (const o of [{ kind: 'code' }, { editedAt: ago(20) }, { madeAt: '2026-12-20T10:00:00Z' }]) {
      expect(card(board([sg(o)], seen('there')))).toMatchObject({ who: 'you', problem: { newFilm: { state: 'there' } } });
      expect(card(board([sg(o)], seen('unseen')))).toMatchObject({ who: 'you', problem: { newFilm: null } });
      expect(card(board([sg(o)], seen('gone')))).toMatchObject({ who: 'claude' });
    }
    expect(card(board([sg({ kind: 'code', waits: { at: ago(1), why: 'Choose the word.' } })], seen('gone')))).toMatchObject({ who: 'you' });
  });

  it('says the fix, proven only when its test film passed before the merge', () => {
    const merged = (when: string) => suggestion({ id: 's1', kind: 'screen', decision: null, fix: { state: 'merged', pr: 77, at: when, run: null, note: null } });
    const card = (when: string) => videoBoard(input({ feedback: feedback({ suggestions: [merged(when)] }) }), NOW).admin.find((a) => a.sid === 's1')!;
    expect(card('2026-12-15T00:00:00Z').problem!.fix).toMatchObject({ pr: 77, proven: true });
    expect(card('2026-12-01T00:00:00Z').problem!.fix).toMatchObject({ pr: 77, proven: false });
  });

  it('says why a film was made, and what a video teaches, in plain words', () => {
    const ref = (pr: number) => ({ sha: 'a'.repeat(40), pr, subject: '' });
    expect(refilmSaid([{ kind: 'script', changes: [ref(1), ref(2), ref(3), ref(4)] }, { kind: 'screen', steps: [1], screens: ['my_work', 'settings_home'], changes: [ref(5)] }]))
      .toBe('Its script changed (PR 1, PR 2, PR 3 and 1 more). A change to the app changed the words on the My work and Settings screens (PR 5).');
    expect(refilmSaid([])).toBeNull();
    expect(teachesOf("Here's how to choose the language LangQuest speaks to you in.")).toBe('How to choose the language LangQuest speaks to you in.');
    expect(teachesOf(null)).toBeNull();
  });
});
