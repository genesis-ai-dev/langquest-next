import type { KeptOffline } from '../src/sync/offlineText';
import {
  askedLibraryOf, askedUnitsOf, bibleAudioLater, bookOfferOf, heardWithSession, holdersOf, inRangeNow, meetingWith, NEARBY_IN_RANGE_MS, NEARBY_SAVE_SETTLE_MS, NEARBY_SAVE_SHOWN_MS, NEARBY_SAVE_WAIT_MS, NEARBY_TRANSFER_QUIET_MS, saveAfter,
  SAVE_DOWNLOAD_WORDS, saveAskDue, saveComplete, saveDownloadWords, saveNow, saveProgressOf, stillComing, transferAfter, transferMoving, transferNow, transferShown, transferWords, type NearbySave, type TeammateTransfer,
  type TransferRoomEvent
} from '../src/nearby/nearbySaveModel';

/**
 * Saving passages from a teammate's phone on the Map
 * (docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md). Why: the Map must offer
 * only what a teammate in range holds and this phone lacks, from the one who holds most of it, and
 * a save must end in words that say what happened, so a person knows whether to stay close.
 */

const NOW = 1_000_000;
const heard = (entries: [string, string, number][]) => new Map(entries.map(([key, tag, at]) => [key, { tag, profileId: `p-${key}`, at }]));

describe('who in range holds what this phone lacks', () => {
  it('only teammates heard lately, only passages not held whole here and not being saved, the one heard last first', () => {
    const lists = new Map([['sam', new Set(['MAT.1', 'MAT.2', 'MAT.3'])], ['ana', new Set(['MAT.3', 'MAT.4'])], ['cy', new Set(['MAT.5'])]]);
    const inRange = inRangeNow(heard([['sam', 't-sam', NOW - 1000], ['ana', 't-ana', NOW - 10], ['cy', 't-cy', NOW - NEARBY_IN_RANGE_MS]]), NOW);
    expect([...inRange.keys()].sort()).toEqual(['ana', 'sam']);
    const holders = holdersOf(lists, inRange, new Set(['MAT.1']), new Set(['MAT.4']));
    expect(Object.fromEntries([...holders].map(([u, h]) => [u, h.key]))).toEqual({ 'MAT.2': 'sam', 'MAT.3': 'ana' });
    expect(holders.get('MAT.2')).toEqual({ key: 'sam', tag: 't-sam', profileId: 'p-sam' });
  });

  // docs/book-download-plan.md (2026-12-01): a newcomer whose recordings had all come, and whose study files and reference
  // audio had not, was offered nothing by a teammate whose phone held them, and its book only waited.
  it('a kept passage lacking library files a teammate in range holds is theirs to bring, by the start of each key', () => {
    const prefix = (k: string) => k.slice(0, 4);
    const library = {
      lists: new Map([['sam', new Set(['aaaa', 'cccc'])], ['ana', new Set(['bbbb'])]]),
      lacking: new Map([['MAT.1', ['aaaa1111']], ['MAT.2', ['bbbb2222', 'dddd']], ['MAT.3', ['eeee']], ['MAT.4', ['cccc3333']]]),
      prefix
    };
    const inRange = inRangeNow(heard([['sam', 't-sam', NOW - 10], ['ana', 't-ana', NOW - 1000]]), NOW);
    // MAT.1 is held whole here: its recordings need no teammate, its library files do.
    const holders = holdersOf(new Map(), inRange, new Set(['MAT.1']), new Set(['MAT.4']), library);
    expect(Object.fromEntries([...holders].map(([u, h]) => [u, h.key]))).toEqual({ 'MAT.1': 'sam', 'MAT.2': 'ana' });
    // A teammate holding its recordings comes first; library files only fill what no recordings list does.
    const both = holdersOf(new Map([['ana', new Set(['MAT.1'])]]), inRange, new Set(), new Set(), library);
    expect(both.get('MAT.1')?.key).toBe('ana');
    expect(askedLibraryOf(['MAT.1', 'MAT.2', 'MAT.9'], library.lacking)).toEqual(new Set(['aaaa1111', 'bbbb2222', 'dddd']));
  });

  it('offers nothing until this phone knows what it holds itself', () => {
    const lists = new Map([['sam', new Set(['MAT.1'])]]);
    expect(holdersOf(lists, heard([['sam', 't', NOW]]), null, new Set()).size).toBe(0);
  });

  // Carl's offline test of 2026-12-03: a newcomer tapped "Download from …'s phone" on Matthew, which it had not kept. The
  // save took only the passages whose recordings the carrier held, said Matthew was on the phone, and a second tap brought
  // the rest of the book's study files and reference audio. Why: the book's button is the book's download, so it keeps the
  // whole book and asks the teammate for all of it; the teammate is the one who holds most of what it lacks.
  it('a book saves the whole book, from the teammate who holds most of what it lacks', () => {
    const holders = new Map([
      ['MAT.3', { key: 'sam', tag: 't1', profileId: null }], ['MAT.1', { key: 'sam', tag: 't1', profileId: null }], ['MAT.2', { key: 'ana', tag: 't2', profileId: null }]
    ]);
    expect(bookOfferOf(['MAT.1', 'MAT.2', 'MAT.3', 'MAT.4'], holders)).toEqual({ holder: { key: 'sam', tag: 't1', profileId: null }, unitIds: ['MAT.1', 'MAT.2', 'MAT.3', 'MAT.4'] });
    expect(bookOfferOf(['LUK.1'], holders)).toBeNull();
  });
});

