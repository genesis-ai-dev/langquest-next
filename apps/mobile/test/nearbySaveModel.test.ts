import { downloadPartsOf, partsTotal, type DownloadParts } from '../src/sync/bookDownloadModel';
import type { KeptOffline } from '../src/sync/offlineText';
import { materialSum } from './materialSum';
import {
  nearestOf, nearWaitOf, needsSettled, askedLibraryOf, askedUnitsOf, bestStocked, bibleAudioLater, bookOfferOf, byStock, comingAlready, heardWithSession, holdersOf, inRangeNow, meetingWith, partsFromTeammate, NEARBY_IN_RANGE_MS, NEARBY_SAVE_SETTLE_MS, NEARBY_SAVE_SHOWN_MS, NEARBY_SAVE_TEXT_SETTLE_MS, NEARBY_SAVE_WAIT_MS, NEARBY_TRANSFER_QUIET_MS, saveAfter,
  SAVE_DOWNLOAD_WORDS, saveAskDue, saveShareDue, saveComplete, saveDownloadWords, saveNow, saveProgressOf, saveRest, saveTextAre, saveTextFrom, saveCounts, saveNeedsWait, stillComing, transferAfter, transferMoving, transferNow, transferShown, transferWords, type NearbySave, type TeammateHolds, type TeammateTransfer,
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

  // Carl's test of 2026-12-29: a book waited beside an iPhone that had it, and its line said that phone did not.
  it('the teammate a waiting line names has none of it only where its phone said what it holds', () => {
    const near = heard([['sam', 't-sam', NOW], ['ana', 't-ana', NOW - 10], ['cy', 't-cy', NOW - 20]]);
    const units = new Map([['sam', new Set<string>()], ['ana', new Set<string>()], ['cy', new Set<string>()]]);
    const line = (library: readonly string[], lists = units, who = near) => {
      const n = nearestOf(who, lists, new Map(library.map((k) => [k, new Set<string>()])));
      return [n?.profileId, nearWaitOf(n, 'X').t];
    };
    expect(line(['sam', 'ana', 'cy'])).toEqual(['p-sam', 'near']);
    // One that has not said may have it: named first, the last heard of those.
    expect(line(['sam'])).toEqual(['p-ana', 'unsaid']);
    expect(line(['sam', 'ana', 'cy'], new Map([['sam', new Set<string>()]]))).toEqual(['p-ana', 'unsaid']);
    expect(line([], units, new Map())).toEqual([undefined, 'nobody']);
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
const ended = (over: Partial<{ key: string | null; how: string; noRoom: boolean; sinceAsk: boolean; tap: 'here' | 'there' | 'either' | null; text: number }> = {}) =>
  ({ t: 'ended' as const, key: 'sam', how: 'done', noRoom: false, sinceAsk: true, tap: null, text: 0, ...over });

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

  // Carl's test of three phones, 2026-12-23: a phone waited three minutes while the other two shared, and nothing said why.
  it('its teammate busy with another phone, it waits and says so, until a session with that teammate', () => {
    const busy = saveAfter(save({ phase: 'moving' }), { t: 'busy', key: 'sam' }, NOW + 5, false);
    expect(busy).toMatchObject({ phase: 'waiting', at: NOW + 5, busy: true });
    expect(saveAfter(save(), { t: 'busy', key: 'ana' }, NOW, false)).not.toHaveProperty('busy');
    expect(saveDownloadWords('waiting', false, undefined, busy.busy)).toEqual({ title: 'nearby.save.waitingTitle', sub: 'nearby.save.busySub' });
    // Another teammate's session, or the room stopping, is no word on this one.
    expect(saveAfter(busy, { t: 'session', tag: 't-ana' }, NOW, false).busy).toBe(true);
    expect(saveAfter(busy, { t: 'session', tag: 't-sam' }, NOW, false)).not.toHaveProperty('busy');
    expect(saveAfter(busy, ended({ how: 'dropped' }), NOW, false)).not.toHaveProperty('busy');
    expect(saveDownloadWords('moving', false, undefined, true).sub).toBe('nearby.save.keepClose');
  });

  // The test of 2026-12-24 (docs/nearby-stability-plan.md): sessions give way to a phone that waits.
  it('its turn over, it waits for the same phone, which now shares with another, and is not partial', () => {
    const over = saveAfter(save({ phase: 'moving' }), { ...ended({ how: 'done' }), turn: true } as Parameters<typeof saveAfter>[1], NOW + 5, false);
    expect(over).toMatchObject({ phase: 'waiting', at: NOW + 5, busy: true });
    expect(saveAfter(over, { t: 'session', tag: 't-sam' }, NOW + 9, false)).toMatchObject({ phase: 'moving' });
    // Everything came all the same: done.
    expect(saveAfter(save({ phase: 'moving' }), { ...ended({ how: 'done' }), turn: true } as Parameters<typeof saveAfter>[1], NOW, true).phase).toBe('done');
  });

  it('an ended save hears nothing more', () => {
    const done = save({ phase: 'done' });
    expect(saveAfter(done, { t: 'session', tag: 't-sam' }, NOW, false)).toBe(done);
  });
});

// Carl, 2026-12-22: offline, a type switched on in a kept book's "What it includes" brought nothing. The files a type needs are
// named in its text, which this phone lacks and a session brings last, after the files: a save that asked once ended with
// the text here and none of its files, and one whose passages were otherwise whole read as done before anything came.
describe('a save that needs text first', () => {
  const both = new Set(['MAT.1', 'MAT.2']);
  const text = (left: string[], asked = false) => ({ left, asked });
  const kept = (n: number) => ended({ text: n });

  it('asks for the text at once, before its passages can be worked out, and holds while what text it needs is not known', () => {
    expect(saveAskDue(save({ asked: null, text: text(['g1']) }), new Set(), NOW)).toBe(true);
    expect(saveAskDue(save({ asked: null, text: 'working' }), both, NOW + 1_000)).toBe(false);
    // What it needs could not be worked out: it asks all the same.
    expect(saveAskDue(save({ asked: null, text: 'working' }), new Set(), NOW + NEARBY_SAVE_SETTLE_MS)).toBe(true);
    // No text needed: as any save.
    const none = saveTextAre(save({ asked: null, text: 'working' }), []);
    expect(none.text).toBeUndefined();
    expect(saveAskDue(none, new Set(), NOW + 1_000)).toBe(false);
    expect(saveAskDue(none, both, NOW + 1_000)).toBe(true);
  });

  it('once a session brought the text, asks again for the files it names, after this phone has had time to work them out', () => {
    const next = saveAfter(save({ phase: 'moving', text: text(['g1', 'g2']) }), kept(2), NOW + 5_000, false);
    expect(next).toMatchObject({ phase: 'waiting', asked: null, since: NOW + 5_000, text: { left: ['g1', 'g2'], asked: true } });
    // Notes' pictures and a Bible's chapters are worked out a few seconds after their text comes, and nothing says so meanwhile.
    expect(saveAskDue(next, both, NOW + 5_000 + NEARBY_SAVE_TEXT_SETTLE_MS - 1)).toBe(false);
    expect(saveAskDue(next, both, NOW + 5_000 + NEARBY_SAVE_TEXT_SETTLE_MS)).toBe(true);
    expect(saveAskDue(next, new Set(['MAT.1']), NOW + 5_000 + NEARBY_SAVE_SETTLE_MS - 1)).toBe(false);
    expect(saveAskDue(next, new Set(['MAT.1']), NOW + 5_000 + NEARBY_SAVE_SETTLE_MS)).toBe(true);
  });

  it('asks again as long as sessions bring more text, and ends once one brought none', () => {
    const asked = save({ phase: 'moving', text: text(['g2'], true) });
    expect(saveAfter(asked, kept(1), NOW, false)).toMatchObject({ phase: 'waiting', asked: null });
    expect(saveAfter(asked, kept(0), NOW, false).phase).toBe('partial');
    // The text did not come: its other files are asked for once all the same.
    expect(saveAfter(save({ phase: 'moving', text: text(['g1']) }), kept(0), NOW, false)).toMatchObject({ phase: 'waiting', asked: null, text: { left: ['g1'], asked: true } });
    // Room ran out, or the session was cut, as for any save.
    expect(saveAfter(asked, ended({ text: 3, noRoom: true }), NOW, false).phase).toBe('noRoom');
    expect(saveAfter(asked, ended({ text: 3, how: 'dropped' }), NOW, false)).toMatchObject({ phase: 'waiting', asked: NOW });
  });

  it('a session that brought other text ends a save that needed none, as before', () => {
    expect(saveAfter(save({ phase: 'moving' }), kept(4), NOW, false).phase).toBe('partial');
  });

  it('is not done while its text is missing, though every file its passages are known to need is here', () => {
    expect(saveNow(save({ text: 'working' }), NOW + 1, true, NOW)?.phase).toBe('waiting');
    expect(saveNow(save({ text: text(['g1']) }), NOW + 1, true, NOW)?.phase).toBe('waiting');
    expect(saveNow(save({ phase: 'partial', text: text(['g1'], true) }), NOW + 1, true, NOW)?.phase).toBe('partial');
    expect(saveNow(save({ text: text([], true), asked: NOW }), NOW + 1, true, NOW)?.phase).toBe('done');
    // The text is here, and what it names is still being worked out: complete by the old count, and not yet done.
    expect(saveNow(save({ text: text([], true), asked: null }), NOW + 1, true, NOW)?.phase).toBe('waiting');
    // Text another session brought: the save's own still asks for the files. One that ended is done once all of it came.
    expect(saveNow(save({ text: text([]) }), NOW + 1, true, NOW)?.phase).toBe('waiting');
    expect(saveNow(save({ phase: 'gone', text: text([]) }), NOW + 1, true, NOW)?.phase).toBe('done');
  });

  it('follows the text as it comes, whatever brought it', () => {
    const s = save({ text: text(['g1', 'g2']) });
    expect(saveTextAre(s, ['g2']).text).toEqual(text(['g2']));
    expect(saveTextAre(s, ['g1', 'g2'])).toBe(s);
    expect(saveTextAre(save({ text: 'working' }), ['g1']).text).toEqual(text(['g1']));
    expect(saveTextAre(save(), [])).toEqual(save());
  });

  it('Continue takes the whole save again while text is missing, which no passage counts', () => {
    const here = new Map(save().unitIds.map((u) => [u, { reason: 'chosen', ready: true } as unknown as KeptOffline]));
    expect(saveRest(save({ text: text(['g1'], true) }), here)).toEqual(['MAT.1', 'MAT.2']);
    expect(saveRest(save({ text: text([], true) }), here)).toEqual([]);
    expect(saveRest(save(), new Map([...here, ['MAT.2', { reason: 'chosen', ready: false } as unknown as KeptOffline]]))).toEqual(['MAT.2']);
  });
});

describe('the text a save waits for', () => {
  const from = (o: Partial<Parameters<typeof saveTextFrom>[0]>) => saveTextFrom({ lacking: ['g1', 'g2', 'n1', 'x'], added: [], offered: new Set(), still: [], ...o });

  it('is what that phone said it holds of what is lacking, never what nobody said they have', () => {
    expect(from({ offered: new Set(['g1', 'here-already']) })).toEqual(['g1']);
    expect(from({})).toEqual([]);
  });

  it('is all the choice just added where that phone described none of it, and only what it holds where it did', () => {
    expect(from({ added: ['g1', 'g2'] })).toEqual(['g1', 'g2']);
    // It described something else alone.
    expect(from({ added: ['g1', 'g2'], offered: new Set(['n1']) })).toEqual(['g1', 'g2', 'n1']);
    expect(from({ added: ['g1', 'g2'], offered: new Set(['g1']) })).toEqual(['g1']);
  });

  it('keeps what the save it goes on from still waited for, less what came since', () => {
    expect(from({ still: ['x', 'came'] })).toEqual(['x']);
  });
});

describe('whose phone a kept book is added to from', () => {
  it('the teammate in range who said their phone holds most of the library, the one heard last where two are alike', () => {
    const near = heard([['sam', 't-sam', NOW], ['ana', 't-ana', NOW + 5], ['cy', 't-cy', NOW + 3]]);
    const lists = new Map([['sam', new Set(['a', 'b'])], ['ana', new Set(['a'])], ['away', new Set(['a', 'b', 'c'])]]);
    expect(bestStocked(near, lists)?.key).toBe('sam');
    expect(bestStocked(near, new Map())).toEqual({ key: 'ana', tag: 't-ana', profileId: 'p-ana' });
    expect(bestStocked(new Map(), lists)).toBeNull();
    expect(byStock(near, lists).map((h) => h.key)).toEqual(['sam', 'ana', 'cy']);
  });
});

// Carl's test of three phones, 2026-12-23: a book kept on the carrier's phone was filling from the iPhone, and its card
// offered "Download from …'s phone" in place of its progress. Why: a tap there asks for what is coming already.
describe('a book whose files are coming already is offered no download', () => {
  const meeting = (got: number): TeammateTransfer => ({ phase: 'meeting', key: 'sam', tag: 't-sam', profileId: 'p-sam', got, lastFileAt: got > 0 ? NOW : null, at: NOW });
  const book = ['GEN.1', 'GEN.2'];

  it('only once a file has come, with every passage kept, and while the session goes on', () => {
    expect(comingAlready(book, new Set(book), meeting(1))).toBe(true);
    expect(comingAlready(book, new Set(book), meeting(0))).toBe(false);
    expect(comingAlready(book, new Set(book), { ...meeting(9), phase: 'cut' })).toBe(false);
    expect(comingAlready(book, new Set(book), null)).toBe(false);
  });

  it('a book not kept, or kept in part, is still offered: a download adds the passages a session does not ask for', () => {
    expect(comingAlready(book, new Set(), meeting(9))).toBe(false);
    expect(comingAlready(book, new Set(['GEN.1']), meeting(9))).toBe(false);
    expect(comingAlready([], new Set(book), meeting(9))).toBe(false);
  });
});

// Carl's test of 2026-12-16, an iPhone saving from an Android: their sessions were over Bluetooth, which moves no files, so
// nothing came, and the sheet said the teammate's phone "did not have all of" the book. Why: files that waited for a faster
// link were never asked of that phone, and a tap brings that link: this phone's, a full-speed share with that teammate,
// which the save starts once; the teammate's, which the sheet asks for.
describe('a save whose files wait for a faster link', () => {
  const moving = save({ phase: 'moving' });

  it('waits, with whose tap brings the link, and is not partial', () => {
    expect(saveAfter(moving, ended({ tap: 'here' }), NOW + 5, false)).toMatchObject({ phase: 'waiting', at: NOW + 5, tap: 'here' });
    expect(saveAfter(moving, ended({ tap: 'either' }), NOW, false)).toMatchObject({ phase: 'waiting', tap: 'here' });
    expect(saveAfter(moving, ended({ tap: 'there' }), NOW, false)).toMatchObject({ phase: 'waiting', tap: 'there' });
    // Room ran out, or every file is here: as before.
    expect(saveAfter(moving, ended({ tap: 'here', noRoom: true }), NOW, false).phase).toBe('noRoom');
    expect(saveAfter(moving, ended({ tap: 'here' }), NOW, true).phase).toBe('done');
    // Another teammate's session says nothing of this one's link.
    expect(saveAfter(moving, ended({ key: 'ana', tap: 'here' }), NOW, false).tap).toBeUndefined();
  });

  it('a later session with the teammate that left nothing waiting forgets the tap, and ends as before', () => {
    const waiting = save({ tap: 'there' });
    expect(saveAfter(waiting, ended({ how: 'dropped' }), NOW, false)).not.toHaveProperty('tap');
    expect(saveAfter(waiting, ended(), NOW, false).phase).toBe('partial');
  });

  it('starts a full-speed share once, where this phone\'s tap brings the link, and only while it waits or moves', () => {
    expect(saveShareDue(save({ tap: 'here' }))).toBe(true);
    expect(saveShareDue(save({ tap: 'here', phase: 'moving' }))).toBe(true);
    expect(saveShareDue(save({ tap: 'here', shared: true }))).toBe(false);
    expect(saveShareDue(save({ tap: 'there' }))).toBe(false);
    expect(saveShareDue(save())).toBe(false);
    expect(saveShareDue(save({ tap: 'here', phase: 'partial' }))).toBe(false);
  });

  it('while it waits for the teammate\'s tap, its line asks for it', () => {
    expect(saveDownloadWords('waiting', false, 'there')).toEqual({ title: 'nearby.save.waitingTitle', sub: 'nearby.save.tapThereSub' });
    expect(saveDownloadWords('waiting', false, 'here')).toEqual(SAVE_DOWNLOAD_WORDS.waiting);
    expect(saveDownloadWords('moving', false, 'there')).toEqual(SAVE_DOWNLOAD_WORDS.moving);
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

  it('a session that ended for a phone that waits says the rest comes after, and offers no try, which would take its place', () => {
    const turn = run([session, ended({ got: 40, turn: true })]);
    expect(turn).toMatchObject({ phase: 'turn', got: 40 });
    expect(transferWords(turn!)).toEqual({ title: 'nearby.transfer.cappedTitle', sub: 'nearby.save.busySub', retry: false });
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

// 2026-12-16: a newcomer's download of Genesis from Carl Sauder's phone ended at "39 of 1,821 files here", most of which
// that phone never had. Why: the sheet of a save from a teammate's phone counts what that phone can bring, so its count
// ends where that phone's files end, and the files it lacks are no longer waited for there.
describe('a save counts what its teammate\'s phone can bring', () => {
  const NO = { here: 0, total: 0 };
  const unit = (over: Partial<KeptOffline>): KeptOffline => ({
    reason: 'chosen', audio: 0, here: 0, toFetch: 0, bytesToFetch: 0, notSent: 0, ready: false, studyHere: 0, studyTotal: 0, studyUnknown: false,
    studyBy: { guides: NO, helps: NO, videos: NO }, refHere: 0, refTotal: 0, refUnknown: false, textHere: 0, textTotal: 1, textUnknown: false, ...over
  } as KeptOffline);
  // GEN.1: held whole there; two guide files, a key word's recording and a library Bible's chapter still to come, of which
  // that phone named one guide file and the recording. GEN.2: not held there; a guide file to come it did not name.
  const counted = new Map([
    ['GEN.1', unit({ audio: 4, here: 1, toFetch: 1, notSent: 2, studyBy: { guides: { here: 1, total: 3 }, helps: { here: 0, total: 1 }, videos: NO }, refTotal: 1 })],
    ['GEN.2', unit({ audio: 3, toFetch: 3, studyBy: { guides: { here: 2, total: 3 }, helps: NO, videos: NO } })]
  ]);
  const lacking = new Map([['GEN.1', ['g1aaaa', 'g2bbbb', 'h1cccc', 'a1dddd']], ['GEN.2', ['g3eeee']]]);
  const parts = new Map([['GEN.1', ['guides', 'guides', 'helps', 'bible-audio'] as const], ['GEN.2', ['guides'] as const]]);
  const holds = { units: new Set(['GEN.1']), library: new Set(['g1', 'h1']), heardAt: NOW, lacking, parts, workedOut: new Set(['GEN.1', 'GEN.2']), prefix: (k: string) => k.slice(0, 2) };
  const all = (c: ReadonlyMap<string, KeptOffline>) => downloadPartsOf(['GEN.1', 'GEN.2'], c, materialSum(c)) as DownloadParts;

  it('counts the files here, and of those to come only the ones that phone said it holds', () => {
    // The server cannot bring the two recordings nobody has uploaded; that phone, which holds the whole passage, can.
    expect(partsTotal(all(counted))).toEqual({ here: 4, total: 15 });
    const p = partsFromTeammate(all(counted), ['GEN.1', 'GEN.2'], counted, holds);
    expect(p.recordings).toEqual({ here: 1, total: 4 });
    expect(p.types).toEqual({ guides: { here: 3, total: 4 }, helps: { here: 0, total: 1 }, 'bible-audio': NO, 'bible-text': NO, videos: NO });
    expect(partsTotal(p)).toEqual({ here: 4, total: 9 });
    // What the sheet says of the passages is theirs, not that phone's.
    expect([p.ready, p.count, p.cannot]).toEqual([0, 2, 0]);
  });

  it('counts a file that phone did not name once it comes all the same, in its row and in the whole', () => {
    const came = new Map(counted).set('GEN.2', unit({ audio: 3, toFetch: 3, studyBy: { guides: { here: 3, total: 3 }, helps: NO, videos: NO } }));
    const p = partsFromTeammate(all(came), ['GEN.1', 'GEN.2'], came, { ...holds, lacking: new Map(lacking).set('GEN.2', []) });
    expect(p.types.guides).toEqual({ here: 4, total: 5 });
    expect(partsTotal(p)).toEqual({ here: 5, total: 10 });
  });

  it('of a phone that never said what it holds, counts what came', () => {
    const p = partsFromTeammate(all(counted), ['GEN.1', 'GEN.2'], counted, { ...holds, units: undefined, library: undefined });
    expect(partsTotal(p)).toEqual({ here: 4, total: 4 });
  });

  // Carl's test of 2026-12-29: a book of 442 files had no total on its sheet until the last had come. Why: a count says how
  // long to keep the phones together, so it must come early, and must never read as finished while files are to come.
  describe('and its sheet shows that count once there is a total', () => {
    const ids = ['GEN.1', 'GEN.2'];
    const saving = (over: Partial<NearbySave> = {}): NearbySave => ({
      orgId: 'o1', languageId: 'L1', key: 'sam', tag: 't-sam', profileId: 'p-sam', what: 'Genesis', unitIds: ids, added: ids, phase: 'moving', at: NOW, since: NOW, asked: NOW, ...over
    });
    const brings = (h: TeammateHolds = holds) => partsFromTeammate(all(counted), ids, counted, h);
    const shown = (s: NearbySave, h: TeammateHolds = holds, now = NOW + 1_000) => {
      const p = saveCounts(s, brings(h), h, now);
      return p === 'checking' ? p : partsTotal(p);
    };
    // Every file known of has come: that phone named none of those still lacking.
    const nothingMore: TeammateHolds = { ...holds, units: new Set(), library: new Set() };

    it('not before that phone said what it holds: until then only what came counts', () => {
      const untold = { ...holds, library: undefined };
      expect(shown(saving(), untold)).toBe('checking');
      expect(shown(saving({ phase: 'waiting' }), untold)).toBe('checking');
      expect(shown(saving())).toEqual({ here: 4, total: 9 });
    });

    it('not while this phone works out what the passages need, 30 seconds at most', () => {
      const working = { ...holds, workedOut: new Set(['GEN.1']) };
      expect(shown(saving(), working)).toBe('checking');
      expect(shown(saving(), working, NOW + NEARBY_SAVE_SETTLE_MS)).toEqual({ here: 4, total: 9 });
      expect(saveNeedsWait(saving(), working.workedOut, NOW + 1_000)).toBe(true);
      expect(saveNeedsWait(saving(), working.workedOut, NOW + NEARBY_SAVE_SETTLE_MS)).toBe(false);
      expect(saveNeedsWait(saving(), holds.workedOut, NOW + 1_000)).toBe(false);
    });

    it('while text it needs is still to come, as long as files known of are too', () => {
      for (const text of ['working', { left: ['g1'], asked: false }, { left: [], asked: false }] as const) {
        expect(shown(saving({ text }))).toEqual({ here: 4, total: 9 });
        // "4 of 4" would read as finished.
        expect(shown(saving({ text }), nothingMore)).toBe('checking');
      }
      expect(shown(saving({ text: { left: [], asked: true } }), nothingMore)).toEqual({ here: 4, total: 4 });
      expect(shown(saving(), nothingMore)).toEqual({ here: 4, total: 4 });
    });

    // 2026-12-29: that phone had more by then than it said when the two last met, so its old list read "0 of 0 files".
    it('while that phone last said what it holds before the save, as long as files it named then are to come', () => {
      const before = { heardAt: NOW - 1 };
      expect(shown(saving(), { ...holds, ...before })).toEqual({ here: 4, total: 9 });
      expect(shown(saving(), { ...nothingMore, ...before })).toBe('checking');
      expect(shown(saving({ text: { left: [], asked: true } }), { ...nothingMore, ...before })).toBe('checking');
      expect(shown(saving({ phase: 'done' }), { ...nothingMore, ...before })).toEqual({ here: 4, total: 4 });
    });

    it('and always once the save has ended, whatever was never known', () => {
      for (const phase of ['done', 'partial', 'gone', 'noRoom'] as const) {
        expect(shown(saving({ phase, text: { left: ['g1'], asked: false } }), { ...holds, units: undefined, library: undefined, workedOut: new Set() })).toEqual({ here: 4, total: 4 });
      }
    });
  });
});

// Carl's test of three phones, 2026-12-23: a session brings a book's guide texts, and their pictures and audio are to come in
// it too. Why: which files the kept passages need is worked out a while after the text, so asked at once a session finds none.
describe('what the kept passages need of the text a session just brought', () => {
  const at = (over: Partial<Parameters<typeof needsSettled>[0]> = {}) => needsSettled({ waitedMs: NEARBY_SAVE_TEXT_SETTLE_MS, kept: 40, workedOut: 40, quietMs: 5_000, ...over });

  it('is worked out once every passage is, nothing changed for a moment, and the passes that begin late have begun', () => {
    expect(at()).toBe(true);
    expect(at({ waitedMs: NEARBY_SAVE_TEXT_SETTLE_MS - 1 })).toBe(false);
    expect(at({ workedOut: 39 })).toBe(false);
    expect(at({ quietMs: 500 })).toBe(false);
  });

  it('is not waited for past half a minute, for a guide nobody here holds, nor by a phone that keeps no passage', () => {
    expect(at({ workedOut: 3, waitedMs: NEARBY_SAVE_SETTLE_MS })).toBe(true);
    expect(at({ kept: 0, workedOut: 0, waitedMs: 0 })).toBe(true);
  });
});