const kept = (over: Partial<KeptOffline>): KeptOffline => ({
  reason: 'chosen', audio: 4, here: 1, toFetch: 0, bytesToFetch: 0, notSent: 3, ready: false, studyHere: 0, studyTotal: 0, studyUnknown: false, refHere: 1, refTotal: 2, refUnknown: false,
  textHere: 0, textTotal: 0, textUnknown: false, studyBy: { guides: { here: 0, total: 0 }, helps: { here: 0, total: 0 }, videos: { here: 0, total: 0 } }, ...over
});

describe('how much of a save is here', () => {
  it('counts every recording, sent to the server or not, with study files and reference audio', () => {
    const counted = new Map([['MAT.1', kept({})], ['MAT.2', kept({ audio: 2, here: 2, refHere: 0, refTotal: 0 })]]);
    expect(saveProgressOf(['MAT.1', 'MAT.2'], counted)).toEqual({ here: 4, total: 8 });
    expect(saveComplete(saveProgressOf(['MAT.2'], counted))).toBe(true);
  });

  it("counts a passage's Bible text too, and checks while it is not worked out", () => {
    const counted = new Map([['MAT.1', kept({ textHere: 1, textTotal: 2 })], ['MAT.2', kept({ textUnknown: true })]]);
    expect(saveProgressOf(['MAT.1'], counted)).toEqual({ here: 3, total: 8 });
    expect(saveProgressOf(['MAT.2'], counted)).toBe('checking');
  });

  it('is still checking while a passage just kept is not counted', () => {
    expect(saveProgressOf(['MAT.1'], new Map())).toBe('checking');
    expect(saveProgressOf(['MAT.1'], new Map([['MAT.1', kept({ reason: null })]]))).toBe('checking');
    expect(saveComplete('checking')).toBe(false);
  });

  // Carl's offline test of 2026-12-02: a newcomer saved Matthew from the carrier's phone, its 38 recordings came, and the
  // save said it was done; a moment later the phone had looked up Matthew's guides, and the book read 2 of 28 on this
  // device, 300 to 400 study files short. Why: a passage whose guide or reference audio is not worked out counts none of
  // their files, so a save must not call itself done until each of its passages is worked out, as the book does.
  it('is still checking while a passage\'s study guide is not looked up or its reference audio not worked out', () => {
    const recorded = kept({ audio: 2, here: 2, refHere: 0, refTotal: 0 });
    expect(saveComplete(saveProgressOf(['MAT.2'], new Map([['MAT.2', recorded]])))).toBe(true);
    expect(saveProgressOf(['MAT.2'], new Map([['MAT.2', { ...recorded, studyUnknown: true }]]))).toBe('checking');
    expect(saveProgressOf(['MAT.2'], new Map([['MAT.2', { ...recorded, refUnknown: true }]]))).toBe('checking');
  });
});

const save = (over: Partial<NearbySave> = {}): NearbySave => ({
  orgId: 'o1', languageId: 'L1', key: 'sam', tag: 't-sam', profileId: 'p-sam', what: 'Matthew', unitIds: ['MAT.1', 'MAT.2'], added: ['MAT.2'], phase: 'waiting', at: NOW,
  since: NOW, asked: NOW, ...over
});
const ended = (over: Partial<{ key: string | null; how: string; noRoom: boolean; sinceAsk: boolean }> = {}) =>
  ({ t: 'ended' as const, key: 'sam', how: 'done', noRoom: false, sinceAsk: true, ...over });

// Carl's offline test of 2026-12-02: the save met the carrier's phone at once, before this phone had looked up the guides
// of the passages it had just kept, so its session asked for their recordings alone, and it ended "done" with 300 to 400
// study files the carrier held never asked for. Why: a session asks for what the save names when it begins, so the room
// is asked only once each passage is worked out, and a session that began before the ask does not decide how it ends.
// Carl's offline test of 2026-12-03: Matthew came from the carrier's phone and said it was on this phone; once online, the
// phone downloaded many of Matthew's files again. They were its Bible audio, which Bible Brain's license keeps from moving
// between phones, and nothing had said so. Why: a save that ends while some of its reference audio cannot come offline says
// that it downloads once the phone is online, so the downloads that follow are expected.
describe('how a save says it ended', () => {
  const later = new Map([['MAT.1', kept({ ready: true, here: 4, refHere: 1, refTotal: 1, refUnavailable: 2 })], ['MAT.2', kept({ ready: true, here: 4, refHere: 1, refTotal: 1 })]]);
  const whole = new Map([['MAT.1', kept({ ready: true, here: 4, refHere: 1, refTotal: 1 })]]);

  it('Bible audio comes later only offline, where a passage kept has reference audio that cannot come now', () => {
    expect(bibleAudioLater(['MAT.1', 'MAT.2'], later, true)).toBe(true);
    expect(bibleAudioLater(['MAT.2'], later, true)).toBe(false);
    expect(bibleAudioLater(['MAT.1'], whole, true)).toBe(false);
    // Online, reference audio that cannot come is a link that failed or a source that only streams: a connection will not bring it.
    expect(bibleAudioLater(['MAT.1', 'MAT.2'], later, false)).toBe(false);
  });

  it('done and partial say the Bible audio comes online; the other ends, and a save with none to come, say what they said', () => {
    expect(saveDownloadWords('done', true)).toEqual({ title: 'nearby.save.doneTitle', sub: 'nearby.save.doneBibleLaterSub' });
    expect(saveDownloadWords('partial', true)).toEqual({ title: 'nearby.save.partialTitle', sub: 'nearby.save.partialBibleLaterSub' });
    expect(saveDownloadWords('done', false)).toEqual(SAVE_DOWNLOAD_WORDS.done);
    expect(saveDownloadWords('partial', false)).toEqual(SAVE_DOWNLOAD_WORDS.partial);
    for (const phase of ['waiting', 'moving', 'gone', 'noRoom'] as const) expect(saveDownloadWords(phase, true)).toEqual(SAVE_DOWNLOAD_WORDS[phase]);
  });
});

describe('a save asks a teammate only once this phone knows what its passages need', () => {
  const holding = save({ asked: null });

  it('holds its ask until every passage is worked out, or for at most a while', () => {
    expect(saveAskDue(holding, new Set(['MAT.1']), NOW + 1_000)).toBe(false);
    expect(saveAskDue(holding, new Set(['MAT.1', 'MAT.2']), NOW + 1_000)).toBe(true);
    // A passage this phone cannot work out offline does not hold the rest back for good.
    expect(saveAskDue(holding, new Set(), NOW + NEARBY_SAVE_SETTLE_MS - 1)).toBe(false);
    expect(saveAskDue(holding, new Set(), NOW + NEARBY_SAVE_SETTLE_MS)).toBe(true);
  });

  it('asks once, and never for a save that ended', () => {
    expect(saveAskDue(save({ asked: NOW }), new Set(['MAT.1', 'MAT.2']), NOW + 1_000)).toBe(false);
    expect(saveAskDue(save({ asked: null, phase: 'moving' }), new Set(['MAT.1', 'MAT.2']), NOW + 1_000)).toBe(true);
    expect(saveAskDue(save({ asked: null, phase: 'partial' }), new Set(['MAT.1', 'MAT.2']), NOW + 1_000)).toBe(false);
  });

  it('a session that began before the ask waits on for one that asks for everything, unless every file came or room ran out', () => {
    const moving = save({ phase: 'moving' });
    expect(saveAfter(moving, ended({ sinceAsk: false }), NOW + 5, false)).toMatchObject({ phase: 'waiting', at: NOW + 5 });
    expect(saveAfter(moving, ended({ sinceAsk: false, how: 'dropped' }), NOW, false).phase).toBe('waiting');
    expect(saveAfter(moving, ended({ sinceAsk: false }), NOW, true).phase).toBe('done');
    expect(saveAfter(moving, ended({ sinceAsk: false, noRoom: true }), NOW, false).phase).toBe('noRoom');
  });
});

describe('a save, as the room\'s sessions go', () => {
  it('moves once a session with the teammate begins, or one with a phone not named yet', () => {
    expect(saveAfter(save(), { t: 'session', tag: 't-sam' }, NOW + 5, false)).toMatchObject({ phase: 'moving', at: NOW + 5 });
    expect(saveAfter(save(), { t: 'session', tag: null }, NOW + 5, false).phase).toBe('moving');
    expect(saveAfter(save(), { t: 'session', tag: 't-ana' }, NOW + 5, false).phase).toBe('waiting');
  });

  it('ends done when every file is here, short of room, or short of files after a whole session', () => {
    const moving = save({ phase: 'moving' });
    expect(saveAfter(moving, ended(), NOW, true).phase).toBe('done');
    expect(saveAfter(moving, ended({ noRoom: true }), NOW, false).phase).toBe('noRoom');
    expect(saveAfter(moving, ended(), NOW, false).phase).toBe('partial');
  });

  it('waits on, for the room to try again, after a session ended short of done, another teammate\'s, or the room stopping', () => {
    const moving = save({ phase: 'moving' });
    expect(saveAfter(moving, ended({ how: 'said' }), NOW, false).phase).toBe('waiting');
    expect(saveAfter(moving, ended({ key: 'ana' }), NOW, false).phase).toBe('waiting');
    expect(saveAfter(moving, { t: 'stopped' }, NOW, false).phase).toBe('waiting');
  });

  // 2026-12-02, Carl's offline save of Matthew: mid-way the sheet said "Carl Sauder's phone went out of range" with the
  // phones inches apart (the session was cut), and the files then came by themselves. A session that ended is no word on
  // range: the teammate was there as it ended. Out of range is not heard for a while after it.
  it('a session cut mid-way, after files moved, is not out of range: the save waits, and is gone only once the teammate goes unheard', () => {
    const moving = save({ phase: 'moving', at: NOW });
    for (const how of ['dropped', 'stalled', 'failed', 'heard', 'said']) {
      expect(saveAfter(moving, ended({ how }), NOW + 60_000, false)).toMatchObject({ phase: 'waiting', at: NOW + 60_000 });
    }
    const cut = saveAfter(moving, ended({ how: 'dropped' }), NOW + 60_000, false);
    // Heard again since the cut: it waits on, for the room's next session with them.
    expect(saveNow(cut, NOW + 60_000 + NEARBY_SAVE_WAIT_MS, false, NOW + 90_000)).toBe(cut);
    // Not heard since the cut: out of range.
    expect(saveNow(cut, NOW + 60_000 + NEARBY_SAVE_WAIT_MS, false, NOW + 60_000)?.phase).toBe('gone');
  });

  it('an ended save hears nothing more', () => {
    const done = save({ phase: 'done' });
    expect(saveAfter(done, { t: 'session', tag: 't-sam' }, NOW, false)).toBe(done);
  });
});

describe('a save, as time passes', () => {
  it('is done once every file is here, whatever brought them, and after counts that caught up with a partial one', () => {
    expect(saveNow(save(), NOW + 1, true, null)?.phase).toBe('done');
    expect(saveNow(save({ phase: 'partial' }), NOW + 1, true, null)?.phase).toBe('done');
  });

  it('waiting, it ends gone once the teammate has not been heard for a while since the ask', () => {
    const waiting = save();
    expect(saveNow(waiting, NOW + NEARBY_SAVE_WAIT_MS - 1, false, null)).toBe(waiting);
    expect(saveNow(waiting, NOW + NEARBY_SAVE_WAIT_MS, false, null)?.phase).toBe('gone');
    // Heard a minute ago: it waits on.
    expect(saveNow(waiting, NOW + NEARBY_SAVE_WAIT_MS, false, NOW + 60_000)).toBe(waiting);
    // Moving, it never times out by itself: the session ends it.
    const moving = save({ phase: 'moving' });
    expect(saveNow(moving, NOW + 10 * NEARBY_SAVE_WAIT_MS, false, null)).toBe(moving);
  });

  it('an outcome goes by itself once shown long enough', () => {
    expect(saveNow(save({ phase: 'gone' }), NOW + NEARBY_SAVE_SHOWN_MS - 1, false, null)?.phase).toBe('gone');
    expect(saveNow(save({ phase: 'gone' }), NOW + NEARBY_SAVE_SHOWN_MS, false, null)).toBeNull();
  });
});

// 2026-12-02: the room stops scanning for a session and says nothing of who it hears meanwhile, so a save read its teammate as
// last heard when the session began, and "went out of range" two minutes into a session still moving files.
describe('a session under way is its teammate in range', () => {
  const meeting = (over: Partial<TeammateTransfer> = {}): TeammateTransfer => ({ phase: 'meeting', key: 'sam', tag: 't-sam', profileId: 'p-sam', got: 3, lastFileAt: NOW, at: NOW, ...over });

  it('a session with the teammate, under its key or tag or with a phone not named yet, is one a save is in', () => {
    expect(meetingWith(meeting(), { key: 'sam', tag: 't-sam' })).toBe(true);
    expect(meetingWith(meeting({ key: null }), { key: 'sam', tag: 't-sam' })).toBe(true);
    expect(meetingWith(meeting({ key: null, tag: null }), { key: 'sam', tag: 't-sam' })).toBe(true);
    expect(meetingWith(meeting({ key: 'ana', tag: 't-ana' }), { key: 'sam', tag: 't-sam' })).toBe(false);
    expect(meetingWith(meeting({ phase: 'cut' }), { key: 'sam', tag: 't-sam' })).toBe(false);
    expect(meetingWith(null, { key: 'sam', tag: 't-sam' })).toBe(false);
  });

  it('the teammate of a session under way is heard now, and back in range though it had gone from the list', () => {
    const before = heard([['sam', 't-sam', NOW], ['ana', 't-ana', NOW]]);
    const during = heardWithSession(before, meeting(), NOW + 5 * 60_000);
    expect(during.get('sam')).toEqual({ tag: 't-sam', profileId: 'p-sam', at: NOW + 5 * 60_000 });
    expect(during.get('ana')?.at).toBe(NOW);
    expect(heardWithSession(heard([]), meeting(), NOW + 1).get('sam')).toEqual({ tag: 't-sam', profileId: 'p-sam', at: NOW + 1 });
  });

  it('nothing changes with no session under way, or one whose phone is not known yet', () => {
    const before = heard([['sam', 't-sam', NOW]]);
    expect(heardWithSession(before, null, NOW + 60_000)).toBe(before);
    expect(heardWithSession(before, meeting({ phase: 'cut' }), NOW + 60_000)).toBe(before);
    expect(heardWithSession(before, meeting({ key: null }), NOW + 60_000)).toBe(before);
  });
});

describe('what a save asks of a session', () => {
  it('its passages in its own language while it waits or moves, and nothing once it ended', () => {
    expect([...askedUnitsOf(save(), 'o1', 'L1')]).toEqual(['MAT.1', 'MAT.2']);
    expect([...askedUnitsOf(save({ phase: 'moving' }), 'o1', 'L1')]).toEqual(['MAT.1', 'MAT.2']);
    expect(askedUnitsOf(save(), 'o1', 'L2').size).toBe(0);
    expect(askedUnitsOf(save({ phase: 'done' }), 'o1', 'L1').size).toBe(0);
    expect(askedUnitsOf(null, 'o1', 'L1').size).toBe(0);
  });
});

// 2026-11-30, Carl's offline test of Share nearby: a book kept while offline said "Waiting for a teammate's phone" whether
// its files were coming that moment or had stopped long before, and nothing on the screen could start them again. Why:
// the book must say whether files are moving now, from whom and when the last came, and how a session that stopped
// short ended, with "Try again" where a try can help.
describe('what the quiet room is doing for this phone\'s files', () => {
  const session: TransferRoomEvent = { t: 'session', tag: 't-sam', key: 'sam', profileId: 'p-sam' };
  const ended = (over: Partial<Extract<TransferRoomEvent, { t: 'ended' }>> = {}): TransferRoomEvent =>
    ({ t: 'ended', tag: 't-sam', key: 'sam', profileId: 'p-sam', got: 0, cut: false, capped: false, noRoom: false, ...over });
  const run = (events: TransferRoomEvent[], step = 1000) => events.reduce<TeammateTransfer | null>((t, e, i) => transferAfter(t, e, NOW + i * step), null);

  it('a session under way is a meeting, getting files once one has come, with when the last came', () => {
    const meeting = run([session]);
    expect(meeting).toEqual({ phase: 'meeting', key: 'sam', tag: 't-sam', profileId: 'p-sam', got: 0, lastFileAt: null, at: NOW });
    expect(transferMoving(meeting)).toBe(false);
    expect(transferWords(meeting!)).toEqual({ title: 'nearby.transfer.meetingTitle', sub: 'nearby.save.movingSub', retry: false });
    const getting = run([session, { t: 'progress', got: 0 }, { t: 'progress', got: 2 }, { t: 'progress', got: 2 }]);
    expect(getting).toMatchObject({ phase: 'meeting', got: 2, lastFileAt: NOW + 2000 });
    expect(transferMoving(getting)).toBe(true);
    expect(transferWords(getting!)).toEqual({ title: 'nearby.transfer.gettingTitle', sub: 'nearby.transfer.lastFile', retry: false });
  });

  it('a session cut partway says so, and offers to try again with that teammate', () => {
    const cut = run([session, { t: 'progress', got: 3 }, ended({ got: 3, cut: true })]);
    expect(cut).toEqual({ phase: 'cut', key: 'sam', tag: 't-sam', profileId: 'p-sam', got: 3, lastFileAt: NOW + 1000, at: NOW + 2000 });
    expect(transferWords(cut!)).toEqual({ title: 'nearby.transfer.cutTitle', sub: 'nearby.transfer.cutSub', retry: true });
    // A responder learns who only at the end.
    expect(run([{ t: 'session', tag: null, key: null, profileId: null }, ended({ cut: true })])).toMatchObject({ phase: 'cut', key: 'sam', profileId: 'p-sam' });
    // A teammate not known cannot be asked again.
    expect(transferWords({ ...cut!, key: null }).retry).toBe(false);
  });

  it('a session that used its share while LangQuest is open says the rest waits, and offers to bring it now', () => {
    const capped = run([session, ended({ got: 40, capped: true })]);
    expect(capped).toMatchObject({ phase: 'capped', got: 40, lastFileAt: NOW + 1000 });
    expect(transferWords(capped!)).toEqual({ title: 'nearby.transfer.cappedTitle', sub: 'nearby.transfer.cappedSub', retry: true });
  });

  it('no room says so before anything else, and offers no try, which would not change it', () => {
    const full = run([session, ended({ noRoom: true, cut: true, capped: true })]);
    expect(full?.phase).toBe('noRoom');
    expect(transferWords(full!).retry).toBe(false);
  });

  it('a session that ended done says nothing: the book\'s counts say what came', () => {
    expect(run([session, { t: 'progress', got: 5 }, ended({ got: 5 })])).toBeNull();
  });

  it('the next session takes over from how the last ended, and the room stopping ends a meeting but not an outcome', () => {
    expect(run([session, ended({ cut: true }), session])?.phase).toBe('meeting');
    expect(run([session, { t: 'stopped' }])).toBeNull();
    expect(run([session, ended({ cut: true }), { t: 'stopped' }])?.phase).toBe('cut');
  });

  it('an outcome goes by itself once shown long enough; a meeting stays', () => {
    const cut = run([session, ended({ cut: true })])!;
    expect(transferNow(cut, cut.at + NEARBY_SAVE_SHOWN_MS - 1)).toBe(cut);
    expect(transferNow(cut, cut.at + NEARBY_SAVE_SHOWN_MS)).toBeNull();
    const meeting = run([session])!;
    expect(transferNow(meeting, NOW + 10 * NEARBY_SAVE_SHOWN_MS)).toBe(meeting);
    expect(transferNow(null, NOW)).toBeNull();
  });

  it('a session that has brought no file shows only once it has gone on a while; one that has, and an outcome, at once', () => {
    const meeting = run([session])!;
    expect(transferShown(meeting, NOW + NEARBY_TRANSFER_QUIET_MS - 1)).toBe(false);
    expect(transferShown(meeting, NOW + NEARBY_TRANSFER_QUIET_MS)).toBe(true);
    expect(transferShown(run([session, { t: 'progress', got: 1 }]), NOW + 1000)).toBe(true);
    expect(transferShown(run([session, ended({ cut: true })]), NOW + 1000)).toBe(true);
    expect(transferShown(null, NOW)).toBe(false);
  });

  it('a book waits for its kept passages that are not all here', () => {
    const counted = new Map([['MAT.1', kept({})], ['MAT.2', kept({ ready: true })], ['MAT.3', kept({ reason: null })]]);
    expect(stillComing(['MAT.1', 'MAT.2', 'MAT.3', 'MAT.4'], counted)).toEqual(['MAT.1']);
  });
});
